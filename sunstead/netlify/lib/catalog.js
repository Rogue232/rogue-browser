// Single source of truth for Sunstead products and prices.
// Stripe IDs (payment link address, plink_ ID, price_ ID) live in ONE place: ./stripe-ids.js.
// Purchases are recognised by the Payment Link used or the Price bought — never by the amount.
// Changing a price here does not change a locked client rate; locked rates live on each profile
// (locked_rate_cents) and are never rewritten by this file.
const IDS = require('./stripe-ids');

// The plans sold today, cheapest first (the upgrade ladder). The three legacy keys in PLANS below are
// kept only so Stripe payments made on them are still recognised; they get Core's rules everywhere
// (portal/lib/plan-core.js) and are never sold or offered as an upgrade.
const PLAN_ORDER = ['core', 'autopilot', 'front_desk'];
const OFFERED_PLANS = ['core', 'autopilot', 'front_desk'];
const OFFERED_BUILDS = ['one_pager_launch', 'website_launch'];

// Live getters read stripe-ids.js at call time, so filling in the config needs no other change.
// Each product has its current Payment Link and Price (url, linkId, priceId) and, after a price change,
// a `retired` list of the links and prices it used to sell on. Only the current link is ever handed out;
// retired IDs are kept so payments made on them (grandfathered clients, a link already sent) still match.
const entry = (key) => IDS[key] || {};
const list = (v) => (Array.isArray(v) ? v : [v]).filter(Boolean);
const retired = (key, field) => (entry(key).retired || []).flatMap((r) => list(r[field]));
function withStripe(product) {
  Object.defineProperties(product, {
    link: { enumerable: true, get() { return entry(product.key).url || ''; } },
    linkId: { enumerable: true, get() { return list(entry(product.key).linkId)[0] || ''; } },
    linkIds: { enumerable: true, get() { return [...list(entry(product.key).linkId), ...retired(product.key, 'linkId')]; } },
    priceIds: { enumerable: true, get() { return [...list(entry(product.key).priceId), ...retired(product.key, 'priceId')]; } },
    // What is sold now, without the retired prices: the server-made checkout charges only these.
    currentPriceIds: { enumerable: true, get() { return list(entry(product.key).priceId); } },
  });
  return product;
}

const PLANS = {
  // The three plans sold today. Each includes everything in the plan before it. Email only: no plan
  // sends texts. Core and Autopilot start with a free month; Front Desk has none and bills from the day
  // its phone line goes live (setupKey: the one-time phone setup charged with the build fee).
  core: withStripe({
    key: 'core', kind: 'plan', mode: 'subscription', name: 'Core', cents: 15000, offered: true, freeMonth: true,
    tagline: 'Built to be found.',
    perks: ['A daily automatic check of your site', 'Technical SEO built in: titles and descriptions for each service and town, LocalBusiness schema, sitemap submitted', 'Google Business Profile set up correctly', 'Quote requests forwarded to your email as they come in', 'Your lead count every month, real requests only', 'Up to 2 small updates a month', 'Hosting included'],
  }),
  autopilot: withStripe({
    key: 'autopilot', kind: 'plan', mode: 'subscription', name: 'Autopilot', cents: 25000, offered: true, freeMonth: true,
    tagline: 'Follow-up that runs itself.',
    perks: ['Everything in Core', 'An instant reply email to every new lead, in your name, within a minute', 'Two automatic quote follow-ups, on day 2 and day 7, that stop when you mark the job won or lost', 'An automatic review request when you mark a job done', 'Won and lost counts in your monthly report'],
  }),
  front_desk: withStripe({
    key: 'front_desk', kind: 'plan', mode: 'subscription', name: 'Front Desk', cents: 55000, offered: true, freeMonth: false,
    setupKey: 'phone_setup',
    tagline: 'Never miss a lead.',
    perks: ['Everything in Autopilot', 'An AI phone line that answers your missed calls: after hours, when you are busy, when nobody picks up', 'An email summary of every call it answers', 'You keep your number: unanswered calls forward to the line'],
  }),
  // Legacy keys (Dec 7, 2026): kept ONLY so Stripe payments on their retired links and prices are still
  // recognised. Nothing from these older plans is promised anywhere: the portal gives an account on one
  // of these keys Core's rules (portal/lib/plan-core.js LEGACY_TO) at its own locked rate.
  upkeep: withStripe({ key: 'upkeep', kind: 'plan', mode: 'subscription', name: 'Core', cents: 7500, legacy: true, perks: [] }),
  upkeep_large: withStripe({ key: 'upkeep_large', kind: 'plan', mode: 'subscription', name: 'Core', cents: 15000, legacy: true, perks: [] }),
  managed: withStripe({ key: 'managed', kind: 'plan', mode: 'subscription', name: 'Core', cents: 39900, legacy: true, perks: [] }),
};

// The price ladder (Dec 7, 2026). It ends in 50 on purpose, and the website is the one-pager plus five
// extra pages: $950 + 5 × $200 = $1,950 (a test checks the sum). Features live in the plans, never in a
// build price: there is no bundle or package build. The keys stay as they were (the database's
// profiles.build check allows exactly these), so a client who paid the old $250/$500 keeps the same build.
const BUILDS = {
  one_pager_launch: withStripe({ key: 'one_pager_launch', kind: 'build', mode: 'payment', name: 'One-pager', cents: 95000, offered: true }),
  website_launch: withStripe({ key: 'website_launch', kind: 'build', mode: 'payment', name: 'Website', cents: 195000, offered: true, pages: 6 }),
  // Legacy (grandfathered only; the outright-build links are retired).
  preview_build: withStripe({ key: 'preview_build', kind: 'build', mode: 'payment', name: 'Preview Build', cents: 15000, legacy: true }),
  one_pager: withStripe({ key: 'one_pager', kind: 'build', mode: 'payment', name: 'One-Pager', cents: 19900, legacy: true }),
  standard: withStripe({ key: 'standard', kind: 'build', mode: 'payment', name: 'Standard Site', cents: 44900, legacy: true }),
  portal_build: withStripe({ key: 'portal_build', kind: 'build', mode: 'payment', name: 'Client Portal', cents: 129900, legacy: true }),
};

// The Ambitious Build: a custom scope (10+ pages, custom animation, more than one location,
// integrations). It has no fixed price and no Stripe product: Nick quotes it free from the quote form
// (need = build-ambitious) and bills the agreed quote by Stripe invoice. It still runs on a plan.
const QUOTED_BUILDS = {
  ambitious: { key: 'ambitious', kind: 'build', name: 'Ambitious Build', need: 'build-ambitious', quoted: true, offered: true,
    scope: ['10 or more pages', 'Custom animation', 'More than one location', 'Integrations with the tools you already use'] },
};

// One-time extras bought on top of a build. They never replace the client's build.
const EXTRAS = {
  extra_page: withStripe({ key: 'extra_page', kind: 'extra', mode: 'payment', name: 'Extra page', cents: 20000, offered: true }),
  // Front Desk's one-time phone setup: the number, the agent built on the business's details, call
  // forwarding set up with the carrier, and live test calls before it takes real calls. Charged
  // with the build fee when the client approves their preview.
  phone_setup: withStripe({ key: 'phone_setup', kind: 'extra', mode: 'payment', name: 'Front Desk phone setup', cents: 35000, offered: true }),
};

// Monthly add-ons that sit next to a plan. Portal Management: Sunstead builds, hosts and runs a
// client portal for the client's own customers. Needs an active plan (start-checkout checks). Dormant:
// not on the public site until the portal passes its restore and two-account tests.
const ADDONS = {
  portal_management: withStripe({ key: 'portal_management', kind: 'addon', mode: 'subscription', name: 'Portal Management', cents: 19900 }),
};

// What a checkout sells (Dec 13, 2026). The preview is free and comes first; payment happens when the
// client approves it. One checkout made by the site (netlify/lib/checkout.js, from a `previews` row)
// charges the build fee and starts the plan; the Payment Links in stripe-ids.js sell the same things
// and are kept for sending by hand. Either way the checkout's own trial is only a hold: the free month
// starts at go-live. The owner's "Mark live" action (netlify/lib/go-live.js) sets trial_ends_at and
// the Stripe subscription's trial_end to the same moment, and that one date is the first monthly
// charge and the refund deadline. Front Desk has no free month: its $550 is held on a trial until the
// owner marks the phone line live (admin-client front_desk), which ends the trial so billing starts
// that day. The $350 phone setup and the build fee are one-time items charged at checkout. Build-only
// (design and files only) has no plan: no hosting, no updates, no lead alerts, no phone answering.
// cents: what checkout charges today (the build fee, plus the phone setup on Front Desk; the build-only
// price for a files-only link). The plan's own rate is on PLANS.
const bundle = (key, build, plan, extra = {}) => withStripe({
  key, kind: 'bundle', mode: plan ? 'subscription' : 'payment', build, plan, setup: plan === 'front_desk' ? 'phone_setup' : null,
  ...extra,
  cents: extra.filesOnly ? extra.cents : BUILDS[build].cents + (plan === 'front_desk' ? 35000 : 0),
});
const BUNDLES = {
  one_pager_core: bundle('one_pager_core', 'one_pager_launch', 'core'),
  one_pager_autopilot: bundle('one_pager_autopilot', 'one_pager_launch', 'autopilot'),
  one_pager_front_desk: bundle('one_pager_front_desk', 'one_pager_launch', 'front_desk'),
  website_core: bundle('website_core', 'website_launch', 'core'),
  website_autopilot: bundle('website_autopilot', 'website_launch', 'autopilot'),
  website_front_desk: bundle('website_front_desk', 'website_launch', 'front_desk'),
  one_pager_files: bundle('one_pager_files', 'one_pager_launch', null, { filesOnly: true, cents: 195000, name: 'One-pager, design and files only' }),
  website_files: bundle('website_files', 'website_launch', null, { filesOnly: true, cents: 335000, name: 'Website, design and files only' }),
};
for (const b of Object.values(BUNDLES)) if (!b.name) b.name = `${BUILDS[b.build].name} + ${PLANS[b.plan].name}`;

const ALL = [...Object.values(BUNDLES), ...Object.values(PLANS), ...Object.values(BUILDS), ...Object.values(EXTRAS), ...Object.values(ADDONS)];

// Recognises a Stripe purchase. Tries the Payment Link first, then the Price. The product found must
// also match the checkout's mode (a subscription link can never activate a one-time build, or the
// reverse). Amounts are deliberately not an input: two products can share a price ($150 Core vs the
// legacy $150 Priority), but they never share a link or a price ID.
function identify({ mode, paymentLinkId, priceId } = {}) {
  const fits = (p) => !mode || p.mode === mode;
  let found = paymentLinkId ? ALL.find((p) => p.linkIds.includes(paymentLinkId) && fits(p)) : null;
  if (!found && priceId) found = ALL.find((p) => p.priceIds.includes(priceId) && fits(p));
  if (!found) return null;
  return found.kind === 'bundle'
    ? { kind: 'bundle', key: found.key, build: found.build, plan: found.plan, setup: found.setup, filesOnly: !!found.filesOnly }
    : { kind: found.kind, key: found.key };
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

module.exports = { BUNDLES, PLANS, BUILDS, QUOTED_BUILDS, EXTRAS, ADDONS, PLAN_ORDER, OFFERED_PLANS, OFFERED_BUILDS, identify, checkoutUrl, upgradeTargets };
