// No monthly charge may land before the thing it pays for is live.
//
// A checkout's trial is only a hold until the owner marks the website live (Front Desk: the phone
// line). If that hold is about to run out while the client is still waiting on us, it is pushed out
// 30 days, written to the audit log, flagged in the exception queue and emailed to the owner. Nothing
// is charged and the client is not emailed. Used by the Stripe webhook (trial_will_end) and by the
// daily billing-guard-run, so a missed webhook can't let a charge through.
const sb = require('./supabase');
const { stripeRequest } = require('./stripe');
const goLive = require('./go-live');
const { PLANS } = require('./catalog');
const { audit } = require('./audit');
const mail = require('./email');

const longDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });

async function setupFor(accountId, db = sb.db) {
  const rows = await db('GET', `client_setup?select=front_desk_status,site_live_at&business_id=eq.${accountId}&limit=1`).catch(() => null);
  return (rows && rows[0]) || null;
}

// Checks one client. Returns { action: 'none' | 'held', ... }. Throws only if Stripe can't be reached.
async function guard(account, { setup, now = Date.now(), db = sb.db, request = stripeRequest, key = process.env.STRIPE_SECRET_KEY, sendEmail = mail.sendEmail } = {}) {
  if (!account || !account.stripe_subscription_id) return { action: 'none', why: 'no subscription' };
  if (setup === undefined) setup = account.plan === 'front_desk' ? await setupFor(account.id, db) : null;
  if (!goLive.waiting(account, setup)) return { action: 'none', why: 'live' };
  // Always the subscription as Stripe has it now: an event's copy can be stale.
  const live = await request('GET', `subscriptions/${encodeURIComponent(account.stripe_subscription_id)}`, null, key);
  const held = await goLive.hold(account, live, setup, { now, request, key });
  if (held.action !== 'held') return held;
  const planName = (PLANS[account.plan] && PLANS[account.plan].name) || 'their plan';
  const why = account.plan === 'front_desk' ? 'their phone line is not marked live yet' : 'their website is not marked live yet';
  await audit({ station: 'BILLING', kind: 'billing.charge_held', outcome: 'held', item: live.id, businessId: account.id, detail: `Not live yet: first charge moved from ${held.was} to ${held.until}` });
  await db('POST', 'risk_flags?on_conflict=kind,source_id', {
    body: { kind: 'other', source_id: `hold:${live.id}:${held.until.slice(0, 10)}`, business_id: account.id, title: `${account.business_name || account.email}: first charge held, not live yet`, detail: `The first ${planName} charge was moved to ${longDay(held.until)} because ${why}. Mark it live to set the real date.` },
    prefer: 'resolution=ignore-duplicates,return=minimal',
  }).catch(() => {});
  await sendEmail({ to: mail.OWNER, ...mail.templates.ownerChargeHeld({ business: account.business_name, email: account.email, plan: planName, was: longDay(held.was), until: longDay(held.until), why }) }).catch(() => {});
  return held;
}

// Every paid client with a subscription on file. Returns { checked, held, failed }.
async function run({ now = Date.now(), db = sb.db, request = stripeRequest, key = process.env.STRIPE_SECRET_KEY, sendEmail = mail.sendEmail } = {}) {
  const out = { checked: 0, held: 0, failed: 0 };
  if (!key) return { ...out, skipped: 'STRIPE_SECRET_KEY is not set' };
  const rows = (await db('GET', 'profiles?select=*&plan_status=eq.active&stripe_subscription_id=not.is.null&account_type=neq.comp&limit=2000')) || [];
  for (const account of rows) {
    if (!('go_live_at' in account)) return { ...out, skipped: 'migration-finish-dec13.sql has not been run' };
    try {
      const setup = account.plan === 'front_desk' ? await setupFor(account.id, db) : null;
      if (!goLive.waiting(account, setup)) continue;
      out.checked += 1;
      const r = await guard(account, { setup, now, db, request, key, sendEmail });
      if (r.action === 'held') out.held += 1;
    } catch (e) {
      out.failed += 1;
      console.error('billing guard', account.id, e.message);
      await audit({ station: 'BILLING', kind: 'billing.charge_held', outcome: 'failed', businessId: account.id, item: account.stripe_subscription_id, detail: `The hold could not be checked: ${e.message}` });
      await sendEmail({ to: mail.OWNER, ...mail.templates.ownerChargeHeld({ business: account.business_name, email: account.email, plan: (PLANS[account.plan] && PLANS[account.plan].name) || 'their plan', failed: e.message }) }).catch(() => {});
    }
  }
  return out;
}

module.exports = { guard, run, setupFor };
