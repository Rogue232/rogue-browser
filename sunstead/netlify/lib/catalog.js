// Single source of truth for Sunstead products and prices.
// Stripe IDs (payment link address, plink_ ID, price_ ID) live in ONE place: ./stripe-ids.js.
// Purchases are recognised by the Payment Link used or the Price bought — never by the amount.
// Changing a price here does not change a locked client rate; locked rates live on each profile
// (locked_rate_cents) and are never rewritten by this file.
const IDS = require('./stripe-ids');

// Every plan, cheapest first. Used for the upgrade ladder. Legacy plans stay so existing
// (grandfathered) clients keep working; only OFFERED_PLANS are sold.
const PLAN_ORDER = ['upkeep', 'core', 'upkeep_large', 'managed'];
const OFFERED_PLANS = ['core'];
const OFFERED_BUILDS = ['one_pager_launch', 'website_launch'];

// Live getters read stripe-ids.js at call time, so filling in the config needs no other change.
function withStripe(product) {
  Object.defineProperties(product, {
    link: { enumerable: true, get() { return (IDS[product.key] && IDS[product.key].url) || ''; } },
    linkId: { enumerable: true, get() { return (IDS[product.key] && IDS[product.key].linkId) || ''; } },
    priceIds: {
      enumerable: true,
      get() {
        const p = IDS[product.key] && IDS[product.key].priceId;
        return (Array.isArray(p) ? p : [p]).filter(Boolean);
      },
    },
  });
  return product;
}

const PLANS = {
  core: withStripe({
    key: 'core', kind: 'plan', mode: 'subscription', name: 'Core', cents: 13000, offered: true,
    perks: ['Your site kept working: if it breaks, we fix it', 'An instant alert when a quote request comes in', 'Your lead count every month', 'Up to 2 small updates a month', 'Google reviews and tap-to-call on your site', 'Your domain and files are yours', 'Cancel anytime'],
  }),
  // Legacy (grandfathered only).
  upkeep: withStripe({
    key: 'upkeep', kind: 'plan', mode: 'subscription', name: 'Upkeep', cents: 7500, legacy: true,
    perks: ['Unlimited changes — one request at a time', 'Live in about 5 business days', 'Monthly site report', 'Housekeeping included', 'Hosting included', 'Your own dashboard for requests'],
  }),
  upkeep_large: withStripe({
    key: 'upkeep_large', kind: 'plan', mode: 'subscription', name: 'Priority', cents: 15000, legacy: true,
    perks: ['Unlimited changes — one request at a time', 'Live in 2–3 business days', 'Same-day urgent fixes', 'Monthly site report', 'Housekeeping included', 'Hosting included'],
  }),
  managed: withStripe({
    key: 'managed', kind: 'plan', mode: 'subscription', name: 'Managed', cents: 39900, legacy: true,
    perks: ['Unlimited changes — one request at a time', 'About 48-hour turnaround', 'Quarterly section refresh — planned by us', 'Monthly report: visits, submissions & fixes', 'Google Business Profile kept in sync', 'Housekeeping included', 'Hosting included'],
  }),
};

const BUILDS = {
  one_pager_launch: withStripe({ key: 'one_pager_launch', kind: 'build', mode: 'payment', name: 'One-pager', cents: 25000, offered: true }),
  website_launch: withStripe({ key: 'website_launch', kind: 'build', mode: 'payment', name: 'Website', cents: 50000, offered: true }),
  // Legacy (grandfathered only; the outright-build links are retired).
  preview_build: withStripe({ key: 'preview_build', kind: 'build', mode: 'payment', name: 'Preview Build', cents: 15000, legacy: true }),
  one_pager: withStripe({ key: 'one_pager', kind: 'build', mode: 'payment', name: 'One-Pager', cents: 19900, legacy: true }),
  standard: withStripe({ key: 'standard', kind: 'build', mode: 'payment', name: 'Standard Site', cents: 44900, legacy: true }),
  portal_build: withStripe({ key: 'portal_build', kind: 'build', mode: 'payment', name: 'Client Portal', cents: 129900, legacy: true }),
};

// One-time extras bought on top of a build. They never replace the client's build.
const EXTRAS = {
  extra_page: withStripe({ key: 'extra_page', kind: 'extra', mode: 'payment', name: 'Extra page', cents: 10000, offered: true }),
};

// Monthly add-ons that sit next to a plan. Portal Management: Sunstead builds, hosts and runs a
// client portal for the client's own customers. Needs an active plan (start-checkout checks). Dormant:
// not on the public site until the portal passes its restore and two-account tests.
const ADDONS = {
  portal_management: withStripe({ key: 'portal_management', kind: 'addon', mode: 'subscription', name: 'Portal Management', cents: 19900 }),
};

const ALL = [...Object.values(PLANS), ...Object.values(BUILDS), ...Object.values(EXTRAS), ...Object.values(ADDONS)];

// Recognises a Stripe purchase. Tries the Payment Link first, then the Price. The product found must
// also match the checkout's mode (a subscription link can never activate a one-time build, or the
// reverse). Amounts are deliberately not an input: two products can share a price ($150 Priority vs
// the $150 Dec 1 launch fee), but they never share a link or a price ID.
function identify({ mode, paymentLinkId, priceId } = {}) {
  const fits = (p) => !mode || p.mode === mode;
  let found = paymentLinkId ? ALL.find((p) => p.linkId && p.linkId === paymentLinkId && fits(p)) : null;
  if (!found && priceId) found = ALL.find((p) => p.priceIds.includes(priceId) && fits(p));
  return found ? { kind: found.kind, key: found.key } : null;
}

// Builds a payment-link URL that carries the account id and email, so the webhook can match the payment.
function checkoutUrl(link, { accountId, email }) {
  const u = new URL(link);
  if (accountId) u.searchParams.set('client_reference_id', accountId);
  if (email) u.searchParams.set('prefilled_email', email);
  return u.toString();
}

// Offered plans ranked above the current one. Legacy plans are never sold as upgrades, and a client on a
// legacy plan keeps it (grandfathered); a plan change for them goes through hello@ by email.
function upgradeTargets(currentPlanKey) {
  if (PLANS[currentPlanKey] && PLANS[currentPlanKey].legacy) return [];
  const i = PLAN_ORDER.indexOf(currentPlanKey);
  return PLAN_ORDER.slice(i + 1).filter((k) => OFFERED_PLANS.includes(k)).map((k) => PLANS[k]);
}

module.exports = { PLANS, BUILDS, EXTRAS, ADDONS, PLAN_ORDER, OFFERED_PLANS, OFFERED_BUILDS, identify, checkoutUrl, upgradeTargets };
