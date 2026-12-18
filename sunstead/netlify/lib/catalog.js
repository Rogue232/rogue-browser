// Single source of truth for Sunstead products and prices.
// Stripe IDs (payment link address, plink_ ID, price_ ID) live in ONE place: ./stripe-ids.js.
// Purchases are recognised by the Payment Link used or the Price bought — never by the amount.
// Changing a price here does not change a locked client rate; locked rates live on each profile
// (locked_rate_cents) and are never rewritten by this file.
const IDS = require('./stripe-ids');

// THE OFFER (owner, Dec 16, 2026). Every plan name, price, label and bullet is written here once and
// read everywhere else: the public pages (site-src/lib.mjs), the checkout, the emails, Maya's fact
// sheet and the portal (its browser copy is generated from this file by `npm run build`,
// site-src/offer-sync.mjs). No price is typed into a page.
//   Lead Catch         $150/mo or $1,500/yr. A website plan: no phone answering. First month free.
//   Front Desk         $550/mo + $350 setup. Lead Catch plus an AI that answers missed and after-hours
//                      calls. No free month. Labelled "Pilot" until the owner says a client line has
//                      run 30 days.
//   Revenue Recovery   $1,050 a month while in pilot, plus $750 setup. Ask us: no Stripe product, no
//                      checkout, no account plan. Sold by hand from the contact form.
// The database key of Lead Catch stays `core` (profiles.plan, Stripe metadata, every stored row).
// Autopilot is no longer sold: its key stays here, unoffered, only so its dark engine, its test business
// and any payment still in flight on its retired link resolve. Nothing public names it.
const REVENUE_RECOVERY_MONTHLY = 1050;
const REVENUE_RECOVERY_SETUP = 750;
const ANNUAL_MULTIPLE = 10; // a yearly plan is billed at 10x its monthly rate
const FILES_WINDOW_DAYS = 60; // after cancelling: how long the remaining files balance can be paid
// Small updates a month on every plan. The client portal's limit (submit-request) and a client site's
// build report read this; the plan lists say it in words.
const SMALL_UPDATES_PER_MONTH = 2;

// The plans a client can be on, cheapest first (the upgrade ladder), and the plans a checkout may sell.
// The three legacy keys in PLANS below are kept only so Stripe payments made on them are still
// recognised; they get Lead Catch's rules everywhere (portal/lib/plan-core.js) and are never sold.
const PLAN_ORDER = ['core', 'front_desk'];
const OFFERED_PLANS = ['core', 'front_desk'];
// The plans the public site shows, in order. Revenue Recovery is shown and never sold through checkout.
const SHOWN_PLANS = ['core', 'front_desk', 'revenue_recovery'];
const YEARLY_PLANS = ['core'];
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
  // Each shown plan includes everything in the plan before it. Email only: no plan sends texts.
  //   bullets  the short list on Home's price cards      perks  the full list (Plans page, portal)
  //   pick     the one line that says who it is for      label  shown beside the name while it is a pilot
  core: withStripe({
    key: 'core', id: 'lead-catch', kind: 'plan', mode: 'subscription', name: 'Lead Catch', cents: 15000, offered: true, shown: true, freeMonth: true, yearly: true,
    tagline: 'A website that catches the people already trying to reach you.',
    pick: 'Pick this if you want a website built to be found that emails you quote requests as they come in.',
    scope: 'A website plan. No phone answering.',
    bullets: ['Site hosted and checked daily', 'Quote requests emailed as they come in', 'Google Business Profile set up', 'Monthly count of who reached you'],
    perks: ['Your website, with hosting included', 'A daily automatic check that the site is up and its forms work', 'SEO basics: titles and descriptions for each service and town, schema, sitemap submitted', 'Google Business Profile set up', 'Quote requests emailed to you as they come in', 'A monthly report of the leads your site caught', 'Up to 2 small updates a month'],
  }),
  front_desk: withStripe({
    key: 'front_desk', id: 'front-desk', kind: 'plan', mode: 'subscription', name: 'Front Desk', cents: 55000, offered: true, shown: true, freeMonth: false,
    setupKey: 'phone_setup', label: 'Pilot',
    tagline: 'Answers the calls you miss.',
    pick: 'Pick this if you miss calls while you’re on a job or after hours.',
    carry: 'Everything in Lead Catch',
    bullets: ['AI answers missed and after-hours calls', 'Email summary of every call'],
    perks: ['Maya, an AI that answers your missed and after-hours calls', 'An email summary of every call she answers', 'You keep your number: calls you don’t answer forward to the line'],
  }),
  // Limited pilot, sold by hand: no Stripe product, no checkout, no buy button anywhere. `ask` is the
  // contact-form option its "Ask us" link opens. Its setup fee is the whole setup, phone line included.
  revenue_recovery: {
    key: 'revenue_recovery', id: 'revenue-recovery', kind: 'plan', name: 'Revenue Recovery', cents: REVENUE_RECOVERY_MONTHLY * 100, setupCents: REVENUE_RECOVERY_SETUP * 100,
    offered: false, shown: true, priceNote: 'while in pilot', askOnly: true, ask: 'revenue-recovery', freeMonth: false, label: 'Limited pilot',
    tagline: 'Chase the quotes you already gave, bring past customers back, and turn one-time jobs into yearly plans.',
    pick: 'Pick this if you send a lot of quotes and have past customers you never get back to.',
    carry: 'Everything in Front Desk',
    bullets: ['Follow-ups on quotes you already gave', 'Reminders that bring past customers back', 'Yearly maintenance plans'],
    perks: ['Follow-up emails on the estimates you already sent', 'Seasonal and past-customer reminder emails', 'A maintenance-plan signup page, billed through your own Stripe', 'A monthly report of jobs you mark as won from those emails', 'Email only'],
  },
  // No longer sold (Dec 16, 2026). Kept, unoffered and unshown, for the dark engine and its test business.
  autopilot: withStripe({
    key: 'autopilot', kind: 'plan', mode: 'subscription', name: 'Autopilot', cents: 25000, offered: false, shown: false, dark: true, freeMonth: true,
    perks: [],
  }),
  // Legacy keys (Dec 7, 2026): kept ONLY so Stripe payments on their retired links and prices are still
  // recognised. Nothing from these older plans is promised anywhere: the portal gives an account on one
  // of these keys Lead Catch's rules (portal/lib/plan-core.js LEGACY_TO) at its own locked rate.
  upkeep: withStripe({ key: 'upkeep', kind: 'plan', mode: 'subscription', name: 'Lead Catch', cents: 7500, legacy: true, perks: [] }),
  upkeep_large: withStripe({ key: 'upkeep_large', kind: 'plan', mode: 'subscription', name: 'Lead Catch', cents: 15000, legacy: true, perks: [] }),
  managed: withStripe({ key: 'managed', kind: 'plan', mode: 'subscription', name: 'Lead Catch', cents: 39900, legacy: true, perks: [] }),
};

// The price ladder (Dec 7, 2026). It ends in 50 on purpose, and the website is the one-pager plus five
// extra pages: $950 + 5 × $200 = $1,950 (a test checks the sum). Features live in the plans, never in a
// build price: there is no bundle or package build. The keys stay as they were (the database's
// profiles.build check allows exactly these), so a client who paid the old $250/$500 keeps the same build.
const BUILDS = {
  // cents: the build fee with a plan. noPlanCents: the build-only price (design and files only, owner,
  // Dec 11, 2026), which is also what a client on a plan must have paid in total before the site files
  // unlock (see filesUnlockMonths below). reviewDays: business days until the finished site is ready.
  one_pager_launch: withStripe({ key: 'one_pager_launch', kind: 'build', mode: 'payment', name: 'One-pager', cents: 95000, noPlanCents: 195000, reviewDays: 5, offered: true }),
  website_launch: withStripe({ key: 'website_launch', kind: 'build', mode: 'payment', name: 'Website', cents: 195000, noPlanCents: 335000, reviewDays: 10, offered: true, pages: 6 }),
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
  cents: extra.filesOnly ? extra.cents : BUILDS[build].cents + (plan === 'front_desk' ? EXTRAS.phone_setup.cents : 0),
});
const BUNDLES = {
  one_pager_core: bundle('one_pager_core', 'one_pager_launch', 'core'),
  one_pager_front_desk: bundle('one_pager_front_desk', 'one_pager_launch', 'front_desk'),
  website_core: bundle('website_core', 'website_launch', 'core'),
  website_front_desk: bundle('website_front_desk', 'website_launch', 'front_desk'),
  one_pager_files: bundle('one_pager_files', 'one_pager_launch', null, { filesOnly: true, cents: BUILDS.one_pager_launch.noPlanCents, name: 'One-pager, design and files only' }),
  website_files: bundle('website_files', 'website_launch', null, { filesOnly: true, cents: BUILDS.website_launch.noPlanCents, name: 'Website, design and files only' }),
};
for (const b of Object.values(BUNDLES)) if (!b.name) b.name = `${BUILDS[b.build].name} + ${PLANS[b.plan].name}`;

const ALL = [...Object.values(BUNDLES), ...Object.values(PLANS).filter((p) => p.mode), ...Object.values(BUILDS), ...Object.values(EXTRAS), ...Object.values(ADDONS)];

// Recognises a Stripe purchase. Tries the Payment Link first, then the Price. The product found must
// also match the checkout's mode (a subscription link can never activate a one-time build, or the
// reverse). Amounts are deliberately not an input: two products can share a price ($150 Lead Catch vs the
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
  if (currentPlanKey && i === -1) return []; // a key that is not on today's ladder (the unsold Autopilot)
  return PLAN_ORDER.slice(i + 1).filter((k) => OFFERED_PLANS.includes(k)).map((k) => PLANS[k]);
}

// ---------------------------------------------------------------- site files (owner, Dec 16, 2026)
// Site files unlock when the client has paid the build-only price in total. The build fee and paid plan
// months count; free months and setup fees do not. An extra page adds its price to both sides, so it
// never changes the month count. Leaving sooner: pay the remaining balance, within FILES_WINDOW_DAYS of
// cancelling; after that the files may be deleted. The domain is always the client's and is never held.
const extraPagesCents = (n) => Math.max(0, Number(n) || 0) * EXTRAS.extra_page.cents;
// What must be paid in total before the files unlock.
function filesTargetCents(buildKey, extraPages = 0) {
  const b = BUILDS[buildKey];
  return b && b.noPlanCents ? b.noPlanCents + extraPagesCents(extraPages) : null;
}
// Paid plan months until the files unlock, for a plan and a build at today's prices.
function filesUnlockMonths(planKey, buildKey) {
  const plan = PLANS[planKey], b = BUILDS[buildKey];
  if (!plan || !b || !b.noPlanCents) return null;
  return Math.ceil((b.noPlanCents - b.cents) / plan.cents);
}
// Where one account stands. buildPaidCents: the build fee paid and not refunded (extra pages included);
// planPaidCents: plan charges paid (monthly or yearly, never a setup fee). null when the build is unknown.
function filesBalance({ build, extraPages = 0, buildPaidCents = 0, planPaidCents = 0 } = {}) {
  const target = filesTargetCents(build, extraPages);
  if (target == null) return null;
  const paid = Math.max(0, Number(buildPaidCents) || 0) + Math.max(0, Number(planPaidCents) || 0);
  const remaining = Math.max(0, target - paid);
  return { targetCents: target, paidCents: paid, remainingCents: remaining, unlocked: remaining === 0 };
}
// The small table on the Plans page and the FAQ: [plan, one-pager months, website months].
const filesTable = () => SHOWN_PLANS.map((k) => ({ plan: k, name: PLANS[k].name, onePager: filesUnlockMonths(k, 'one_pager_launch'), website: filesUnlockMonths(k, 'website_launch') }));

// "$150", "$1,050": whole dollars, the way every page and email prints a catalog price.
const dollars = (cents) => '$' + (cents / 100).toLocaleString('en-US', { maximumFractionDigits: 0 });
// The setup fee a plan carries, in cents (Front Desk: the phone setup extra; Revenue Recovery: its own).
const setupCents = (planKey) => { const p = PLANS[planKey] || {}; return p.setupCents || (p.setupKey ? EXTRAS[p.setupKey].cents : 0); };

// ---------------------------------------------------------------- the renewal line (owner, Dec 17, 2026)
// The one sentence a buyer reads right before paying: the same words on our approve step and beside
// Stripe's pay button. `key` is what the agreement record keeps, so we can say which line a buyer saw.
function renewalLine({ plan = null, interval = 'month' } = {}) {
  const p = plan ? PLANS[plan] : null;
  if (!p) return { key: 'build_only', text: 'One payment. No plan, so nothing renews and nothing more is charged.' };
  const yearly = interval === 'year' && p.yearly === true;
  const each = yearly ? `${dollars(p.cents * ANNUAL_MULTIPLE)} a year` : `${dollars(p.cents)} a month`;
  const key = `${(p.id || p.key).replace(/-/g, '_')}_${yearly ? 'year' : 'month'}`;
  const tail = 'charged automatically until you cancel. Cancel anytime online.';
  if (p.freeMonth) return { key, text: `Free for your first month after your site goes live. Then ${each}, ${tail}` };
  return { key, text: `No free month. ${each} from the day your phone line goes live, ${tail}` };
}

module.exports = {
  SMALL_UPDATES_PER_MONTH,
  BUNDLES, PLANS, BUILDS, QUOTED_BUILDS, EXTRAS, ADDONS, PLAN_ORDER, OFFERED_PLANS, SHOWN_PLANS, YEARLY_PLANS, OFFERED_BUILDS, identify, checkoutUrl, upgradeTargets,
  REVENUE_RECOVERY_MONTHLY, REVENUE_RECOVERY_SETUP, ANNUAL_MULTIPLE, FILES_WINDOW_DAYS,
  filesTargetCents, filesUnlockMonths, filesBalance, filesTable, dollars, setupCents, renewalLine,
};
