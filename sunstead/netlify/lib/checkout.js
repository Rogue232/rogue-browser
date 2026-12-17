// One Stripe checkout, made by the site, for a preview the client has approved.
// It charges the build fee (plus extra pages, plus the $350 phone setup on Front Desk) and starts the
// plan in the same checkout. The buyer's email is prefilled, Stripe's own Terms box is required, and
// the optional portfolio question is asked there too. No account is needed first: the payment makes it.
//
// The prices charged are the ones in stripe-ids.js (the same prices the Payment Links sell), read from
// Stripe and checked against the catalog before every session, so a wrong ID can't charge a wrong amount.
// The webhook recognises the session by its metadata (only this server, holding the secret key, can
// write it) and by the Stripe prices, never by the amount.
//
// The trial on the session is a hold, not the free month: go-live sets the real date (go-live.js).
const { stripeRequest } = require('./stripe');
const { PLANS, BUILDS, EXTRAS, BUNDLES } = require('./catalog');
const previews = require('./previews');
const { CONSENT_TEXT } = require('./legal');

const HOLD_DAYS = 30;
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();

// Stripe's form encoding for nested values: { a: { b: [{ c: 1 }] } } becomes 'a[b][0][c]' = '1'.
function flatten(value, prefix = '', out = {}) {
  if (value === undefined || value === null) return out;
  if (Array.isArray(value)) value.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out));
  else if (typeof value === 'object') for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}[${k}]` : k, out);
  else out[prefix] = String(value);
  return out;
}

async function cached(key, load, now) {
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  const value = await load();
  cache.set(key, { at: now, value });
  return value;
}

function mismatch(role, detail) {
  const e = new Error(`checkout: the Stripe price for ${role} doesn't match the catalog (${detail})`);
  e.code = 'price_mismatch';
  return e;
}

// The Stripe prices this preview charges. Each role lists the price IDs it may be (stripe-ids.js) and
// what the catalog says it is; the first live price that agrees is used. Front Desk's link carries two
// prices (the monthly plan and the one-time setup), so the kind of price tells them apart.
async function resolvePrices(preview, { request = stripeRequest, key = process.env.STRIPE_SECRET_KEY, now = Date.now() } = {}) {
  const q = previews.quote(preview);
  const roles = [{ role: 'build', ids: (q.filesOnly ? BUNDLES[q.bundle] : BUILDS[preview.build]).currentPriceIds, cents: q.buildCents, type: 'one_time' }];
  if (q.extraPages) roles.push({ role: 'extra', ids: EXTRAS.extra_page.currentPriceIds, cents: EXTRAS.extra_page.cents, type: 'one_time' });
  if (q.setupCents) roles.push({ role: 'setup', ids: [...EXTRAS.phone_setup.currentPriceIds, ...PLANS.front_desk.currentPriceIds], cents: q.setupCents, type: 'one_time' });
  if (q.plan) roles.push({ role: 'plan', ids: PLANS[q.plan].currentPriceIds, cents: q.chargeCents, type: 'recurring', interval: q.interval === 'year' ? 'year' : 'month' });

  const ids = [...new Set(roles.flatMap((r) => r.ids))];
  const fetched = {};
  await Promise.all(ids.map(async (id) => {
    fetched[id] = await cached(`price:${id}`, () => request('GET', `prices/${encodeURIComponent(id)}`, null, key), now);
  }));
  const out = {};
  for (const r of roles) {
    if (!r.ids.length) throw mismatch(r.role, 'no price ID in stripe-ids.js');
    const found = r.ids.map((id) => fetched[id]).find((p) => p && p.active !== false && p.currency === 'usd' && p.type === r.type && p.unit_amount === r.cents
      && (r.type !== 'recurring' || (p.recurring && p.recurring.interval === r.interval && (p.recurring.interval_count || 1) === 1)));
    if (!found) throw mismatch(r.role, `expected ${r.type} ${r.cents} cents${r.interval ? ' a ' + r.interval : ''}`);
    out[r.role] = { id: found.id, product: typeof found.product === 'string' ? found.product : found.product && found.product.id };
  }
  return out;
}

// The settings the owner chose on the hand-made Payment Link for the same build (tax, billing address,
// phone), so the server-made checkout behaves the same way without a second place to configure it.
async function linkSettings(preview, { request = stripeRequest, key = process.env.STRIPE_SECRET_KEY, now = Date.now() } = {}) {
  const q = previews.quote(preview);
  const linkId = (q.filesOnly ? BUNDLES[q.bundle] : BUILDS[preview.build]).linkId;
  if (!linkId) return { tax: false, address: null, phone: false };
  const pl = await cached(`link:${linkId}`, () => request('GET', `payment_links/${encodeURIComponent(linkId)}`, null, key), now);
  return {
    tax: !!(pl.automatic_tax && pl.automatic_tax.enabled),
    address: pl.billing_address_collection === 'required' ? 'required' : null,
    phone: !!(pl.phone_number_collection && pl.phone_number_collection.enabled),
  };
}

// A hand-made Payment Link (a plan change or an add-on started from the dashboard) keeps the same promise
// as resolvePrices(): the link must be on and must sell exactly what the catalog says, or it is not handed out.
async function checkLink(item, { request = stripeRequest, key = process.env.STRIPE_SECRET_KEY, now = Date.now() } = {}) {
  if (!key) { const e = new Error('checkout: STRIPE_SECRET_KEY is not set'); e.code = 'not_configured'; throw e; }
  const role = (item && item.key) || 'link';
  if (!item || !item.linkId) throw mismatch(role, 'no payment link ID in stripe-ids.js');
  const id = encodeURIComponent(item.linkId);
  const [pl, li] = await Promise.all([
    cached(`link:${item.linkId}`, () => request('GET', `payment_links/${id}`, null, key), now),
    cached(`link-items:${item.linkId}`, () => request('GET', `payment_links/${id}/line_items?limit=20`, null, key), now),
  ]);
  if (pl.active === false) throw mismatch(role, 'the payment link is turned off');
  const want = [{ type: item.mode === 'subscription' ? 'recurring' : 'one_time', cents: item.cents }];
  if (item.setupKey && EXTRAS[item.setupKey]) want.push({ type: 'one_time', cents: EXTRAS[item.setupKey].cents });
  const have = ((li && li.data) || []).map((x) => x.price || {}).filter((p) => p.active !== false && p.currency === 'usd'
    && (p.type !== 'recurring' || (p.recurring && p.recurring.interval === 'month' && (p.recurring.interval_count || 1) === 1)));
  const sold = ((li && li.data) || []).length;
  const fits = sold === want.length && want.every((w) => have.some((p) => p.type === w.type && p.unit_amount === w.cents));
  if (!fits) throw mismatch(role, `expected ${want.map((w) => `${w.type} ${w.cents} cents`).join(' and ')}`);
  return true;
}

// Pure: the Checkout Session for this preview. prices: resolvePrices(); settings: linkSettings().
function sessionParams(preview, prices, settings, site) {
  const q = previews.quote(preview);
  const meta = {
    sunstead_preview: preview.id, bundle: q.bundle, build: preview.build, plan: q.plan || 'none',
    billing: q.interval, launch: q.launch, extra_pages: String(q.extraPages),
    renewal_line: previews.words(preview).renewKey, // which renewal sentence this buyer was shown
  };
  const items = [{ price: prices.build.id, quantity: 1 }];
  if (q.extraPages) items.push({ price: prices.extra.id, quantity: q.extraPages });
  if (q.setupCents) items.push({ price: prices.setup.id, quantity: 1 });
  // Monthly or yearly, the plan is a stored Stripe price that resolvePrices() has checked against the catalog.
  if (q.plan) items.push({ price: prices.plan.id, quantity: 1 });
  const params = {
    mode: q.plan ? 'subscription' : 'payment',
    line_items: items,
    customer_email: preview.email,
    success_url: `${site}${previews.successPath(preview)}`,
    // Leaving checkout lands on the page that always carries the two buttons, wherever the preview is hosted.
    cancel_url: `${site}/preview/?p=${preview.token}`,
    metadata: meta,
    consent_collection: { terms_of_service: 'required' },
    custom_fields: [{
      key: 'portfolio', type: 'dropdown', optional: true,
      label: { type: 'custom', custom: CONSENT_TEXT.portfolio },
      dropdown: { options: [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }] },
    }],
    custom_text: { submit: { message: previews.checkoutNote(preview) } },
  };
  if (q.plan) params.subscription_data = { trial_period_days: HOLD_DAYS, metadata: meta };
  else { params.customer_creation = 'always'; params.payment_intent_data = { metadata: meta }; }
  if (settings && settings.tax) params.automatic_tax = { enabled: true };
  if (settings && settings.address) params.billing_address_collection = settings.address;
  if (settings && settings.phone) params.phone_number_collection = { enabled: true };
  return params;
}

// Creates the session. Returns { id, url }. Throws on any Stripe error (the caller tells the buyer
// nothing was charged and tells the owner what failed).
async function createSession(preview, { site, request = stripeRequest, key = process.env.STRIPE_SECRET_KEY, now = Date.now() } = {}) {
  if (!key) { const e = new Error('checkout: STRIPE_SECRET_KEY is not set'); e.code = 'not_configured'; throw e; }
  const [prices, settings] = await Promise.all([resolvePrices(preview, { request, key, now }), linkSettings(preview, { request, key, now })]);
  const session = await request('POST', 'checkout/sessions', flatten(sessionParams(preview, prices, settings, site)), key);
  if (!session || !session.url) throw new Error('checkout: Stripe returned no checkout address');
  return { id: session.id, url: session.url };
}

module.exports = { HOLD_DAYS, flatten, resolvePrices, linkSettings, checkLink, sessionParams, createSession, _cache: cache };
