// Cancelling a plan: what it would do, and doing it. One place for the three ways a plan is cancelled:
// the client's own two taps (netlify/functions/plan-cancel.js), an emailed cancellation the owner records
// (admin-client `email_cancel`) and the owner's confirmed press after 30 days unpaid (`dunning_cancel`).
//
// What cancelling does depends on one fact, read from Stripe at that moment:
//   no monthly charge has landed yet  -> the plan stops today and none ever lands
//   a paid period is running          -> the plan runs to the end of what is paid for, then stops
// A refund is never issued from here. The owner is told at once and issues it in Stripe; the
// confirmation email (email-triggers.js cancellation) then states it as a fact.
const sb = require('./supabase');
const { stripeRequest } = require('./stripe');
const { audit } = require('./audit');
const triggers = require('./email-triggers');
const pack = require('./email-pack');
const catalog = require('./catalog');
const mail = require('./email');
const P = require('../../portal/lib/plan-core.js');

const enc = encodeURIComponent;
const periodEnd = (sub) => sub && (sub.current_period_end ?? (sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].current_period_end));
const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : null);

// The files line the client reads before they confirm: their own balance, worked out from their
// payments at that moment (email-triggers.js cancelFacts, the same arithmetic as the confirmation email).
// `refundDue`: they are cancelling inside the refund window, so the build fee goes back and the balance is
// the whole build-only price. Nothing is guessed: with no build on record the line says so.
const DAY = 86400000;
function filesLine(files, { refundDue = false, now = Date.now() } = {}) {
  const until = pack.day(new Date(now + catalog.FILES_WINDOW_DAYS * DAY).toISOString());
  if (!files) return { known: false, line: `Your files balance isn't on record yet, so we can't show it here. Email ${mail.OWNER} and Nick will send it to you.` };
  const target = catalog.dollars(files.targetCents);
  if (refundDue) {
    return { known: true, unlocked: false, balance: target, paid: catalog.dollars(0), target, until,
      line: `Files balance: ${target}. Your build fee is refunded, so the site files stay with us unless you pay the build-only price. You have until ${until} to pay it and take them; after that we may delete them.` };
  }
  const paid = catalog.dollars(files.paidCents), balance = catalog.dollars(files.remainingCents);
  if (files.unlocked) return { known: true, unlocked: true, balance, paid, target, until, line: `Files balance: ${balance}. You've paid ${paid} in total, which reaches the build-only price, so your site files are yours to take. Ask for them by ${until}; after that we may delete them.` };
  return { known: true, unlocked: false, balance, paid, target, until,
    line: `Files balance: ${balance}. You've paid ${paid} of the ${target} build-only price. You have until ${until} to pay the balance and take your site files; after that we may delete them.` };
}

// The sentences the client reads before they confirm. Every date comes from the record or Stripe.
function plan(profile, sub, now = Date.now()) {
  if (!sub || ['canceled', 'incomplete_expired'].includes(sub.status)) return { can: false, why: 'no_plan' };
  const frontDesk = P.tier(profile) === 'front_desk';
  if (sub.cancel_at_period_end || sub.cancel_at) {
    const ends = iso(sub.cancel_at || periodEnd(sub));
    return { can: false, why: 'already', ends, endsOn: pack.day(ends), canKeep: !!ends && Date.parse(ends) > now };
  }
  if (sub.status === 'trialing') {
    const live = !!profile.go_live_at;
    const inWindow = live && profile.trial_ends_at && Date.parse(profile.trial_ends_at) > now;
    const lines = [];
    if (!live) {
      lines.push('Your plan stops today. No monthly charge has been taken, and none will be.');
      lines.push('Your site isn\'t live yet, so there is nothing to take down.');
      lines.push('We\'ll email you to confirm, including where your build fee stands.');
    } else if (frontDesk) {
      lines.push('Your plan stops today. Your phone line hadn\'t gone live, so no monthly charge has been taken and none will be.');
      lines.push('Your site comes down today.');
      lines.push('We\'ll email you to confirm, including where your build fee stands.');
    } else if (inWindow) {
      lines.push(`You're cancelling before ${pack.day(profile.trial_ends_at)}, so your build fee is refunded. We'll email you once the refund is issued.`);
      lines.push('Your site comes down today. No monthly charge has been taken, and none will be.');
    } else {
      lines.push('Your plan stops today. No monthly charge has been taken, and none will be.');
      lines.push('Your site comes down today.');
    }
    return { can: true, mode: 'now', ends: new Date(now).toISOString(), endsOn: 'today', lines, tail: ['Your domain stays yours.'], refundDue: !!inWindow && !frontDesk, files: live && !frontDesk };
  }
  const ends = iso(periodEnd(sub));
  if (!ends) return { can: false, why: 'unknown' };
  const on = pack.day(ends);
  return {
    can: true, mode: 'period_end', ends, endsOn: on,
    lines: [
      `Your plan runs to ${on}, which is already paid for. Nothing is charged after that.`,
      `After ${on} your site goes offline unless you've moved it.${frontDesk ? ' Phone answering ends the same day.' : ''}`,
    ],
    tail: ['Your domain stays yours.', `You can change your mind any time before ${on}.`],
    refundDue: false, files: true,
  };
}


// Reads the subscription and builds the whole picture: the sentences, the files line (when there is a
// site to have files for), then what never changes. Returns { sub, what } or { error: 'no_plan' | 'unavailable' }.
async function look(profile, { now = Date.now(), db = sb.db, stripe = stripeRequest, key = process.env.STRIPE_SECRET_KEY, cancelFacts = triggers.cancelFacts } = {}) {
  if (!profile.stripe_subscription_id) return { error: 'no_plan' };
  let sub;
  try {
    sub = await stripe('GET', `subscriptions/${enc(profile.stripe_subscription_id)}`, null, key);
  } catch (e) {
    if (e.status === 404) return { error: 'no_plan' };
    console.error('cancel look', e.message);
    return { error: 'unavailable' };
  }
  const what = plan(profile, sub, now);
  if (what.can) {
    const tail = what.tail || [];
    if (what.files) {
      let facts = null;
      try { facts = await cancelFacts(profile, db); } catch (e) { console.error('cancel files', e.message); }
      what.balance = filesLine(facts && facts.files, { refundDue: what.refundDue, now });
      what.lines = [...what.lines, what.balance.line, ...tail];
    } else {
      what.balance = null;
      what.lines = [...what.lines, ...tail];
    }
    delete what.tail; delete what.files;
  }
  return { sub, what };
}

// Cancels in Stripe, updates the record, tells the owner and sends the client's confirmation (once: the
// webhook reports the same cancellation and finds it already done). `today: true` stops the plan now
// whatever the period (the owner's press after 30 days unpaid). Returns { ok, after, mailed } or { ok: false, error }.
async function execute(profile, sub, what, { source, actor = null, today = false, now = Date.now(), stripe = stripeRequest, key = process.env.STRIPE_SECRET_KEY, mailDeps = {} } = {}) {
  const mode = today ? 'now' : what.mode;
  let after;
  try {
    after = mode === 'now'
      ? await stripe('DELETE', `subscriptions/${enc(sub.id)}`, null, key)
      : await stripe('POST', `subscriptions/${enc(sub.id)}`, { cancel_at_period_end: 'true' }, key);
  } catch (e) {
    console.error('cancel execute', e.message);
    await audit({ station: 'BILLING', kind: 'billing.cancel_requested', outcome: 'failed', actor, businessId: profile.id, item: sub.id, detail: `Stripe refused the cancellation: ${e.message}` });
    return { ok: false, error: e.message };
  }
  await audit({ station: 'BILLING', kind: 'billing.cancel_requested', outcome: 'done', actor, businessId: profile.id, item: sub.id, detail: `Cancelled (${source}): ${mode === 'now' ? 'stopped today' : `runs to ${what.endsOn}, then stops`}` });
  if (mode === 'now') await sb.updateProfile(profile.id, { plan_status: 'inactive', next_billing_date: null }).catch((e) => console.error('cancel profile', e.message));
  const mailed = await triggers.cancellation(profile, after || sub, { source, now, ...mailDeps });
  return { ok: true, mode, after, mailed };
}

module.exports = { plan, filesLine, look, execute, periodEnd, iso };
