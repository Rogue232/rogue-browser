// The free sales preview: one row in `previews` per preview sent to a prospect.
// The preview is free and comes first. Nothing is charged until the client approves it; approving
// opens one Stripe checkout for the build fee and the plan (netlify/lib/checkout.js).
// Prices are never stored on the row: they are read from the catalog when the quote is shown and
// again when checkout is made, so a preview can never charge a price the catalog doesn't know.
const crypto = require('node:crypto');
const { PLANS, BUILDS, EXTRAS, BUNDLES, OFFERED_PLANS, YEARLY_PLANS, ANNUAL_MULTIPLE, setupCents: planSetupCents, renewalLine } = require('./catalog');

const TOKEN = /^[a-f0-9]{32}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOST = /^(?!-)[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/i;
const BUILD_KEYS = ['one_pager_launch', 'website_launch'];
// The plans a preview can sell and the ones billed yearly are the catalog's lists: a plan that is no
// longer offered can't be put on a preview, and a preview that still names one can't be approved.
const PLAN_KEYS = OFFERED_PLANS;
const namesOf = (keys) => keys.map((k) => PLANS[k].name).join(' and ');
const OPEN = ['open', 'changes_requested', 'approved'];
const STEM = { one_pager_launch: 'one_pager', website_launch: 'website' };
const BUILD_WORD = { one_pager_launch: 'one-pager', website_launch: 'website' };
// F1's promise: the finished site is ready for review within this many business days.
const REVIEW_DAYS = { one_pager_launch: 5, website_launch: 10 };

const newToken = () => crypto.randomBytes(16).toString('hex');
const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const money = (cents) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });

// The catalog bundle this preview sells (one_pager_core, website_files, ...).
function bundleKey(p) {
  return `${STEM[p.build]}_${p.plan || 'files'}`;
}

// What approving this preview costs, in cents, straight from the catalog.
function quote(p) {
  const build = BUILDS[p.build];
  if (!build) throw new Error('preview: unknown build');
  const plan = p.plan ? PLANS[p.plan] : null;
  if (p.plan && !plan) throw new Error('preview: unknown plan');
  if (p.plan && !PLAN_KEYS.includes(p.plan)) throw new Error('preview: plan not offered');
  const bundle = BUNDLES[bundleKey(p)];
  const extraPages = plan ? Math.max(0, Number(p.extra_pages) || 0) : 0;
  const extraCents = extraPages * EXTRAS.extra_page.cents;
  const setupCents = plan ? planSetupCents(p.plan) : 0;
  const buildCents = plan ? build.cents : bundle.cents;
  const yearly = !!plan && p.billing === 'year' && YEARLY_PLANS.includes(p.plan);
  const rateCents = plan ? plan.cents : 0;
  return {
    bundle: bundle.key, filesOnly: !plan,
    build: p.build, buildWord: BUILD_WORD[p.build], buildCents,
    extraPages, extraCents, setupCents,
    todayCents: buildCents + extraCents + setupCents,
    plan: plan ? plan.key : null, planName: plan ? plan.name : null,
    rateCents,                                  // the monthly rate that is locked at signup
    interval: yearly ? 'year' : 'month',
    chargeCents: yearly ? rateCents * ANNUAL_MULTIPLE : rateCents, // what each plan charge is
    freeMonth: !!plan && plan.freeMonth === true,
    launch: plan && p.launch === 'ready' ? 'ready' : 'mockup',
    reviewDays: REVIEW_DAYS[p.build],
  };
}

// The quote in sentences, for the preview bar, the approve page and the owner view.
function words(p) {
  const q = quote(p);
  const parts = [`${money(q.buildCents)} for your ${q.buildWord}`];
  if (q.extraPages) parts.push(`${money(q.extraCents)} for ${q.extraPages} extra ${q.extraPages === 1 ? 'page' : 'pages'}`);
  if (q.setupCents) parts.push(`${money(q.setupCents)} to set up your phone line`);
  const list = parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join(' and ');
  let today, then;
  if (q.filesOnly) {
    today = `${money(q.todayCents)} one-time for your ${q.buildWord}: design and files only.`;
    then = 'No plan, so hosting, updates, lead alerts and phone answering are not included.';
  } else {
    today = parts.length > 1 ? `${money(q.todayCents)} when you approve: ${list}.` : `${money(q.todayCents)} when you approve, for your ${q.buildWord}.`;
    if (q.plan === 'front_desk') then = `Then ${q.planName} at ${money(q.rateCents)} a month, starting the day your phone line goes live. Front Desk has no free month.`;
    else if (q.interval === 'year') then = `Then ${q.planName} at ${money(q.chargeCents)} a year (${ANNUAL_MULTIPLE}× the ${money(q.rateCents)} monthly rate). First charged about day 31 after your site goes live, then yearly.`;
    else then = `Then ${q.planName} at ${money(q.rateCents)} a month. First month free. Your first monthly charge lands about day 31 after your site goes live.`;
  }
  const after = q.launch === 'ready'
    ? 'Once you approve and pay, your site goes live within 1 hour.'
    : `Once you approve and pay, and we have everything we need from you, your finished ${q.buildWord} is ready for your review within ${q.reviewDays} business days.`;
  // The renewal line: shown full size on the approve step, repeated beside Stripe's pay button, and its key kept on the agreement.
  const renew = renewalLine({ plan: q.plan, interval: q.interval, todayCents: q.todayCents });
  return { today, then, after, renew: renew.text, renewKey: renew.key, free: 'Your preview is free. Nothing is charged until you approve it.' };
}

// The text Stripe shows beside the pay button. Stripe prints the checkout trial's own end date; this
// says which date really applies, so the checkout page and the Terms agree.
function checkoutNote(p) {
  const q = quote(p);
  const line = renewalLine({ plan: q.plan, interval: q.interval, todayCents: q.todayCents }).text;
  if (q.filesOnly) return `${line} This is the design-and-files-only build: hosting, updates, lead alerts and phone answering are not included.`;
  if (!q.freeMonth) return `${line} The date shown on this page is not a charge date: the trial here only holds the plan until your line is live.`;
  return `${line} Your free month starts the day your site goes live, not today, so the first ${q.interval === 'year' ? 'yearly ' : ''}charge lands about day 31 after that, never earlier than the date shown here. We email you the exact date first.`;
}

// Where Stripe sends the buyer after paying.
function successPath(p) {
  const q = quote(p);
  const which = STEM[p.build].replace('_', '-');
  if (q.filesOnly) return `/welcome/files/${which}/`;
  const fd = q.plan === 'front_desk' ? 'front-desk/' : '';
  return q.launch === 'ready' ? `/welcome/${fd}` : `/welcome/build/${which}/${fd}`;
}

// Checks what the owner typed. Returns { row } ready to insert or patch, or { error, fields }.
function validate(input = {}, { partial = false } = {}) {
  const fields = {};
  const row = {};
  const has = (k) => input[k] !== undefined;
  const need = (k) => !partial || has(k);

  if (need('business_name')) { row.business_name = clip(input.business_name, 120); if (!row.business_name) fields.business_name = 'Add the business name'; }
  if (need('first_name')) row.first_name = clip(input.first_name, 60);
  if (need('email')) { row.email = clip(input.email, 200).toLowerCase(); if (!EMAIL.test(row.email)) fields.email = 'Enter the client\'s email address'; }
  if (need('preview_url')) {
    row.preview_url = clip(input.preview_url, 300);
    let ok = false;
    try { const u = new URL(row.preview_url); ok = u.protocol === 'https:' && !!u.hostname && !u.username && !u.password; } catch { ok = false; }
    if (!ok) fields.preview_url = 'The preview address should start with https://';
  }
  if (need('build')) { row.build = String(input.build || ''); if (!BUILD_KEYS.includes(row.build)) fields.build = 'Pick the build'; }
  if (need('plan')) { row.plan = input.plan ? String(input.plan) : null; if (row.plan && !PLAN_KEYS.includes(row.plan)) fields.plan = 'Pick a plan, or build-only'; }
  if (need('billing')) { row.billing = input.billing === 'year' ? 'year' : 'month'; }
  if (need('extra_pages')) {
    const n = Number(input.extra_pages || 0);
    if (!Number.isInteger(n) || n < 0 || n > 20) fields.extra_pages = 'A whole number from 0 to 20'; else row.extra_pages = n;
  }
  if (need('launch')) { row.launch = input.launch === 'ready' ? 'ready' : 'mockup'; }
  if (need('domain')) {
    row.domain = clip(input.domain, 120).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '') || null;
    if (row.domain && !HOST.test(row.domain)) fields.domain = 'A domain looks like yourbusiness.com';
  }
  if (need('domain_mode')) { row.domain_mode = ['register', 'own'].includes(input.domain_mode) ? input.domain_mode : null; }

  // Rules that span fields (checked on the values this call sets).
  if (row.billing === 'year' && has('plan') && !YEARLY_PLANS.includes(row.plan)) fields.billing = `Yearly billing is for ${namesOf(YEARLY_PLANS)} only`;
  if (has('plan') && !row.plan) {
    // Design and files only: no plan, so no extra-page price and nothing goes live with us.
    if (row.extra_pages) fields.extra_pages = 'Extra pages are priced with a plan; quote a build-only extra by email';
    row.launch = 'mockup'; row.billing = 'month';
  }
  if (Object.keys(fields).length) return { error: Object.values(fields)[0], fields };
  return { row };
}

// What a visitor holding the link may know. Never the client's email address.
function publicView(p) {
  const w = words(p);
  const q = quote(p);
  return {
    business: p.business_name,
    status: p.status,
    open: OPEN.includes(p.status),
    filesOnly: q.filesOnly,
    launch: q.launch,
    words: w,
    previewUrl: p.preview_url,
  };
}

// What the owner sees for a preview: the row, what approving costs, and what to send or paste.
function ownerView(row, site = (process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, '')) {
  const out = { ...row };
  try { out.quote = quote(row); out.words = words(row); } catch { out.quote = null; out.words = null; }
  out.link = `${site}/preview/?p=${row.token}`;
  out.snippet = `<script src="${site}/preview-bar.js" data-preview="${row.token}" async></script>`;
  return out;
}

module.exports = { ownerView, TOKEN, OPEN, BUILD_KEYS, PLAN_KEYS, YEARLY_PLANS, REVIEW_DAYS, newToken, bundleKey, quote, words, checkoutNote, successPath, validate, publicView, money };
