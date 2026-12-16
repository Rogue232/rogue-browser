// The one place the free month's dates are made.
//
// The free month starts when the website goes live, never at checkout. The owner's "Mark live" action
// calls anchor(): it writes go_live_at and trial_ends_at on the profile and sets the Stripe
// subscription's trial_end to the same moment. From then on trial_ends_at is the single date that
// decides both the first monthly charge (plans with a free month) and the build-fee refund deadline, and every
// other piece of code only reads it. Nothing else adds days to a date.
//
// Before go-live the checkout's trial is only a hold. hold() pushes it out while a client is still
// waiting on the build (or, on Front Desk, on the phone line), so a monthly charge can never land
// before the thing it pays for is live. Front Desk has no free month: its trial ends the day the
// owner marks the phone line live (admin-client front_desk). Its trial_ends_at is still set at
// go-live, as the refund deadline for the build fee only.
const { stripeRequest } = require('./stripe');

const DAY = 86400000;
const FREE_MONTH_DAYS = 30;  // go-live is day 1, so the charge lands on about day 31
const HOLD_DAYS = 30;        // how far a hold is pushed each time
const HOLD_WITHIN_DAYS = 5;  // a hold is pushed once its end is this close

const unix = (ms) => Math.floor(ms / 1000);
const isoFromUnix = (s) => new Date(s * 1000).toISOString();
const isPaidPlan = (p) => !!(p && p.plan && p.plan_status === 'active' && p.account_type !== 'comp');

// Whole seconds, so Stripe (which keeps seconds) and the database hold the same moment.
function freeMonthEnd(goLiveMs) {
  return (unix(goLiveMs) + FREE_MONTH_DAYS * 86400) * 1000;
}

// What trial_ends_at should hold after a Stripe subscription event.
// Returns an ISO date, null (clear it), or undefined (leave it exactly as it is).
function mirror(account, sub, planKey = account && account.plan, now = Date.now()) {
  if (!account) return undefined;
  const trialing = !!(sub && sub.status === 'trialing' && sub.trial_end);
  // Before migration-finish-dec13.sql there is no go_live_at column: behave exactly as the site did.
  if (!('go_live_at' in account)) return trialing ? isoFromUnix(sub.trial_end) : null;
  if (!account.go_live_at) return null;                      // not live: the checkout trial is a hold, never a charge date
  if (planKey === 'front_desk') return undefined;            // set at go-live as the refund deadline; Stripe's trial is the line hold
  if (!trialing) return undefined;                           // the free month is over: the date stays as the record
  if (account.trial_ends_at) {
    if (Date.parse(account.trial_ends_at) <= now) return undefined; // already over: a later trial never reopens it
    // Another subscription (an upgrade bought on a plan link) brings its own trial: not a new free month.
    if (account.stripe_subscription_id && account.stripe_subscription_id !== sub.id) return undefined;
  }
  return isoFromUnix(sub.trial_end);                         // mirrors Stripe
}

// Go-live. Idempotent: a site that already has go_live_at keeps its dates.
// Returns { anchored, goLiveAt, trialEndsAt, billing } where billing is one of
//   set              Stripe's trial_end now equals trial_ends_at (plans with a free month)
//   line_hold        Front Desk: the monthly rate stays held until the phone line is marked live
//   already_billing  the subscription was already past its trial; no date was changed anywhere
//   no_subscription  a paid plan with no Stripe subscription on file; the date is saved here only
//   none             no paid plan (complimentary, or design and files only); no date is set
// Throws if Stripe refuses the date (nothing is saved then) or if the save itself fails (code
// 'save_failed'); either way the site is not marked live and the action can simply be tried again.
async function anchor(profile, { now = Date.now(), request = stripeRequest, key = process.env.STRIPE_SECRET_KEY, save } = {}) {
  if (profile.go_live_at) return { anchored: false, already: true, goLiveAt: profile.go_live_at, trialEndsAt: profile.trial_ends_at || null, billing: 'unchanged' };
  const goLiveAt = isoFromUnix(unix(now));
  const endMs = freeMonthEnd(now);
  const paid = isPaidPlan(profile);
  let billing = 'none';
  if (paid && !profile.stripe_subscription_id) billing = 'no_subscription';
  else if (paid && profile.plan === 'front_desk') billing = 'line_hold';
  else if (paid) {
    const id = encodeURIComponent(profile.stripe_subscription_id);
    const sub = await request('GET', `subscriptions/${id}`, null, key);
    if (sub && sub.status === 'trialing') {
      await request('POST', `subscriptions/${id}`, { trial_end: String(unix(endMs)), proration_behavior: 'none' }, key);
      billing = 'set';
    } else billing = 'already_billing';
  }
  const patch = { go_live_at: goLiveAt };
  if (billing === 'set' || billing === 'line_hold' || billing === 'no_subscription') patch.trial_ends_at = new Date(endMs).toISOString();
  if (save) {
    try { await save(patch); } catch (e) {
      // Stripe may already hold the new date. Trying again is safe: it sets the date afresh and saves it.
      const err = new Error(`go-live: the dates could not be saved (${e.message})`);
      err.code = 'save_failed'; err.billing = billing;
      throw err;
    }
  }
  return { anchored: true, goLiveAt, trialEndsAt: patch.trial_ends_at !== undefined ? patch.trial_ends_at : (profile.trial_ends_at || null), billing };
}

// A live client who buys another plan on its Payment Link gets a new subscription with that link's
// own 30-day trial. That is not a second free month: the next charge stays where the account already
// had it (the end of the free month if it is still running, otherwise the end of the period already
// paid for on the old subscription). Call before the old subscription is cancelled.
// Returns { action: 'none' | 'carried', until? }.
async function carryOver(account, sub, previous, { now = Date.now(), request = stripeRequest, key = process.env.STRIPE_SECRET_KEY } = {}) {
  if (!account || !account.go_live_at || !sub || sub.status !== 'trialing' || !sub.trial_end) return { action: 'none' };
  if (account.stripe_subscription_id === sub.id) return { action: 'none' };
  let target = null;
  const freeEnd = account.trial_ends_at ? unix(Date.parse(account.trial_ends_at)) : 0;
  const paidThrough = previous && ['active', 'past_due'].includes(previous.status)
    ? (previous.current_period_end ?? (previous.items && previous.items.data && previous.items.data[0] && previous.items.data[0].current_period_end)) : 0;
  if (freeEnd * 1000 > now) target = freeEnd;
  else if (paidThrough && paidThrough * 1000 > now) target = paidThrough;
  if (!target || target === sub.trial_end) return { action: 'none' };
  await request('POST', `subscriptions/${encodeURIComponent(sub.id)}`, { trial_end: String(target), proration_behavior: 'none' }, key);
  return { action: 'carried', until: isoFromUnix(target), was: isoFromUnix(sub.trial_end) };
}

// Is this client still waiting on us, so the checkout's trial is only a hold?
function waiting(profile, setup) {
  if (!isPaidPlan(profile)) return false;
  if (!('go_live_at' in profile)) return false;              // before the migration nothing is held
  if (profile.plan === 'front_desk') return !setup || setup.front_desk_status !== 'live';
  return !profile.go_live_at;
}

// Pushes a hold out when its end is close. Returns { action: 'none' | 'held', until? }.
async function hold(profile, sub, setup, { now = Date.now(), request = stripeRequest, key = process.env.STRIPE_SECRET_KEY } = {}) {
  if (!sub || sub.status !== 'trialing' || !sub.trial_end) return { action: 'none', why: 'not trialing' };
  if (!waiting(profile, setup)) return { action: 'none', why: 'live' };
  const endMs = sub.trial_end * 1000;
  if (endMs - now > HOLD_WITHIN_DAYS * DAY) return { action: 'none', why: 'not due' };
  const next = unix(Math.max(endMs, now)) + HOLD_DAYS * 86400;
  await request('POST', `subscriptions/${encodeURIComponent(sub.id)}`, { trial_end: String(next), proration_behavior: 'none' }, key);
  return { action: 'held', until: isoFromUnix(next), was: isoFromUnix(sub.trial_end) };
}

module.exports = { DAY, FREE_MONTH_DAYS, HOLD_DAYS, HOLD_WITHIN_DAYS, freeMonthEnd, mirror, anchor, carryOver, waiting, hold, isPaidPlan };
