// "Cancel plan" in the dashboard (Plan & billing). The welcome email, the free-month reminder and the
// annual renewal notice all say a client can cancel from their dashboard: this is that button.
//
// Two taps, no call or email needed (owner, Dec 17, 2026): "Cancel plan" opens what cancelling does, with
// the date service ends and the client's own files balance; "Cancel my plan" cancels. No password or code
// is asked for a cancel: the client is already signed in, and it can be taken back until it takes effect.
//
// POST { action: 'look' }                      what cancelling would do: the sentences, the date service
//                                              ends and the files balance. Changes nothing.
// POST { action: 'cancel', confirm: 'CANCEL' } cancels, emails the confirmation and logs it in `agreements`.
// POST { action: 'keep' }                      takes back a cancellation that hasn't taken effect yet.
//
// What cancelling does depends on one fact, read from Stripe at that moment:
//   no monthly charge has landed yet  → the plan stops today and none ever lands (not live yet; or
//                                       live and inside the free month; or Front Desk before its
//                                       phone line is live)
//   a paid period is running          → the plan runs to the end of what is paid for, then stops
// A refund is never issued from here. The owner is told at once, and issues it in Stripe; the
// confirmation email (netlify/lib/email-triggers.js cancellation) then states it as a fact.
const sb = require('../lib/supabase');
const guard = require('../lib/auth-guard');
const agreements = require('../lib/agreements');
const { stripeRequest } = require('../lib/stripe');
const { resolveBusiness } = require('../lib/access');
const { audit } = require('../lib/audit');
const triggers = require('../lib/email-triggers');
const mail = require('../lib/email');
const { json, bearer, parseBody } = require('../lib/http');
const abuse = require('../lib/abuse');
const cancel = require('../lib/cancel');
const enc = encodeURIComponent;
const { plan, filesLine } = cancel;

exports.handler = async (event, context, deps = {}) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await (deps.userFromToken || sb.userFromToken)(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const access = await resolveBusiness(user, null);
  if (!access || access.role !== 'owner') return json(403, { error: 'Only the account owner can cancel the plan.' });
  const profile = access.profile;
  const b = parseBody(event) || {};
  const stripe = deps.stripeRequest || stripeRequest;
  const key = process.env.STRIPE_SECRET_KEY;
  const now = deps.now || Date.now();
  const mailTo = `Email ${mail.OWNER} and we'll take care of it.`;
  if (profile.is_admin) return json(409, { error: 'This is the studio\'s own account.' });
  if (!profile.stripe_subscription_id) return json(200, { can: false, why: 'no_plan', message: `There is no paid plan on this account to cancel. ${mailTo}` });

  const db = deps.db || sb.db;
  const seen = await cancel.look(profile, { now, db, stripe, key, cancelFacts: deps.cancelFacts });
  if (seen.error === 'no_plan') return json(200, { can: false, why: 'no_plan', message: `There is no running plan on this account. ${mailTo}` });
  if (seen.error) return json(502, { error: `Billing is unavailable right now. Please try again in a minute. ${mailTo}` });
  const { sub, what } = seen;

  if (b.action === 'look') return json(200, what);

  // Cancelling and taking it back each change Stripe and send email: five a day per account, counted
  // only once the request is one that would really go through.
  const limit = () => (deps.abuse || abuse).gate(event, 'plan.cancel', { account: profile.id }, { db: deps.db || sb.db, now, failOpen: true, actor: user.id });

  if (b.action === 'cancel') {
    if (b.confirm !== 'CANCEL') return json(400, { error: 'Confirm that you want to cancel.' });
    if (!what.can) return json(409, { error: what.why === 'already' ? `Your plan is already cancelled. It runs to ${what.endsOn}.` : `There is no running plan to cancel. ${mailTo}`, ...what });
    const stop = await limit();
    if (stop) return stop;
    const done = await cancel.execute(profile, sub, what, { source: 'the Cancel plan button in their dashboard', actor: user.id, now, stripe, key, mailDeps: deps.mail || {} });
    if (!done.ok) return json(502, { error: `That didn't go through, so nothing changed. Please try again in a minute. ${mailTo}` });
    const mailed = done.mailed;
    // The agreement log: what they were shown when they pressed, against the Cancellation page of that day.
    await agreements.cancelled({
      clientId: profile.id, userId: user.id, email: user.email || profile.email, method: 'portal',
      ip: guard.clientIp(event), userAgent: guard.userAgent(event), at: new Date(now).toISOString(), sourceRef: `cancel:${sub.id}:${new Date(now).toISOString()}`,
      detail: `Cancelled in the account (Plan & billing). Service ends ${what.mode === 'now' ? 'today' : what.endsOn}. Shown: ${what.lines.join(' ')}`,
    }, { db });
    return json(200, { cancelled: true, mode: what.mode, endsOn: what.endsOn || null, lines: what.lines, balance: what.balance, email: mailed && mailed.status });
  }

  if (b.action === 'keep') {
    if (what.why !== 'already' || !what.canKeep) return json(409, { error: 'There is no pending cancellation to take back.' });
    const stop = await limit();
    if (stop) return stop;
    try {
      await stripe('POST', `subscriptions/${enc(sub.id)}`, { cancel_at_period_end: 'false' }, key);
    } catch (e) {
      console.error('plan-cancel keep', e.message);
      return json(502, { error: `That didn't go through, so your plan is still set to end on ${what.endsOn}. Please try again in a minute.` });
    }
    await triggers.uncancelled(profile);
    await agreements.cancelled({
      kind: 'cancel_withdrawn', clientId: profile.id, userId: user.id, email: user.email || profile.email, method: 'portal',
      ip: guard.clientIp(event), userAgent: guard.userAgent(event), at: new Date(now).toISOString(), sourceRef: `keep:${sub.id}:${new Date(now).toISOString()}`,
      detail: `Cancellation taken back in the account. The plan carries on; it had been set to end on ${what.endsOn}.`,
    }, { db: deps.db || sb.db });
    await audit({ station: 'BILLING', kind: 'billing.cancel_withdrawn', outcome: 'done', actor: user.id, businessId: profile.id, item: sub.id, detail: 'Cancellation taken back from the dashboard: the plan carries on' });
    await (deps.sendEmail || mail.sendEmail)({ to: mail.OWNER, subject: `Kept their plan: ${profile.business_name || profile.email}`, text: `${profile.business_name || 'A client'} (${profile.email}) took back their cancellation. Their plan carries on as before.\n\nOwner view: ${mail.siteUrl()}/portal/admin.html`, replyTo: profile.email }).catch(() => {});
    return json(200, { kept: true });
  }
  return json(422, { error: 'Unknown action.' });
};
exports.plan = plan;
exports.filesLine = filesLine;
