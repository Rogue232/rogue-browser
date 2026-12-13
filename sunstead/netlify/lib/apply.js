// Applies a completed, paid checkout to a client account.
// Used by the Stripe webhook and by the admin "link this payment" action, so both behave the same.
const sb = require('./supabase');
const { stripeRequest } = require('./stripe');
const { PLANS } = require('./catalog');
const { ensureAnalyticsSite } = require('./analytics-provision');

async function cancelPreviousSubscription(previousId, keepId) {
  if (!previousId || previousId === keepId) return;
  try {
    await stripeRequest('DELETE', `subscriptions/${previousId}`, null, process.env.STRIPE_SECRET_KEY);
  } catch (e) {
    // Already gone is fine. Anything else should be visible to the owner, so re-throw.
    if (e.status !== 404) throw e;
  }
}

// product: { kind: 'plan'|'build'|'extra'|'addon', key }
// returns { kind, firstActivation, plan? }
async function applyPaidCheckout({ accountId, product, amountCents, mode, customerId, subscriptionId, nextBillingDate, trialEndsAt, billingInterval }) {
  const account = await sb.getProfile(accountId);
  if (!account) throw new Error('account not found');

  const accountType = account.account_type === 'comp' ? 'comp' : 'paid';

  // A checkout link that sells a build and its plan together (catalog.js BUNDLES): the build is applied,
  // then the plan from the same checkout's subscription. A build-only link applies the build alone.
  if (product.kind === 'bundle') {
    await applyPaidCheckout({ accountId, product: { kind: 'build', key: product.build }, customerId });
    if (!product.plan) return { kind: 'bundle', firstActivation: false, build: product.build, plan: null, filesOnly: true };
    const planResult = await applyPaidCheckout({
      accountId, product: { kind: 'plan', key: product.plan }, amountCents: PLANS[product.plan].cents, mode, customerId, subscriptionId, nextBillingDate, trialEndsAt, billingInterval,
    });
    return { ...planResult, kind: 'bundle', build: product.build, plan: product.plan, filesOnly: false };
  }

  if (product.kind === 'build') {
    const patch = { build: product.key, account_type: accountType };
    if (product.key === 'founding_five') patch.founding_five = true;
    if (customerId && !account.stripe_customer_id) patch.stripe_customer_id = customerId;
    await sb.updateProfile(accountId, patch);
    return { kind: 'build', firstActivation: false };
  }

  if (product.kind === 'extra') {
    // An extra page is bought on top of a build: never replace the client's build or plan.
    if (customerId && !account.stripe_customer_id) await sb.updateProfile(accountId, { stripe_customer_id: customerId });
    return { kind: 'extra', firstActivation: false, extra: product.key };
  }

  if (product.kind === 'addon') {
    // An add-on runs beside the plan: never cancel the plan's subscription here. A re-subscribe
    // replaces an earlier add-on subscription so the client isn't billed twice for it.
    await cancelPreviousSubscription(account.portal_addon_subscription_id, subscriptionId);
    const firstActivation = account.portal_addon_status !== 'active';
    const patch = {
      portal_addon_status: 'active',
      portal_addon_subscription_id: subscriptionId || null,
      portal_addon_rate_cents: amountCents,
      portal_addon_since: firstActivation ? new Date().toISOString() : account.portal_addon_since,
    };
    // Keep the customer the billing portal already uses; only fill it in when there is none.
    if (customerId && !account.stripe_customer_id) patch.stripe_customer_id = customerId;
    await sb.updateProfile(accountId, patch);
    return { kind: 'addon', firstActivation, addon: product.key };
  }

  // Plan purchase or upgrade. Upgrades replace the old subscription so the client is not billed twice.
  await cancelPreviousSubscription(account.stripe_subscription_id, subscriptionId);

  const plan = PLANS[product.key];
  const firstActivation = account.plan_status !== 'active' || !account.plan;
  await sb.updateProfile(accountId, {
    plan: plan.key,
    plan_status: 'active',
    pending_plan: null,
    account_type: accountType,
    // Grandfathering: the rate the client actually pays now becomes their locked rate.
    locked_rate_cents: amountCents,
    stripe_customer_id: customerId || account.stripe_customer_id,
    stripe_subscription_id: subscriptionId,
    next_billing_date: nextBillingDate || null,
    // trial_ends_at is set at go-live (netlify/lib/go-live.js), never from a checkout's own trial. The
    // webhook passes what go-live.mirror() says: null before the site is live, Stripe's date after.
    // undefined (the admin "link payment" path, Front Desk) leaves the field exactly as it is.
    ...(trialEndsAt !== undefined ? { trial_ends_at: trialEndsAt } : {}),
    // Yearly billing: locked_rate_cents stays the monthly rate; each yearly charge is 10x that.
    ...(billingInterval === 'year' ? { billing_interval: 'year' } : {}),
  });
  // Analytics turns itself on with the plan (when a domain is on file). Never throws.
  await ensureAnalyticsSite({ ...account, plan: plan.key, plan_status: 'active' });
  return { kind: 'plan', firstActivation, plan: plan.key, previousPlan: account.plan };
}

module.exports = { applyPaidCheckout, cancelPreviousSubscription };
