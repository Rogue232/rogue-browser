// Stripe webhook: activates accounts when a payment completes and keeps plan status in sync.
// Configure in Stripe: Developers → Webhooks → endpoint https://<your-site>/.netlify/functions/stripe-webhook
// Events: checkout.session.completed, customer.subscription.created, customer.subscription.updated,
//         customer.subscription.deleted, customer.subscription.trial_will_end (Dec 13, 2026), and
//         (Dec 7, 2026, billing history + the admin exception queue)
//         invoice.paid, invoice.payment_failed, charge.refunded, charge.dispute.created
// Products are recognised by the checkout the site made for an approved preview (its metadata, which
// only this server can write), by the Payment Link used, or by the Price bought (IDs in
// netlify/lib/stripe-ids.js), never by the amount.
// The free month starts at go-live, never at checkout: trial_ends_at is written by the owner's
// "Mark live" action (netlify/lib/go-live.js) and only mirrored here afterwards.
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
const agreements = require('../lib/agreements');
const { LEGAL, CONSENT_TEXT } = require('../lib/legal');
const gotrue = require('../lib/gotrue');
const { BUNDLES, BUILDS, EXTRAS } = require('../lib/catalog');
const previews = require('../lib/previews');
const goLive = require('../lib/go-live');
const { audit } = require('../lib/audit');
const billingGuard = require('../lib/billing-guard');
const mailer = require('../lib/mailer');
const triggers = require('../lib/email-triggers');
const P = require('../../portal/lib/plan-core.js');

const HANDLED = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.trial_will_end', ...billingEvents.TYPES];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

// 'year' for a yearly plan, otherwise 'month'.
function subscriptionInterval(sub) {
  const item = sub && sub.items && sub.items.data && sub.items.data[0];
  const r = item && item.price && item.price.recurring;
  return r && r.interval === 'year' ? 'year' : 'month';
}

// The preview a site-made checkout was opened for (netlify/lib/checkout.js writes its id in the
// session's metadata). Returns { preview, product } or null for any other checkout. If the row has
// gone, the metadata alone still says what was bought.
async function previewPurchase(s) {
  const m = s.metadata || {};
  if (!m.sunstead_preview || !UUID.test(m.sunstead_preview)) return null;
  const rows = await sb.db('GET', `previews?select=*&id=eq.${m.sunstead_preview}&limit=1`).catch(() => null);
  const preview = (rows && rows[0]) || null;
  const basis = preview || { build: m.build, plan: m.plan === 'none' ? null : m.plan, billing: m.billing, launch: m.launch, extra_pages: Number(m.extra_pages) || 0 };
  let q;
  try { q = previews.quote(basis); } catch { return null; }
  return {
    preview, quote: q,
    product: { kind: 'bundle', key: q.bundle, build: q.build, plan: q.plan, setup: q.setupCents ? 'phone_setup' : null, filesOnly: q.filesOnly },
  };
}

const setupFor = (accountId) => billingGuard.setupFor(accountId);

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

// The "your plan is active" email is for legacy (grandfathered) plans only. New Lead Catch clients hear from
// us at go-live instead (the site-live email), so they don't get two welcomes.
async function afterPlanActivated(account, result) {
  const plan = PLANS[result.plan];
  if (result.firstActivation && plan && plan.legacy) {
    await mailer.send('welcomePaid', { to: account.email, fields: { first: account.owner_first_name, plan: P.planName(result.plan) }, eventKey: `planactive:${account.id}:${result.plan}`, businessId: account.id });
  }
}

// Stripe's own "I agree to the Terms of Service" checkbox on the Payment Links (consent_collection:
// terms_of_service = required). When the buyer ticked it, a consent record (surface 'checkout') is
// written with the Terms version in force. Never throws: the purchase is applied either way.
// The renewal sentence a site-made checkout showed (approve step and beside Stripe's pay button), kept
// with the acceptance. A hand-made payment link shows its own text, so nothing is added for those.
function renewalShown(s, preview) {
  const key = s && s.metadata && s.metadata.renewal_line;
  if (!key || !preview) return '';
  let w; try { w = previews.words(preview); } catch { return ''; }
  return w.renewKey === key ? ` Renewal line shown (${key}): "${w.renew}"` : ` Renewal line shown: ${key}`;
}
async function recordCheckoutConsent(s, account, preview = null) {
  if (!s || !s.consent || s.consent.terms_of_service !== 'accepted') return false;
  try {
    const email = (s.customer_details && s.customer_details.email) || s.customer_email || (account && account.email) || null;
    await consent.record({
      surface: 'checkout', businessId: account ? account.id : null, userId: account ? account.id : null, email,
      text: CONSENT_TEXT.checkout + renewalShown(s, preview), versions: { terms: LEGAL.terms.version, privacy: LEGAL.privacy.version },
      sourceRef: s.id, at: s.created ? new Date(s.created * 1000).toISOString() : undefined,
      // The webhook comes from Stripe, not the buyer: the connection that pressed "Approve & launch" is the evidence.
      ip: preview ? preview.approved_ip : null, userAgent: preview ? preview.approved_ua : null,
    });
    // The agreement log: one row for the Terms and one for the Privacy Policy, each with the hash of the
    // version in force, the checkout session and the renewal line the buyer was shown.
    await agreements.accepted({
      clientId: account ? account.id : null, userId: account ? account.id : null, email, method: 'checkout checkbox',
      versions: { terms: LEGAL.terms.version, privacy: LEGAL.privacy.version }, checkoutSessionId: s.id,
      detail: CONSENT_TEXT.checkout + renewalShown(s, preview), recordedBy: 'stripe', sourceRef: s.id,
      at: s.created ? new Date(s.created * 1000).toISOString() : undefined,
      ip: preview ? preview.approved_ip : null, userAgent: preview ? preview.approved_ua : null,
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
  if (f && f.dropdown && f.dropdown.value) return String(f.dropdown.value).slice(0, 200);
  return f && f.text && f.text.value ? String(f.text.value).trim().slice(0, 200) : '';
}

// The optional portfolio question on a site-made checkout. "Yes" is a consent record of its own, in
// the exact words shown; "No" or no answer records nothing and grants nothing. Never throws.
async function recordPortfolioChoice(s, account, preview) {
  const answer = customField(s, 'portfolio');
  if (!account || (answer !== 'yes' && answer !== 'no')) return;
  try {
    if (answer === 'yes') {
      await consent.record({
        surface: 'checkout', businessId: account.id, userId: account.id, email: buyerEmail(s) || account.email, text: CONSENT_TEXT.portfolio, versions: {},
        portfolioOk: true, ip: preview ? preview.approved_ip : null, userAgent: preview ? preview.approved_ua : null, sourceRef: `portfolio:${s.id}`,
      });
    }
    await sb.updateProfile(account.id, { portfolio_ok: answer === 'yes' });
  } catch (e) { console.error('portfolio choice', e.message); }
}

// Payment is the signup (Dec 12, 2026): a public checkout from an email with no account creates the
// dashboard account. Supabase makes the user (invite, no email from Supabase) and the database trigger
// makes the profile; the one-time sign-in link comes back to us and goes out in our own email.
// Returns { account, link } or null when there is no email to create it from.
async function accountFromCheckout(s, preview = null) {
  const email = buyerEmail(s);
  if (!email) return null;
  const name = ((s.customer_details && s.customer_details.name) || '').trim();
  const data = {
    business_name: (preview && preview.business_name) || customField(s, 'business_name') || name,
    owner_first_name: (preview && preview.first_name) || name.split(/\s+/)[0] || '',
    phone: (s.customer_details && s.customer_details.phone) || '',
    ...(preview && preview.domain ? { domain: preview.domain } : {}),
    source: preview ? 'preview' : 'checkout',
  };
  const redirect = `${SITE()}/portal/dashboard.html`;
  // Tell the new-account webhook this one is ours (netlify/lib/fake-account.js).
  await require('../lib/fake-account').mark(sb.db, email);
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
async function afterPublicCheckout(s, account, product, made, bought = null) {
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
  // A site-made checkout knows what the preview promised (live within the hour, or the finished site
  // for review in 5 or 10 business days). A hand-sent Payment Link is for a preview that is ready.
  const q = bought && bought.quote;
  const launch = q ? q.launch : (filesOnly ? 'mockup' : 'ready');
  // 1. The way in: a one-time sign-in link (sent once per checkout).
  const signIn = templates.checkoutSignIn({ first: account.owner_first_name, link, launch: (product.kind === 'bundle' && !filesOnly) || (product.kind === 'build' && BUILDS[product.key]) ? launch : null });
  await mailer.raw('checkoutSignIn', { to: email, subject: signIn.subject, text: signIn.text, eventKey: `signin:${s.id}`, businessId: account.id }).catch((e) => console.error('sign-in email', e.message));
  // 2. What happens next, in the approved words: F1 (a plan build that comes for review), B1 (design
  //    and files only). A preview that launches now gets its next email at go-live (F4).
  if (product.kind === 'bundle') {
    const fresh = (await sb.getProfile(account.id).catch(() => null)) || account;
    await triggers.afterPayment(fresh, { sessionId: s.id, launch, filesOnly, hasPlan: !!plan }).catch((e) => console.error('after-payment email', e.message));
  }
  await sendEmail({ to: OWNER, ...templates.ownerCheckout({ email, business: account.business_name, name, created: !!(made && made.created) }) }).catch(() => {});
}

// What was bought, as paid: the emails state it later (the refund sentence, the build-only fee, the
// Front Desk setup fee). A record of this purchase, never a price list. Never throws.
async function recordPurchase(account, product, bought, s) {
  if (!account || !product || product.kind !== 'bundle') return;
  try {
    const q = bought && bought.quote;
    const bundle = BUNDLES[product.key] || {};
    const buildKey = q ? q.build : bundle.build;
    const facts = {
      build_type: buildKey === 'one_pager_launch' ? 'one-pager' : buildKey === 'website_launch' ? 'website' : null,
      build_fee_cents: q ? q.buildCents + q.extraCents : (bundle.filesOnly ? bundle.cents : (BUILDS[buildKey] && BUILDS[buildKey].cents)) || null,
      build_fee_paid_at: s.created ? new Date(s.created * 1000).toISOString() : new Date().toISOString(),
      files_only: !!(q ? q.filesOnly : bundle.filesOnly),
    };
    if (q && q.setupCents) facts.setup_fee_cents = q.setupCents;
    const preview = bought && bought.preview;
    if (preview && !account.domain_hold && preview.domain) facts.domain_hold = preview.domain_mode === 'own' ? 'client_owned' : 'sunstead_registered';
    await sb.updateProfile(account.id, facts);
  } catch (e) { console.error('purchase facts', e.message); } // before the migration these columns don't exist
}

async function onCheckoutCompleted(s) {
  if (s.payment_status !== 'paid' && s.payment_status !== 'no_payment_required') return;
  let sub = null;
  if (s.mode === 'subscription' && s.subscription) {
    sub = await stripeRequest('GET', `subscriptions/${s.subscription}`, null, process.env.STRIPE_SECRET_KEY);
  }
  // The amount is recorded (it becomes the locked rate for a plan) but never used to identify anything.
  const amount = subscriptionAmount(sub) ?? s.amount_subtotal ?? s.amount_total;
  // A checkout the site made for an approved preview says what it is; anything else is matched by
  // its Payment Link or Price.
  const bought = await previewPurchase(s);
  const preview = bought && bought.preview;
  const { product, paymentLinkId, priceId } = bought
    ? { product: bought.product, paymentLinkId: null, priceId: sub ? subscriptionPriceId(sub) : null }
    : await identifySession(s, sub);
  let account = await findAccount(s);
  let made = null;
  if (!account && isPublicProduct(product)) {
    made = await accountFromCheckout(s, preview);
    account = made && made.account;
  }
  const agreed = await recordCheckoutConsent(s, account, preview);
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
  const planKey = product.kind === 'plan' ? product.key : product.plan;
  // Before go-live (and, on Front Desk, before the line is live) the checkout's trial is only a hold:
  // there is no charge date to show yet.
  const isWaiting = hasPlan && goLive.waiting({ ...account, plan: planKey, plan_status: 'active', account_type: account.account_type === 'comp' ? 'comp' : 'paid' },
    planKey === 'front_desk' ? await setupFor(account.id) : null);
  // A live client buying another plan on its link: the new subscription's own trial is not a second
  // free month. The next charge stays where the account already had it (go-live.js carryOver), decided
  // before the old subscription is cancelled below.
  let carried = { action: 'none' };
  if (hasPlan && sub && account.go_live_at && account.stripe_subscription_id && account.stripe_subscription_id !== sub.id && planKey !== 'front_desk') {
    const previous = await stripeRequest('GET', `subscriptions/${encodeURIComponent(account.stripe_subscription_id)}`, null, process.env.STRIPE_SECRET_KEY)
      .catch((e) => { if (e.status === 404) return null; throw e; });
    carried = await goLive.carryOver(account, sub, previous);
    if (carried.action === 'carried') {
      await audit({ station: 'BILLING', kind: 'billing.charge_date_kept', outcome: 'done', item: sub.id, businessId: account.id, detail: `Plan change: next charge kept at ${carried.until} (the new subscription came with ${carried.was})` });
    }
  }
  const result = await applyPaidCheckout({
    accountId: account.id,
    product,
    amountCents: amount,
    mode: s.mode,
    customerId: s.customer,
    subscriptionId: s.subscription,
    nextBillingDate: hasPlan && sub && !isWaiting ? (carried.action === 'carried' ? carried.until.slice(0, 10) : periodEnd(sub)) : null,
    trialEndsAt: hasPlan && sub ? goLive.mirror(account, sub, planKey) : undefined,
    billingInterval: hasPlan && sub ? subscriptionInterval(sub) : undefined,
  });

  if (preview) {
    await sb.db('PATCH', `previews?id=eq.${preview.id}`, {
      body: { status: 'paid', paid_at: new Date().toISOString(), business_id: account.id, stripe_session_id: s.id, updated_at: new Date().toISOString() }, prefer: 'return=minimal',
    }).catch((e) => console.error('preview paid', e.message));
    if (preview.domain && !account.domain) await sb.updateProfile(account.id, { domain: preview.domain }).catch(() => {});
    await audit({ station: 'PREVIEW', kind: 'preview.paid', outcome: 'done', item: preview.id, businessId: account.id, detail: `${bought.quote.bundle} paid in checkout ${s.id}` });
  }
  await recordPortfolioChoice(s, account, preview);
  await recordPurchase(account, product, bought, s);

  if (result.kind === 'plan') await afterPlanActivated(account, result);
  if (isPublicProduct(product)) await afterPublicCheckout(s, account, product, made, bought);
  if (result.kind === 'addon' && result.firstActivation) {
    await mailer.send('addonActive', { to: account.email, fields: { first: account.owner_first_name }, eventKey: `addon:${account.id}:${s.id}`, businessId: account.id });
  }
}

// A plan subscription started outside a checkout (for example Lead Catch created by hand at go-live, with its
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
    nextBillingDate: goLive.waiting({ ...account, plan: product.key, plan_status: 'active', account_type: account.account_type === 'comp' ? 'comp' : 'paid' }, product.key === 'front_desk' ? await setupFor(account.id) : null) ? null : periodEnd(sub),
    trialEndsAt: goLive.mirror(account, sub, product.key),
    billingInterval: subscriptionInterval(sub),
  });
  await afterPlanActivated(account, result);
}

// Stripe sends this three days before a trial ends, and at once when a trial is ended early (the
// phone line going live). If the client is still waiting on us, the trial is only the checkout's
// hold: it is pushed out, nothing is charged, and the owner is told (netlify/lib/billing-guard.js).
async function onTrialWillEnd(evtSub) {
  const rows = await sb.db('GET', `profiles?select=*&stripe_subscription_id=eq.${encodeURIComponent(evtSub.id)}`);
  const account = rows && rows[0];
  if (!account) return;
  const r = await billingGuard.guard(account);
  // A client who is live: this is the real end of the free month, so the approved reminder (#20)
  // goes now, with the date and the rate from their record. Never to a client who is still waiting.
  if (r && r.action === 'none' && r.why === 'live') await triggers.trialEnding(account);
}

// A refund was recorded: a cancellation confirmation that was waiting on it can go now.
async function afterRefund(charge) {
  if (!charge || !charge.customer) return;
  const rows = await sb.db('GET', `profiles?select=id&stripe_customer_id=eq.${encodeURIComponent(charge.customer)}&limit=1`).catch(() => null);
  const id = rows && rows[0] && rows[0].id;
  if (!id) return;
  const held = (await sb.db('GET', `email_sends?select=*&business_id=eq.${id}&template=in.(F5B,F5D)&status=in.(held,failed)&limit=5`).catch(() => null)) || [];
  for (const row of held) await triggers.retry(row).catch((e) => console.error('refund email retry', e.message));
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
    // The confirmation that fits the facts (F5-A, F5-B or F5-D), once. Never throws.
    await triggers.cancellation(account, sub, { source: 'the subscription ended in Stripe' });
    return;
  }
  // The checkout's trial is a hold until go-live (or, on Front Desk, until the line is live): while a
  // client is waiting there is no charge date. After go-live trial_ends_at mirrors Stripe, and once
  // the free month is over it stays as the record of the first charge and the refund deadline.
  const isWaiting = goLive.waiting({ ...account, plan_status: 'active' }, account.plan === 'front_desk' ? await setupFor(account.id) : null);
  const patch = { plan_status: 'active', next_billing_date: isWaiting ? null : periodEnd(sub) };
  let trial = goLive.mirror(account, sub);
  if (trial && Date.parse(trial) !== Date.parse(account.trial_ends_at || 0)) {
    // Events can arrive out of order: before the date moves, ask Stripe what the subscription says now.
    const fresh = await stripeRequest('GET', `subscriptions/${encodeURIComponent(sub.id)}`, null, process.env.STRIPE_SECRET_KEY).catch(() => null);
    if (fresh && fresh.id === sub.id) trial = goLive.mirror(account, fresh);
  }
  if (trial !== undefined) patch.trial_ends_at = trial;
  const interval = subscriptionInterval(sub);
  if (account.billing_interval !== undefined && account.billing_interval !== interval) patch.billing_interval = interval;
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
  // A cancellation set to take effect at the end of the paid period (their dashboard button, Stripe's
  // billing page, an account deletion): confirm it once. Taken back: the record is cleared.
  if (sub.cancel_at_period_end || sub.cancel_at) await triggers.cancellation({ ...account, ...patch }, sub, { source: 'set to end at the close of the paid period' });
  else if (account.cancelled_at) await triggers.uncancelled(account);
  // Front Desk: the site-live email states the phone billing, so it goes once the line is live and
  // Stripe has dated the next charge (it is sent once, whoever asks).
  if ((patch.plan || account.plan) === 'front_desk' && account.go_live_at) await triggers.siteLive({ ...account, ...patch }).catch(() => {});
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
    if (evt.type === 'customer.subscription.trial_will_end') await onTrialWillEnd(evt.data.object);
    if (billingEvents.TYPES.includes(evt.type)) await billingEvents.handle(evt);
    if (evt.type === 'charge.refunded') await afterRefund(evt.data.object).catch((e) => console.error('after refund', e.message));
  } catch (err) {
    // Release the event so Stripe's retry can process it again.
    await sb.db('DELETE', `stripe_events?id=eq.${encodeURIComponent(evt.id)}`, { prefer: 'return=minimal' }).catch(() => {});
    console.error('stripe-webhook failed', evt.type, err.message);
    return json(500, { error: 'Processing failed; Stripe will retry' });
  }
  return json(200, { received: true });
};
