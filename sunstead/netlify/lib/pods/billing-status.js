// Pod: billing status. Each day, for a client on a paid plan, ask Stripe how their subscription
// stands and compare it with the account: is a payment failing, does Stripe plan to charge on the
// day the account says, and is the price the locked one. Read-only toward Stripe: nothing here
// charges, retries, refunds or cancels.
//
// A failing payment is a "now" item: one entry in the exception queue (the same one the Stripe
// webhook raises, so there is never a second) and an email to the studio inbox the moment it is
// first seen. It closes when Stripe says the invoice is paid.
const P = require('../../../portal/lib/plan-core.js');
const { dollars, longDay } = require('./_util');

const DRIFT_MS = 3600000;   // Stripe's charge date and the account's may differ by this much, no more
const FAILING = new Set(['past_due', 'unpaid', 'incomplete', 'incomplete_expired']);
const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : null);

module.exports = {
  key: 'billing.status',
  name: 'Billing status',
  does: 'Asks Stripe how each paying client\'s subscription stands and compares it with their account. Read-only: it never charges or cancels.',
  watching: 'A failing payment, a charge date that doesn\'t match the account, a price that isn\'t the locked one.',
  schedule: 'Daily at 11:00 UTC',
  every: { days: 1, hourUtc: 11 },
  thresholds: { driftMinutes: DRIFT_MS / 60000 },
  applies(c) {
    if (!c.profileId) return 'No account yet, so nothing is billed';
    if (c.accountType === 'comp') return 'A free account: nothing is billed';
    if (!c.stripeSubscriptionId && !P.isActive(c.profile)) return 'No plan, so no monthly billing';
    return null;
  },
  async run(c, ctx) {
    if (!ctx.env.STRIPE_SECRET_KEY) return { outcome: 'dark', summary: 'The Stripe key isn\'t set in Netlify, so Stripe can\'t be asked.' };
    if (!c.stripeSubscriptionId) {
      return { outcome: 'problem', tier: 'today', title: `${c.business}: plan is active with no Stripe subscription`, summary: `The account says ${c.planName || 'a plan'} is active, and there is no Stripe subscription on file for it, so nothing will be charged.`, detail: { status: null } };
    }
    let sub;
    try { sub = await ctx.stripe('GET', `subscriptions/${encodeURIComponent(c.stripeSubscriptionId)}`, { 'expand[]': 'latest_invoice' }); }
    catch (e) {
      if (e.status === 404) return { outcome: 'problem', tier: 'today', title: `${c.business}: Stripe doesn't know their subscription`, summary: 'The subscription on file doesn\'t exist in Stripe (deleted there, or saved from test mode).', detail: { status: 'missing' } };
      throw e;
    }
    const inv = sub.latest_invoice && typeof sub.latest_invoice === 'object' ? sub.latest_invoice : null;
    const item = sub.items && sub.items.data && sub.items.data[0];
    const price = item && item.price ? item.price : null;
    const detail = {
      status: sub.status, trialEnd: iso(sub.trial_end), periodEnd: iso(sub.current_period_end || (item && item.current_period_end)), cancelAtPeriodEnd: !!sub.cancel_at_period_end,
      unitAmount: price ? price.unit_amount : null, interval: price && price.recurring ? price.recurring.interval : null, invoice: inv ? inv.id : null, invoiceStatus: inv ? inv.status : null,
    };

    if (FAILING.has(sub.status)) {
      const due = inv ? inv.amount_due : null;
      const title = `${c.business}: payment of ${dollars(due)} is failing`;
      const text = `Stripe says the subscription is "${String(sub.status).replace(/_/g, ' ')}"${inv && inv.attempt_count ? ` after ${inv.attempt_count} ${inv.attempt_count === 1 ? 'try' : 'tries'}` : ''}${inv && inv.next_payment_attempt ? `, and will try again on ${longDay(iso(inv.next_payment_attempt))}` : ''}. Nothing is cut off automatically: what happens next is your call.`;
      // Same queue item the webhook raises for this invoice (kind payment_failed, the invoice id).
      await ctx.raise(inv ? inv.id : `sub:${sub.id}`, { kind: 'payment_failed', tier: 'now', title, detail: text });
      return { outcome: 'problem', tier: 'now', raise: false, summary: `${title.slice(c.business.length + 2).replace(/^./, (m) => m.toUpperCase())}. ${text}`, detail };
    }
    // Paid again: close the failed-payment item for this invoice, if one is open.
    if (inv && inv.status === 'paid') await ctx.settle(inv.id, { kind: 'payment_failed', by: 'billing check: Stripe says paid' });

    const problems = [];
    const active = P.isActive(c.profile);
    if (sub.status === 'canceled' && active) problems.push('Stripe says the subscription is cancelled, and the account still says the plan is active');
    if (sub.status === 'paused') problems.push('The subscription is paused in Stripe');
    if (sub.status === 'trialing' && c.trialEndsAt && sub.trial_end && Math.abs(Date.parse(c.trialEndsAt) - sub.trial_end * 1000) > DRIFT_MS) {
      problems.push(`Stripe will first charge on ${longDay(iso(sub.trial_end))}, and the account says ${longDay(c.trialEndsAt)}`);
    }
    if (price && c.rateCents != null && price.unit_amount != null && (sub.status === 'trialing' || sub.status === 'active')) {
      const expect = detail.interval === 'year' ? c.rateCents * 10 : c.rateCents;
      if (price.unit_amount !== expect) problems.push(`Stripe bills ${dollars(price.unit_amount)} a ${detail.interval || 'month'}, and the locked rate makes that ${dollars(expect)}`);
    }
    if (problems.length) return { outcome: 'problem', tier: 'today', title: `${c.business}: Stripe and the account disagree`, summary: `${problems.join('. ')}.`, detail };

    let line;
    if (sub.status === 'trialing') line = c.trialEndsAt ? `Free month running. First charge ${longDay(c.trialEndsAt)}, the same date in Stripe.` : `Not live yet, so the first charge is on hold in Stripe (held to ${sub.trial_end ? longDay(iso(sub.trial_end)) : 'a later date'}; Mark live sets the real date).`;
    else if (sub.status === 'active') line = `Paid up${inv && inv.amount_paid != null ? ` (last invoice ${dollars(inv.amount_paid)})` : ''}.${detail.periodEnd ? ` Next charge ${longDay(detail.periodEnd)}.` : ''}${sub.cancel_at_period_end ? ' Set to end at the end of this period.' : ''}`;
    else if (sub.status === 'canceled') line = 'Cancelled in Stripe, and the account agrees.';
    else line = `Stripe says "${String(sub.status).replace(/_/g, ' ')}".`;
    return { outcome: 'ok', summary: line, detail };
  },
};
