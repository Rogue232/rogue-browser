// "Cancel plan" in the dashboard (Plan & billing). The welcome email, the free-month reminder and the
// annual renewal notice all say a client can cancel from their dashboard: this is that button.
//
// POST { action: 'look' }                      what cancelling would do, in sentences. Changes nothing.
// POST { action: 'cancel', confirm: 'CANCEL' } cancels. Needs a fresh step-up, like billing does.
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
const mfa = require('../lib/mfa');
const { stripeRequest } = require('../lib/stripe');
const { resolveBusiness } = require('../lib/access');
const { audit } = require('../lib/audit');
const triggers = require('../lib/email-triggers');
const pack = require('../lib/email-pack');
const catalog = require('../lib/catalog');
const mail = require('../lib/email');
const { json, bearer, parseBody } = require('../lib/http');
const abuse = require('../lib/abuse');
const P = require('../../portal/lib/plan-core.js');

const enc = encodeURIComponent;
const periodEnd = (sub) => sub && (sub.current_period_end ?? (sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].current_period_end));
const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : null);

// The files rule, said the same way wherever cancelling is explained. The amount is in the confirmation
// email, worked out from the record (email-triggers.js), never here.
const FILES = `Your site files unlock once you've paid the build-only price in total. Your confirmation email says where that stands. You have ${catalog.FILES_WINDOW_DAYS} days from today to pay any balance and take them; after that we may delete them.`;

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
      lines.push(FILES);
    } else {
      lines.push('Your plan stops today. No monthly charge has been taken, and none will be.');
      lines.push('Your site comes down today.');
    }
    lines.push('Your domain stays yours.');
    return { can: true, mode: 'now', lines };
  }
  const ends = iso(periodEnd(sub));
  if (!ends) return { can: false, why: 'unknown' };
  const on = pack.day(ends);
  return {
    can: true, mode: 'period_end', ends, endsOn: on,
    lines: [
      `Your plan runs to ${on}, which is already paid for. Nothing is charged after that.`,
      `After ${on} your site goes offline unless you've moved it.${frontDesk ? ' Phone answering ends the same day.' : ''}`,
      FILES,
      'Your domain stays yours.',
      `You can change your mind any time before ${on}.`,
    ],
  };
}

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

  let sub;
  try {
    sub = await stripe('GET', `subscriptions/${enc(profile.stripe_subscription_id)}`, null, key);
  } catch (e) {
    if (e.status === 404) return json(200, { can: false, why: 'no_plan', message: `There is no running plan on this account. ${mailTo}` });
    console.error('plan-cancel', e.message);
    return json(502, { error: `Billing is unavailable right now. Please try again in a minute. ${mailTo}` });
  }
  const what = plan(profile, sub, now);

  if (b.action === 'look') return json(200, what);

  // Cancelling and taking it back each change Stripe and send email: five a day per account, counted
  // only once the request is one that would really go through.
  const limit = () => (deps.abuse || abuse).gate(event, 'plan.cancel', { account: profile.id }, { db: deps.db || sb.db, now, failOpen: true, actor: user.id });

  if (b.action === 'cancel') {
    const gate = await mfa.stepUpGate(user, deps.stepUp);
    if (gate) return json(403, gate);
    if (b.confirm !== 'CANCEL') return json(400, { error: 'Confirm that you want to cancel.' });
    if (!what.can) return json(409, { error: what.why === 'already' ? `Your plan is already cancelled. It runs to ${what.endsOn}.` : `There is no running plan to cancel. ${mailTo}`, ...what });
    const stop = await limit();
    if (stop) return stop;
    let after;
    try {
      after = what.mode === 'now'
        ? await stripe('DELETE', `subscriptions/${enc(sub.id)}`, null, key)
        : await stripe('POST', `subscriptions/${enc(sub.id)}`, { cancel_at_period_end: 'true' }, key);
    } catch (e) {
      console.error('plan-cancel', e.message);
      await audit({ station: 'BILLING', kind: 'billing.cancel_requested', outcome: 'failed', actor: user.id, businessId: profile.id, item: sub.id, detail: `Stripe refused the cancellation: ${e.message}` });
      return json(502, { error: `That didn't go through, so nothing changed. Please try again in a minute. ${mailTo}` });
    }
    await audit({ station: 'BILLING', kind: 'billing.cancel_requested', outcome: 'done', actor: user.id, businessId: profile.id, item: sub.id, detail: what.mode === 'now' ? 'Cancelled from the dashboard: stopped today, before any monthly charge' : `Cancelled from the dashboard: runs to ${what.ends.slice(0, 10)}` });
    if (what.mode === 'now') await sb.updateProfile(profile.id, { plan_status: 'inactive', next_billing_date: null }).catch((e) => console.error('plan-cancel profile', e.message));
    // The record, the owner's note and the confirmation email (once: the webhook reports the same
    // cancellation and finds it already done).
    const mailed = await triggers.cancellation(profile, after || sub, { source: 'the Cancel plan button in their dashboard', now, ...(deps.mail || {}) });
    return json(200, { cancelled: true, mode: what.mode, endsOn: what.endsOn || null, lines: what.lines, email: mailed && mailed.status });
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
    await audit({ station: 'BILLING', kind: 'billing.cancel_withdrawn', outcome: 'done', actor: user.id, businessId: profile.id, item: sub.id, detail: 'Cancellation taken back from the dashboard: the plan carries on' });
    await (deps.sendEmail || mail.sendEmail)({ to: mail.OWNER, subject: `Kept their plan: ${profile.business_name || profile.email}`, text: `${profile.business_name || 'A client'} (${profile.email}) took back their cancellation. Their plan carries on as before.\n\nOwner view: ${mail.siteUrl()}/portal/admin.html`, replyTo: profile.email }).catch(() => {});
    return json(200, { kept: true });
  }
  return json(422, { error: 'Unknown action.' });
};
exports.plan = plan;
