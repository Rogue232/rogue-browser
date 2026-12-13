// Stripe webhook: activates accounts when a payment completes and keeps plan status in sync.
// Configure in Stripe: Developers → Webhooks → endpoint https://<your-site>/.netlify/functions/stripe-webhook
// Events: checkout.session.completed, customer.subscription.created, customer.subscription.updated,
//         customer.subscription.deleted, and (Dec 7, 2026, billing history + the admin exception queue)
//         invoice.paid, invoice.payment_failed, charge.refunded, charge.dispute.created
// Products are recognised by the Payment Link used or the Price bought (IDs in netlify/lib/stripe-ids.js),
// never by the amount.
const { verifyStripeSignature, stripeRequest } = require('../lib/stripe');
const { identify, PLANS } = require('../lib/catalog');
const sb = require('../lib/supabase');
const { applyPaidCheckout } = require('../lib/apply');
const { ensureAnalyticsSite } = require('../lib/analytics-provision');
const { sendEmail, templates, OWNER } = require('../lib/email');
const { json } = require('../lib/http');
const { teardownFrontDesk } = require('../lib/vendors');
const billingEvents = require('../lib/stations/billing/billing-events');
const consent = require('../lib/consent');
const { LEGAL, CONSENT_TEXT } = require('../lib/legal');
const gotrue = require('../lib/gotrue');
const { BUNDLES, BUILDS, EXTRAS } = require('../lib/catalog');

const HANDLED = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', ...billingEvents.TYPES];

function toDate(unixSeconds) {
  return unixSeconds ? new Date(unixSeconds * 1000).toISOString().slice(0, 10) : null;
}

async function findAccount(session) {
  if (session.client_reference_id) {
    const p = await sb.getProfile(session.client_reference_id);
    if (p) return p;
  }
  const email = (session.customer_details && session.customer_details.email) || session.customer_email;
  if (email) {
    const rows = await sb.db('GET', `profiles?select=*&email=ilike.${encodeURIComponent(email.trim())}`);
    if (rows && rows[0]) return rows[0];
  }
  return null;
}

// What the subscription itself costs per period: the price on its first item.
// Plans are recognised from this, never from what was charged today (a free first month charges $0).
function subscriptionAmount(sub) {
  const item = sub && sub.items && sub.items.data && sub.items.data[0];
  const unit = item && item.price && item.price.unit_amount;
  return Number.isInteger(unit) ? unit * (item.quantity || 1) : null;
}

function toIso(unixSeconds) {
  return unixSeconds ? new Date(unixSeconds * 1000).toISOString() : null;
}

// The Price on the subscription's first item (what the plan is, whatever was charged today).
function subscriptionPriceId(sub) {
  const item = sub && sub.items && sub.items.data && sub.items.data[0];
  return (item && item.price && item.price.id) || null;
}

function periodEnd(sub) {
  return toDate(sub.current_period_end ?? (sub.items && sub.items.data[0] && sub.items.data[0].current_period_end));
}

// The Price bought in a one-time checkout. Only asked for when the Payment Link alone didn't identify it.
async function paymentPriceId(session) {
  try {
    const items = await stripeRequest('GET', `checkout/sessions/${session.id}/line_items`, { limit: 1 }, process.env.STRIPE_SECRET_KEY);
    const row = items && items.data && items.data[0];
    return (row && row.price && row.price.id) || null;
  } catch (e) {
    if (e.status === 404) return null;
    throw e; // Stripe unreachable: let Stripe retry the event
  }
}

// Payment Link first, then Price. Returns the IDs too, so an unmatched payment can be linked later.
async function identifySession(s, sub) {
  const paymentLinkId = (typeof s.payment_link === 'string' ? s.payment_link : s.payment_link && s.payment_link.id) || null;
  let priceId = sub ? subscriptionPriceId(sub) : null;
  let product = identify({ mode: s.mode, paymentLinkId, priceId });
  if (!product && s.mode === 'payment') {
    priceId = await paymentPriceId(s);
    if (priceId) product = identify({ mode: s.mode, priceId });
  }
  return { product, paymentLinkId, priceId };
}

// The "your plan is active" email is for legacy (grandfathered) plans only. New Core clients hear from
// us at go-live instead (the site-live email), so they don't get two welcomes.
async function afterPlanActivated(account, result) {
  const plan = PLANS[result.plan];
  if (result.firstActivation && plan && plan.legacy) {
    await sendEmail({ to: account.email, ...templates.welcomePaid(account.owner_first_name || 'there', plan.name) }).catch(() => {});
  }
}

// Stripe's own "I agree to the Terms of Service" checkbox on the Payment Links (consent_collection:
// terms_of_service = required). When the buyer ticked it, a consent record (surface 'checkout') is
// written with the Terms version in force. Never throws: the purchase is applied either way.
async function recordCheckoutConsent(s, account) {
  if (!s || !s.consent || s.consent.terms_of_service !== 'accepted') return false;
  try {
    const email = (s.customer_details && s.customer_details.email) || s.customer_email || (account && account.email) || null;
    await consent.record({
      surface: 'checkout', businessId: account ? account.id : null, userId: account ? account.id : null, email,
      text: CONSENT_TEXT.checkout, versions: { terms: LEGAL.terms.version, privacy: LEGAL.privacy.version },
      sourceRef: s.id, at: s.created ? new Date(s.created * 1000).toISOString() : undefined,
    });
    return true;
  } catch (e) {
    console.error('checkout consent', e.message);
    return false;
  }
}

const SITE = () => (process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, '');
const buyerEmail = (s) => ((s.customer_details && s.customer_details.email) || s.customer_email || '').trim().toLowerCase() || null;
function customField(s, key) {
  const f = (s.custom_fields || []).find((x) => x.key === key);
  return f && f.text && f.text.value ? String(f.text.value).trim().slice(0, 200) : '';
}

// Payment is the signup (Dec 12, 2026): a public checkout from an email with no account creates the
// dashboard account. Supabase makes the user (invite, no email from Supabase) and the database trigger
// makes the profile; the one-time sign-in link comes back to us and goes out in our own email.
// Returns { account, link } or null when there is no email to create it from.
async function accountFromCheckout(s) {
  const email = buyerEmail(s);
  if (!email) return null;
  const name = ((s.customer_details && s.customer_details.name) || '').trim();
  const data = {
    business_name: customField(s, 'business_name') || name,
    owner_first_name: name.split(/\s+/)[0] || '',
    phone: (s.customer_details && s.customer_details.phone) || '',
    source: 'checkout',
  };
  const redirect = `${SITE()}/portal/dashboard.html`;
  let r = await gotrue.adminGenerateLink({ type: 'invite', email, data, redirect_to: redirect });
  // Already a sign-in user (no profile matched by email, or a race with a retry): a magic link instead.
  if (r.error && (r.status === 422 || /already|registered|exists/i.test(r.error))) {
    r = await gotrue.adminGenerateLink({ type: 'magiclink', email, redirect_to: redirect });
  }
  if (r.error) throw new Error(`creating the account failed: ${r.error}`);
  const d = r.data || {};
  const id = d.id || (d.user && d.user.id);
  const link = d.action_link || (d.properties && d.properties.action_link) || null;
  if (!id) throw new Error('creating the account returned no user');
  const account = await sb.getProfile(id);
  if (!account) throw new Error('the new account has no profile yet');
  return { account, link, created: true };
}

// A one-time sign-in link for an existing account (never throws: the email says how to get one).
async function signInLink(email) {
  const r = await gotrue.adminGenerateLink({ type: 'magiclink', email, redirect_to: `${SITE()}/portal/dashboard.html` }).catch(() => ({ error: 'unreachable' }));
  const d = (r && r.data) || {};
  return d.action_link || (d.properties && d.properties.action_link) || null;
}

// A product sold on a public Payment Link (Dec 13, 2026: one link per build, per plan and per
// build-only option, plus the combined links if they are ever made). Buying one is the signup.
function isPublicProduct(product) {
  if (!product) return false;
  if (product.kind === 'bundle' || product.kind === 'build' || product.kind === 'extra') return true;
  return product.kind === 'plan' && !!PLANS[product.key] && !PLANS[product.key].legacy;
}

// The buyer's "you're in" email with the one-time sign-in link, and the owner's note.
async function afterPublicCheckout(s, account, product, made) {
  let name, plan = null, filesOnly = false;
  if (product.kind === 'bundle') {
    const bundle = BUNDLES[product.key];
    name = bundle.name; plan = product.plan || null; filesOnly = !!product.filesOnly;
  } else if (product.kind === 'plan') {
    name = PLANS[product.key].name; plan = product.key;
  } else {
    const item = BUILDS[product.key] || EXTRAS[product.key] || {};
    name = item.name || product.key;
  }
  // A client who already has an account (an upgrade, an extra page, the plan after the build) gets
  // Stripe's receipt only: the welcome and sign-in link go to the buyer whose account was just made.
  if (product.kind !== 'bundle' && !(made && made.created)) return;
  const email = account.email || buyerEmail(s);
  const link = made && made.link ? made.link : await signInLink(email);
  await sendEmail({ to: email, ...templates.checkoutWelcome({
    first: account.owner_first_name || 'there', name, plan: plan ? PLANS[plan].name : null,
    filesOnly, frontDesk: plan === 'front_desk', link,
  }) }).catch((e) => console.error('checkout welcome', e.message));
  await sendEmail({ to: OWNER, ...templates.ownerCheckout({ email, business: account.business_name, name, created: !!(made && made.created) }) }).catch(() => {});
}

async function onCheckoutCompleted(s) {
  if (s.payment_status !== 'paid' && s.payment_status !== 'no_payment_required') return;
  let sub = null;
  if (s.mode === 'subscription' && s.subscription) {
    sub = await stripeRequest('GET', `subscriptions/${s.subscription}`, null, process.env.STRIPE_SECRET_KEY);
  }
  // The amount is recorded (it becomes the locked rate for a plan) but never used to identify anything.
  const amount = subscriptionAmount(sub) ?? s.amount_subtotal ?? s.amount_total;
  const { product, paymentLinkId, priceId } = await identifySession(s, sub);
  let account = await findAccount(s);
  let made = null;
  if (!account && isPublicProduct(product)) {
    made = await accountFromCheckout(s);
    account = made && made.account;
  }
  const agreed = await recordCheckoutConsent(s, account);
  if (agreed && account && isPublicProduct(product)) {
    await sb.updateProfile(account.id, { terms_version_accepted: LEGAL.terms.version, privacy_version_accepted: LEGAL.privacy.version, legal_accepted_at: new Date().toISOString() }).catch((e) => console.error('checkout legal versions', e.message));
  }

  if (!account || !product) {
    const email = (s.customer_details && s.customer_details.email) || s.customer_email || null;
    await sb.db('POST', 'unmatched_payments', {
      body: {
        stripe_session_id: s.id,
        email,
        mode: s.mode,
        amount_cents: amount ?? 0,
        payload: { customer: s.customer, subscription: s.subscription, product: product || null, payment_link: paymentLinkId, price_id: priceId },
      },
      prefer: 'resolution=ignore-duplicates,return=minimal',
    });
    await sendEmail({ to: OWNER, ...templates.ownerPaymentUnmatched(email, amount ?? 0, s.mode) }).catch(() => {});
    return;
  }

  const hasPlan = product.kind === 'plan' || (product.kind === 'bundle' && !!product.plan);
  const result = await applyPaidCheckout({
    accountId: account.id,
    product,
    amountCents: amount,
    mode: s.mode,
    customerId: s.customer,
    subscriptionId: s.subscription,
    nextBillingDate: hasPlan && sub ? periodEnd(sub) : null,
    trialEndsAt: hasPlan && sub ? toIso(sub.trial_end) : undefined,
  });

  if (result.kind === 'plan') await afterPlanActivated(account, result);
  if (isPublicProduct(product)) await afterPublicCheckout(s, account, product, made);
  if (result.kind === 'addon' && result.firstActivation) {
    await sendEmail({ to: account.email, ...templates.addonActive(account.owner_first_name || 'there') }).catch(() => {});
  }
}

// A plan subscription started outside a checkout (for example Core created by hand at go-live, with its
// free month set to end 30 days later) is attached to the client through their Stripe customer, once.
// Only for a client with no active plan, so this can never replace or cancel a running subscription.
async function attachByCustomer(sub) {
  if (!sub.customer) return;
  const priceId = subscriptionPriceId(sub);
  const product = priceId ? identify({ mode: 'subscription', priceId }) : null;
  if (!product || product.kind !== 'plan') return;
  const rows = await sb.db('GET', `profiles?select=*&stripe_customer_id=eq.${encodeURIComponent(sub.customer)}`);
  const account = rows && rows.length === 1 ? rows[0] : null;
  if (!account || account.plan_status === 'active') return;
  const result = await applyPaidCheckout({
    accountId: account.id,
    product,
    amountCents: subscriptionAmount(sub),
    mode: 'subscription',
    customerId: sub.customer,
    subscriptionId: sub.id,
    nextBillingDate: periodEnd(sub),
    trialEndsAt: sub.status === 'trialing' ? toIso(sub.trial_end) : null,
  });
  await afterPlanActivated(account, result);
}

async function onSubscriptionChanged(sub, deleted) {
  const ended = deleted || ['canceled', 'unpaid', 'incomplete_expired'].includes(sub.status);
  const rows = await sb.db('GET', `profiles?select=*&stripe_subscription_id=eq.${encodeURIComponent(sub.id)}`);
  const account = rows && rows[0];
  if (!account) {
    // Not a plan subscription we know: it may be the Portal add-on.
    const addonRows = await sb.db('GET', `profiles?select=*&portal_addon_subscription_id=eq.${encodeURIComponent(sub.id)}`);
    const owner = addonRows && addonRows[0];
    if (owner) {
      const patch = { portal_addon_status: ended ? 'inactive' : 'active' };
      const amount = subscriptionAmount(sub);
      if (!ended && amount) patch.portal_addon_rate_cents = amount;
      await sb.updateProfile(owner.id, patch);
      return;
    }
    // Or a new plan subscription started outside a checkout. Anything else (an old subscription we
    // already replaced) needs nothing.
    if (!ended && ['active', 'trialing'].includes(sub.status)) await attachByCustomer(sub);
    return;
  }
  if (ended) {
    await sb.updateProfile(account.id, { plan_status: 'inactive', next_billing_date: null });
    // Front Desk ended (the subscription itself, not a cancel request still running): release the
    // client's Retell number and agent in this same run. Never throws; failures are flagged.
    if (account.plan === 'front_desk') await teardownFrontDesk(account, { trigger: 'subscription_ended' });
    return;
  }
  const patch = { plan_status: 'active', next_billing_date: periodEnd(sub), trial_ends_at: sub.status === 'trialing' ? toIso(sub.trial_end) : null };
  // A plan switch inside the Stripe billing portal changes the price in place (no new checkout), so keep
  // the profile's plan and locked rate in step with the subscription's Price. A Price we don't recognise
  // (for example a grandfathered client's own price before its ID is filled in) leaves plan and locked
  // rate exactly as they are.
  const amount = subscriptionAmount(sub);
  const priceId = subscriptionPriceId(sub);
  const product = priceId ? identify({ mode: 'subscription', priceId }) : null;
  if (amount && product && product.kind === 'plan' && (account.plan !== product.key || account.locked_rate_cents !== amount)) {
    patch.plan = product.key;
    patch.locked_rate_cents = amount;
    patch.pending_plan = null;
  }
  await sb.updateProfile(account.id, patch);
  // Moved off Front Desk (the subscription's price is now another plan): the phone line goes too.
  if (account.plan === 'front_desk' && patch.plan && patch.plan !== 'front_desk') {
    await teardownFrontDesk(account, { trigger: 'moved_off_front_desk' });
  }
  // A subscription that (re)activates outside a checkout — renewal, trial converting, a plan
  // switch in the billing portal — also gets analytics if it's somehow still missing. Never throws.
  await ensureAnalyticsSite({ ...account, plan: patch.plan || account.plan, plan_status: 'active' });
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
  const header = event.headers['stripe-signature'] || event.headers['Stripe-Signature'];

  let evt;
  try {
    evt = verifyStripeSignature(raw, header, process.env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return json(400, { error: 'Invalid signature' });
  }
  if (!HANDLED.includes(evt.type)) return json(200, { received: true, ignored: evt.type });

  // Idempotency: record the event first. A duplicate delivery is acknowledged and skipped.
  try {
    await sb.db('POST', 'stripe_events', { body: { id: evt.id, type: evt.type }, prefer: 'return=minimal' });
  } catch (e) {
    if (e.status === 409) return json(200, { received: true, duplicate: true });
    throw e;
  }

  try {
    if (evt.type === 'checkout.session.completed') await onCheckoutCompleted(evt.data.object);
    if (evt.type === 'customer.subscription.created') await onSubscriptionChanged(evt.data.object, false);
    if (evt.type === 'customer.subscription.updated') await onSubscriptionChanged(evt.data.object, false);
    if (evt.type === 'customer.subscription.deleted') await onSubscriptionChanged(evt.data.object, true);
    if (billingEvents.TYPES.includes(evt.type)) await billingEvents.handle(evt);
  } catch (err) {
    // Release the event so Stripe's retry can process it again.
    await sb.db('DELETE', `stripe_events?id=eq.${encodeURIComponent(evt.id)}`, { prefer: 'return=minimal' }).catch(() => {});
    console.error('stripe-webhook failed', evt.type, err.message);
    return json(500, { error: 'Processing failed; Stripe will retry' });
  }
  return json(200, { received: true });
};
