// The free preview, the one checkout it opens, and the go-live date (Dec 13, 2026).
//
//   - A preview costs nothing. Approving opens one Stripe checkout made by the site: the build fee,
//     the plan, the Terms box, the buyer's address filled in. Request changes emails the studio inbox
//     with reply-to the client.
//   - trial_ends_at is written once, at go-live, and Stripe's trial_end is set to the same moment.
//     Before go-live the checkout's trial is only a hold, pushed out so no charge lands early.
//   - Every public action is rate limited, and the limits are proven to trigger here.
//
// No network: Stripe, Supabase, Supabase Auth and email are stand-ins. Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { makeFakeDb } = require('./helpers/fake-db');

const ROOT = path.join(__dirname, '..');
const lib = (f) => require(path.join(ROOT, 'netlify', 'lib', f));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_only';
process.env.STRIPE_SECRET_KEY = 'sk_test_only';
process.env.SITE_URL = 'https://sunsteadstudio.com';

// Test IDs in place of the live ones: nothing here can reach a real Stripe object.
const IDS = lib('stripe-ids.js');
for (const k of Object.keys(IDS)) Object.assign(IDS[k], { linkId: 'plink_test_' + k, priceId: 'price_test_' + k });
IDS.core.priceId = ['price_test_core', 'price_test_core_year']; // monthly and yearly
IDS.front_desk.priceId = ['price_test_front_desk', 'price_test_fd_setup']; // the Front Desk link carries the plan and the $350 setup
IDS.phone_setup.priceId = '';

// Stand-ins, set before anything that keeps its own reference to them is loaded.
const stripe = lib('stripe.js');
let stripeImpl = async () => { throw new Error('stripe not expected'); };
let stripeCalls = [];
stripe.stripeRequest = async (method, p, params, key) => { stripeCalls.push([method, p, params]); return stripeImpl(method, p, params, key); };
const email = lib('email.js');
let sent = [];
email.sendEmail = async (m) => { sent.push(m); return { id: 're_' + sent.length }; };
const fake = makeFakeDb({ unique: { stripe_events: [['id']], previews: [['token']], email_sends: [['template', 'event_key']] } });
const sb = lib('supabase.js');
sb.db = fake.db;
sb.getProfile = async (id) => fake.rows('profiles').find((p) => p.id === id) || null;
sb.updateProfile = async (id, patch) => { const p = fake.rows('profiles').find((x) => x.id === id); Object.assign(p, patch); return p; };
let users = {};
sb.userFromToken = async (t) => users[t] || null;
const gotrue = lib('gotrue.js');
let generated = [];
gotrue.adminGenerateLink = async (body) => {
  generated.push(body);
  const existing = fake.rows('profiles').find((p) => p.email === body.email);
  if (body.type === 'invite') {
    if (existing) return { error: 'A user with this email address has already been registered', status: 422 };
    const id = crypto.randomUUID();
    // The profile as it is after migration-finish-dec13.sql: the go-live column exists and is empty.
    fake.rows('profiles').push({ id, email: body.email, business_name: body.data.business_name, owner_first_name: body.data.owner_first_name, domain: body.data.domain || null,
      account_type: 'free', plan: null, plan_status: 'none', go_live_at: null, trial_ends_at: null, billing_interval: 'month' });
    return { data: { id, email: body.email, action_link: 'https://auth.example.test/verify?token=invite-' + id } };
  }
  return { data: { id: existing && existing.id, action_link: 'https://auth.example.test/verify?token=magic' } };
};

const catalog = lib('catalog.js');
const previews = lib('previews.js');
const checkout = lib('checkout.js');
const rate = lib('rate-limit.js');
const goLive = lib('go-live.js');
const billingGuard = lib('billing-guard.js');
const legal = lib('legal.js');
const consoleLib = lib('admin-console.js');
const preview = require(path.join(ROOT, 'netlify', 'functions', 'preview.js'));
const adminClient = require(path.join(ROOT, 'netlify', 'functions', 'admin-client.js'));
const webhook = require(path.join(ROOT, 'netlify', 'functions', 'stripe-webhook.js'));

const DAY = 86400000, HOUR = 3600000;
const T0 = Date.UTC(2026, 11, 14, 15, 0, 0);            // a fixed "now" for everything timed
const TOK = (c) => c.repeat(32);
const ADM = '22222222-2222-4222-8222-222222222222';

const one = (cents, extra = {}) => ({ active: true, currency: 'usd', type: 'one_time', unit_amount: cents, product: 'prod_x', ...extra });
const rec = (cents, product, extra = {}) => ({ active: true, currency: 'usd', type: 'recurring', unit_amount: cents, product, recurring: { interval: 'month', interval_count: 1 }, ...extra });
let PRICES;
const priceRequest = async (method, p) => {
  if (method === 'GET' && p.startsWith('prices/')) { const id = decodeURIComponent(p.slice(7)); if (PRICES[id]) return { id, ...PRICES[id] }; const e = new Error('No such price'); e.status = 404; throw e; }
  if (method === 'GET' && p.startsWith('payment_links/')) return { id: p.slice(14), automatic_tax: { enabled: true }, billing_address_collection: 'auto', phone_number_collection: { enabled: false } };
  throw new Error('unexpected ' + method + ' ' + p);
};

function row(over = {}) {
  return { token: TOK('a'), business_name: 'Harbor Light Plumbing', first_name: 'Dana', email: 'dana@harborlight.example', preview_url: 'https://harbor-light-preview.example/',
    build: 'one_pager_launch', plan: 'core', billing: 'month', extra_pages: 0, launch: 'mockup', domain: null, domain_mode: null, status: 'open', feedback_count: 0, ...over };
}
async function seed(over = {}) { const [r] = await fake.db('POST', 'previews', { body: row(over), prefer: 'return=representation' }); return fake.rows('previews').find((p) => p.id === r.id); }
const ev = (method, body, { ip = '203.0.113.7', query } = {}) => ({ httpMethod: method, headers: { 'x-nf-client-connection-ip': ip, 'user-agent': 'TestBrowser/1.0' }, queryStringParameters: query || {}, body: body ? JSON.stringify(body) : null });
const out = (r) => JSON.parse(r.body);
function deps(over = {}) {
  return { db: fake.db, now: T0, sendEmail: email.sendEmail, createSession: async (p) => ({ id: 'cs_test_' + p.id.slice(0, 6), url: 'https://checkout.stripe.test/c/pay/' + p.id }), ...over };
}

beforeEach(() => {
  fake.reset(); sent = []; stripeCalls = []; generated = []; checkout._cache.clear();
  stripeImpl = async () => { throw new Error('stripe not expected'); };
  users = { tok_adm: { id: ADM }, tok_own: { id: 'x' } };
  fake.tables.profiles = [{ id: ADM, email: 'admin@example.com', plan: null, plan_status: 'none', is_admin: true }];
  PRICES = {
    price_test_one_pager_launch: one(95000), price_test_website_launch: one(195000), price_test_extra_page: one(20000),
    price_test_one_pager_files: one(195000), price_test_website_files: one(335000), price_test_fd_setup: one(35000),
    price_test_core: rec(15000, 'prod_core'), price_test_core_year: rec(150000, 'prod_core', { recurring: { interval: 'year', interval_count: 1 } }), price_test_autopilot: rec(25000, 'prod_autopilot'), price_test_front_desk: rec(55000, 'prod_front_desk'),
  };
});

/* ====================================================================== what approving costs */
test('quote: every price comes from the catalog, and the sentences match the locked facts', () => {
  const core = previews.words(row());
  assert.equal(core.free, 'Your preview is free. Nothing is charged until you approve it.');
  assert.equal(core.today, '$950 when you approve, for your one-pager.');
  assert.equal(core.then, 'Then Lead Catch at $150 a month. First month free. Your first monthly charge lands about day 31 after your site goes live.');
  assert.match(core.after, /ready for your review within 5 business days/);

  const fd = previews.words(row({ build: 'website_launch', plan: 'front_desk', extra_pages: 2, launch: 'ready' }));
  assert.equal(fd.today, '$2,700 when you approve: $1,950 for your website, $400 for 2 extra pages and $350 to set up your phone line.');
  assert.equal(fd.then, 'Then Front Desk at $550 a month, starting the day your phone line goes live. Front Desk has no free month.');
  assert.equal(fd.after, 'Once you approve and pay, your site goes live within 1 hour.');

  const yearly = previews.words(row({ plan: 'core', billing: 'year' }));
  assert.equal(yearly.then, 'Then Lead Catch at $1,500 a year (10× the $150 monthly rate). First charged about day 31 after your site goes live, then yearly.');

  const files = previews.words(row({ build: 'website_launch', plan: null }));
  assert.equal(files.today, '$3,350 one-time for your website: design and files only.');
  assert.equal(files.then, 'No plan, so hosting, updates, lead alerts and phone answering are not included.');
  assert.match(files.after, /within 10 business days/);

  const q = previews.quote(row({ build: 'website_launch', plan: 'front_desk', extra_pages: 2 }));
  assert.equal(q.todayCents, catalog.BUILDS.website_launch.cents + 2 * catalog.EXTRAS.extra_page.cents + catalog.EXTRAS.phone_setup.cents);
  assert.equal(q.freeMonth, false, 'Front Desk has no free month');
  assert.equal(previews.quote(row({ plan: 'front_desk', billing: 'year' })).interval, 'month', 'Front Desk is never yearly');

  // No sentence does its own day math or promises texting, leads or rankings.
  for (const w of [core, fd, yearly, files]) for (const s of Object.values(w)) assert.doesNotMatch(s, /30 days|day 30|text message|SMS|more leads|rank/i);
});

test('validate: the owner\'s form is checked on the server, with the error beside the field', () => {
  assert.deepEqual(Object.keys(previews.validate({}).fields).sort(), ['build', 'business_name', 'email', 'preview_url']);
  const base = { business_name: 'Harbor Light', email: 'Dana@Harbor.example', preview_url: 'https://p.example/', build: 'one_pager_launch', plan: 'core' };
  assert.equal(previews.validate(base).row.email, 'dana@harbor.example');
  assert.ok(previews.validate({ ...base, preview_url: 'http://p.example/' }).fields.preview_url, 'https only');
  assert.ok(previews.validate({ ...base, preview_url: 'javascript:alert(1)' }).fields.preview_url);
  assert.ok(previews.validate({ ...base, preview_url: 'https://user:pw@p.example/' }).fields.preview_url, 'no credentials in the address');
  assert.ok(previews.validate({ ...base, plan: 'front_desk', billing: 'year' }).fields.billing, 'Front Desk is not offered yearly');
  assert.equal(previews.validate({ ...base, plan: 'core', billing: 'year' }).row.billing, 'year');
  assert.ok(previews.validate({ ...base, plan: 'autopilot' }).fields.plan, 'Autopilot is not sold: a preview cannot carry it');
  assert.ok(previews.validate({ ...base, plan: 'revenue_recovery' }).fields.plan, 'Revenue Recovery has no checkout: a preview cannot carry it');
  assert.ok(previews.validate({ ...base, plan: '', extra_pages: 2 }).fields.extra_pages, 'extra pages are priced with a plan');
  assert.ok(previews.validate({ ...base, extra_pages: 21 }).fields.extra_pages);
  assert.ok(previews.validate({ ...base, plan: 'platinum' }).fields.plan);
  assert.ok(previews.validate({ ...base, plan: '', billing: 'year' }).fields.billing, 'no plan, nothing to bill yearly');
  const none = previews.validate({ ...base, plan: '', launch: 'ready' }).row;
  assert.equal(none.plan, null); assert.equal(none.launch, 'mockup', 'a build-only site is never "live in an hour"'); assert.equal(none.billing, 'month');
  assert.equal(previews.validate({ ...base, domain: 'https://HarborLight.com/contact' }).row.domain, 'harborlight.com');
});

test('after payment: each kind of preview lands on the page that says what happens next', () => {
  assert.equal(previews.successPath(row({ launch: 'ready' })), '/welcome/');
  assert.equal(previews.successPath(row({ launch: 'ready', plan: 'front_desk' })), '/welcome/front-desk/');
  assert.equal(previews.successPath(row()), '/welcome/build/one-pager/');
  assert.equal(previews.successPath(row({ build: 'website_launch', plan: 'front_desk' })), '/welcome/build/website/front-desk/');
  assert.equal(previews.successPath(row({ plan: null })), '/welcome/files/one-pager/');
  assert.equal(previews.successPath(row({ build: 'website_launch', plan: null, launch: 'ready' })), '/welcome/files/website/');
  for (const p of ['/welcome/', '/welcome/front-desk/', '/welcome/build/one-pager/', '/welcome/build/website/', '/welcome/build/one-pager/front-desk/', '/welcome/build/website/front-desk/', '/welcome/files/one-pager/', '/welcome/files/website/']) {
    assert.ok(fs.existsSync(path.join(ROOT, p, 'index.html')), p + ' exists');
  }
  // The pages promise the same review days the quote does, and the ready page says one hour.
  assert.match(read('welcome/build/one-pager/index.html'), new RegExp(`within ${previews.REVIEW_DAYS.one_pager_launch} business days`));
  assert.match(read('welcome/build/website/index.html'), new RegExp(`within ${previews.REVIEW_DAYS.website_launch} business days`));
  assert.match(read('welcome/files/website/index.html'), new RegExp(`within ${previews.REVIEW_DAYS.website_launch} business days`));
  assert.match(read('welcome/files/website/index.html'), /\$3,350/);
  assert.match(read('welcome/index.html'), /live within 1\shour/);
  assert.doesNotMatch(read('welcome/build/website/index.html'), /live within 1\shour/);
  // None of them, nor the preview page, is in the sitemap or open to indexing.
  const sitemap = read('sitemap.xml');
  assert.doesNotMatch(sitemap, /\/welcome\/|\/preview\//);
  assert.match(read('preview/index.html'), /<meta name="robots" content="noindex/);
  assert.match(read('preview/index.html'), /<script src="\/preview-bar\.js" data-preview-page/);
  // The link's token stays out of analytics and out of the referrer of any link clicked from the page.
  // The Google tag reports a page's query string whatever page_location it is given (measured Dec 14,
  // 2026), so the one page with a token in its address carries no tag at all.
  assert.doesNotMatch(read('preview/index.html'), /googletagmanager|gtag\(/);
  assert.match(read('index.html'), /gtag\('config','G-FQL6ZLLMZ0'[,)]/);
  assert.match(read('preview/index.html'), /<meta name="referrer" content="origin">/);
  assert.doesNotMatch(read('index.html'), /page_location|name="referrer"/);
});

/* ====================================================================== the one checkout */
test('checkout: one session with the build, the plan, the Terms box and the buyer\'s address', async () => {
  const p = { id: crypto.randomUUID(), ...row() };
  const prices = await checkout.resolvePrices(p, { request: priceRequest, key: 'k', now: T0 });
  const params = checkout.sessionParams(p, prices, { tax: true, address: null, phone: false }, 'https://sunsteadstudio.com');
  assert.equal(params.mode, 'subscription');
  assert.deepEqual(params.line_items, [{ price: 'price_test_one_pager_launch', quantity: 1 }, { price: 'price_test_core', quantity: 1 }]);
  assert.equal(params.customer_email, 'dana@harborlight.example', 'email prefilled: no signup before payment');
  assert.deepEqual(params.consent_collection, { terms_of_service: 'required' }, 'Terms box on every checkout');
  assert.equal(params.custom_fields[0].key, 'portfolio');
  assert.equal(params.custom_fields[0].optional, true, 'portfolio permission is optional');
  assert.equal(params.custom_fields[0].label.custom, legal.CONSENT_TEXT.portfolio);
  assert.equal(params.success_url, 'https://sunsteadstudio.com/welcome/build/one-pager/');
  assert.equal(params.cancel_url, `https://sunsteadstudio.com/preview/?p=${p.token}`);
  assert.equal(params.metadata.sunstead_preview, p.id);
  assert.equal(params.subscription_data.metadata.sunstead_preview, p.id);
  // The checkout's trial is a hold until go-live, and the page says so beside the pay button.
  assert.equal(params.subscription_data.trial_period_days, goLive.HOLD_DAYS);
  assert.match(params.custom_text.submit.message, /free month starts the day your site goes live, not today/);
  // The renewal line, word for word (owner, Dec 17, 2026), opens the text beside Stripe's pay button, and its key rides on the session.
  const LINE = 'Free for your first month after your site goes live. Then $150 a month, charged automatically until you cancel. Cancel anytime online.';
  assert.ok(params.custom_text.submit.message.startsWith(LINE + ' '));
  assert.ok(params.custom_text.submit.message.length <= 1200, 'Stripe caps this text at 1,200 characters');
  assert.equal(previews.words(p).renew, LINE, 'the approve step shows the same sentence');
  assert.equal(params.metadata.renewal_line, 'lead_catch_month');
  assert.equal(params.subscription_data.metadata.renewal_line, 'lead_catch_month');
  assert.deepEqual(params.automatic_tax, { enabled: true }, 'tax follows the hand-made link\'s setting');

  const flat = checkout.flatten(params);
  assert.equal(flat['line_items[1][price]'], 'price_test_core');
  assert.equal(flat['consent_collection[terms_of_service]'], 'required');
  assert.equal(flat['custom_fields[0][dropdown][options][1][value]'], 'no');
  assert.equal(flat['subscription_data[trial_period_days]'], '30');
});

test('checkout: Front Desk adds the $350 setup, yearly is 10x the monthly rate, build-only has no plan', async () => {
  const fd = { id: crypto.randomUUID(), ...row({ build: 'website_launch', plan: 'front_desk', extra_pages: 2, launch: 'ready' }) };
  let prices = await checkout.resolvePrices(fd, { request: priceRequest, key: 'k', now: T0 });
  assert.equal(prices.setup.id, 'price_test_fd_setup', 'the one-time price on the Front Desk link is the setup');
  assert.equal(prices.plan.id, 'price_test_front_desk');
  let params = checkout.sessionParams(fd, prices, {}, 'https://sunsteadstudio.com');
  assert.deepEqual(params.line_items, [
    { price: 'price_test_website_launch', quantity: 1 }, { price: 'price_test_extra_page', quantity: 2 },
    { price: 'price_test_fd_setup', quantity: 1 }, { price: 'price_test_front_desk', quantity: 1 }]);
  assert.ok(params.custom_text.submit.message.startsWith('No free month. $550 a month from the day your phone line goes live, charged automatically until you cancel. Cancel anytime online. '));
  assert.equal(params.metadata.renewal_line, 'front_desk_month');
  assert.equal(params.success_url, 'https://sunsteadstudio.com/welcome/front-desk/');

  const yr = { id: crypto.randomUUID(), ...row({ plan: 'core', billing: 'year' }) };
  prices = await checkout.resolvePrices(yr, { request: priceRequest, key: 'k', now: T0 });
  params = checkout.sessionParams(yr, prices, {}, 'https://sunsteadstudio.com');
  assert.equal(prices.plan.id, 'price_test_core_year', 'yearly billing uses the stored yearly price');
  assert.deepEqual(params.line_items[1], { price: 'price_test_core_year', quantity: 1 });
  assert.ok(params.custom_text.submit.message.startsWith('Free for your first month after your site goes live. Then $1,500 a year, charged automatically until you cancel. Cancel anytime online. '));
  assert.equal(params.metadata.renewal_line, 'lead_catch_year');
  const saved = PRICES.price_test_core_year;
  PRICES.price_test_core_year = rec(140000, 'prod_core', { recurring: { interval: 'year', interval_count: 1 } }); // a yearly price that disagrees with the catalog
  await assert.rejects(checkout.resolvePrices({ ...yr, id: crypto.randomUUID() }, { request: priceRequest, key: 'k', now: T0 + 3600000 }), (e) => e.code === 'price_mismatch' && /a year/.test(e.message));
  PRICES.price_test_core_year = saved;
  assert.equal(params.metadata.billing, 'year');

  const files = { id: crypto.randomUUID(), ...row({ build: 'website_launch', plan: null }) };
  prices = await checkout.resolvePrices(files, { request: priceRequest, key: 'k', now: T0 });
  params = checkout.sessionParams(files, prices, {}, 'https://sunsteadstudio.com');
  assert.equal(params.mode, 'payment');
  assert.deepEqual(params.line_items, [{ price: 'price_test_website_files', quantity: 1 }]);
  assert.equal(params.subscription_data, undefined);
  assert.equal(params.customer_creation, 'always');
  assert.deepEqual(params.consent_collection, { terms_of_service: 'required' });
  assert.equal(params.success_url, 'https://sunsteadstudio.com/welcome/files/website/');
});

test('checkout: a Stripe price that disagrees with the catalog stops the checkout; nothing is charged', async () => {
  const p = { id: crypto.randomUUID(), ...row() };
  PRICES.price_test_core = rec(13000, 'prod_core');                           // a stale $130 price behind the Lead Catch ID
  await assert.rejects(checkout.resolvePrices(p, { request: priceRequest, key: 'k', now: T0 }), (e) => e.code === 'price_mismatch' && /plan/.test(e.message));
  checkout._cache.clear();
  PRICES.price_test_core = rec(15000, 'prod_core', { active: false });        // archived
  await assert.rejects(checkout.resolvePrices(p, { request: priceRequest, key: 'k', now: T0 }), (e) => e.code === 'price_mismatch');
  checkout._cache.clear();
  PRICES.price_test_core = rec(15000, 'prod_core', { recurring: { interval: 'year', interval_count: 1 } }); // wrong interval
  await assert.rejects(checkout.resolvePrices(p, { request: priceRequest, key: 'k', now: T0 }), (e) => e.code === 'price_mismatch');
  checkout._cache.clear();
  PRICES.price_test_core = rec(15000, 'prod_core');
  const posts = [];
  const request = async (m, pth, params) => { if (m === 'POST') { posts.push([pth, params]); return { id: 'cs_1', url: 'https://checkout.stripe.test/c/pay/cs_1' }; } return priceRequest(m, pth); };
  const s = await checkout.createSession(p, { site: 'https://sunsteadstudio.com', request, key: 'k', now: T0 });
  assert.equal(s.url, 'https://checkout.stripe.test/c/pay/cs_1');
  assert.equal(posts[0][0], 'checkout/sessions');
  assert.equal(posts[0][1]['customer_email'], 'dana@harborlight.example');
  await assert.rejects(checkout.createSession(p, { site: 'https://sunsteadstudio.com', request, key: '', now: T0 }), (e) => e.code === 'not_configured');
});

/* ====================================================================== the preview bar's server side */
test('preview: the link shows the quote and never the client\'s address; closed links show nothing', async () => {
  await seed();
  let r = await preview.run(ev('GET', null, { query: { p: TOK('a') } }), deps());
  assert.equal(r.statusCode, 200);
  assert.equal(r.headers['Access-Control-Allow-Origin'], '*', 'the bar runs on the preview\'s own address');
  assert.equal(r.headers['Cache-Control'], 'no-store');
  const v = out(r);
  assert.equal(v.business, 'Harbor Light Plumbing'); assert.equal(v.open, true);
  assert.equal(v.words.today, '$950 when you approve, for your one-pager.');
  assert.doesNotMatch(r.body, /dana@|harborlight\.example"/, 'no email address in the public answer');
  assert.equal((await preview.run(ev('GET', null, { query: { p: TOK('z') } }), deps())).statusCode, 404, 'not a token');
  assert.equal((await preview.run(ev('GET', null, { query: { p: TOK('b') } }), deps())).statusCode, 404, 'unknown token');
  await seed({ token: TOK('e'), status: 'withdrawn' });
  assert.equal((await preview.run(ev('GET', null, { query: { p: TOK('e') } }), deps())).statusCode, 404, 'withdrawn');
  const pre = await preview.run({ httpMethod: 'OPTIONS', headers: {} }, deps());
  assert.equal(pre.statusCode, 204); assert.match(pre.headers['Access-Control-Allow-Methods'], /POST/);
});

test('approve: straight to Stripe checkout; the approval, its address and browser are recorded', async () => {
  const p = await seed();
  const made = [];
  const r = await preview.run(ev('POST', { p: TOK('a'), action: 'approve' }), deps({ createSession: async (pr, o) => { made.push([pr.id, o.site]); return { id: 'cs_9', url: 'https://checkout.stripe.test/c/pay/cs_9' }; } }));
  assert.equal(r.statusCode, 200);
  assert.equal(out(r).url, 'https://checkout.stripe.test/c/pay/cs_9');
  assert.deepEqual(made, [[p.id, 'https://sunsteadstudio.com']]);
  assert.equal(p.status, 'approved'); assert.equal(p.approved_ip, '203.0.113.7'); assert.equal(p.approved_ua, 'TestBrowser/1.0'); assert.equal(p.stripe_session_id, 'cs_9');
  assert.equal(sent.length, 0, 'approving sends no email and charges nothing');
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'preview.approved'));
  // A paid preview can't be approved or changed again; a withdrawn one is gone.
  p.status = 'paid';
  assert.equal((await preview.run(ev('POST', { p: TOK('a'), action: 'approve' }), deps())).statusCode, 409);
  assert.equal((await preview.run(ev('POST', { p: TOK('a'), action: 'changes', message: 'Please change the headline.' }), deps())).statusCode, 409);
  assert.equal((await preview.run(ev('POST', { p: TOK('a'), action: 'nope' }), deps())).statusCode, 422);
});

test('approve: when Stripe can\'t open checkout the client is told nothing was charged and the owner is emailed', async () => {
  const p = await seed();
  const fail = async () => { const e = new Error('checkout: the Stripe price for plan doesn\'t match the catalog (expected recurring 15000 cents)'); e.code = 'price_mismatch'; throw e; };
  const r = await preview.run(ev('POST', { p: TOK('a'), action: 'approve' }), deps({ createSession: fail }));
  assert.equal(r.statusCode, 502);
  assert.match(out(r).error, /nothing was charged/);
  assert.equal(p.status, 'open', 'still open');
  assert.equal(sent.length, 1); assert.equal(sent[0].to, email.OWNER); assert.match(sent[0].subject, /Checkout failed to open: Harbor Light Plumbing/);
  const noKey = async () => { const e = new Error('checkout: STRIPE_SECRET_KEY is not set'); e.code = 'not_configured'; throw e; };
  assert.equal((await preview.run(ev('POST', { p: TOK('a'), action: 'approve' }), deps({ createSession: noKey }))).statusCode, 503);
});

test('request changes: one email to the studio inbox, reply-to the client; nothing charged', async () => {
  const p = await seed();
  const r = await preview.run(ev('POST', { p: TOK('a'), action: 'changes', message: 'Please swap the hero photo\nand add our license number.' }), deps());
  assert.equal(r.statusCode, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, email.OWNER);
  assert.equal(sent[0].replyTo, 'dana@harborlight.example');
  assert.equal(sent[0].subject, 'Changes requested on the preview for Harbor Light Plumbing');
  assert.match(sent[0].text, /> Please swap the hero photo\n> and add our license number\./);
  assert.match(sent[0].text, /Nothing has been charged/);
  assert.equal(p.status, 'changes_requested'); assert.equal(p.feedback_count, 1);
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'preview.changes_requested'));
  // Too short and too long are refused beside the field, and send nothing.
  let bad = await preview.run(ev('POST', { p: TOK('a'), action: 'changes', message: 'short' }), deps());
  assert.equal(bad.statusCode, 422); assert.ok(out(bad).fields.message);
  bad = await preview.run(ev('POST', { p: TOK('a'), action: 'changes', message: 'x'.repeat(2001) }), deps());
  assert.equal(bad.statusCode, 422);
  assert.equal(sent.length, 1);
  // The honeypot: a filled hidden field gets the same answer and sends nothing.
  const bot = await preview.run(ev('POST', { p: TOK('a'), action: 'changes', message: 'Buy backlinks for your website today', website: 'https://spam.example' }), deps());
  assert.equal(bot.statusCode, 200); assert.deepEqual(out(bot), { ok: true });
  assert.equal(sent.length, 1, 'no email for a bot');
  assert.equal(p.feedback_count, 1);
});

/* ====================================================================== limits, proven to trigger */
test('limits: change requests stop at 5 an hour and 15 a day per link, and 10 an hour per connection', async () => {
  await seed();
  const send = (tok, ip, now) => preview.run(ev('POST', { p: tok, action: 'changes', message: 'Please change the headline wording.' }, { ip }), deps({ now }));
  // 5 an hour per link, whatever the connection.
  for (let i = 0; i < 5; i++) assert.equal((await send(TOK('a'), '198.51.100.' + i, T0 + i * 1000)).statusCode, 200, 'request ' + (i + 1));
  const sixth = await send(TOK('a'), '198.51.100.99', T0 + 6000);
  assert.equal(sixth.statusCode, 429);
  assert.ok(Number(sixth.headers['Retry-After']) > 3500 && Number(sixth.headers['Retry-After']) <= 3600, 'Retry-After names when the hour frees up');
  assert.match(out(sixth).error, /this link/);
  assert.equal(sent.length, 5, 'the sixth sent no email');
  // The hour frees up; 15 a day is the next wall.
  for (let h = 1; h <= 2; h++) for (let i = 0; i < 5; i++) assert.equal((await send(TOK('a'), '198.51.100.' + i, T0 + h * (HOUR + 60000) + i * 1000)).statusCode, 200);
  assert.equal(sent.length, 15);
  const sixteenth = await send(TOK('a'), '198.51.100.50', T0 + 3 * (HOUR + 60000));
  assert.equal(sixteenth.statusCode, 429);
  assert.ok(Number(sixteenth.headers['Retry-After']) > 20 * 3600, 'the daily wall: about 21 hours');
  assert.equal(sent.length, 15);

  // 10 an hour per connection, across different links.
  fake.reset(); sent = [];
  fake.tables.profiles = [];
  for (let i = 0; i < 4; i++) await seed({ token: TOK(String(i)) });
  let okCount = 0;
  for (let i = 0; i < 10; i++) { const r = await send(TOK(String(i % 4)), '192.0.2.44', T0 + i * 1000); if (r.statusCode === 200) okCount++; }
  assert.equal(okCount, 10);
  const eleventh = await send(TOK('3'), '192.0.2.44', T0 + 11000);
  assert.equal(eleventh.statusCode, 429); assert.match(out(eleventh).error, /this connection/);
  assert.equal((await send(TOK('3'), '192.0.2.45', T0 + 12000)).statusCode, 200, 'another connection is unaffected');
});

test('limits: approving stops at 10 an hour per link and 20 per connection; looking at 300 an hour', async () => {
  for (let i = 0; i < 3; i++) await seed({ token: TOK(String(i)) });
  const approve = (tok, ip, now) => preview.run(ev('POST', { p: tok, action: 'approve' }, { ip }), deps({ now }));
  for (let i = 0; i < 10; i++) assert.equal((await approve(TOK('0'), '198.51.100.' + i, T0 + i)).statusCode, 200);
  const r11 = await approve(TOK('0'), '198.51.100.200', T0 + 20);
  assert.equal(r11.statusCode, 429); assert.match(out(r11).error, /this link/);
  // Per connection: 20 across links (10 on one link, 10 on another), then the wall.
  for (let i = 0; i < 10; i++) assert.equal((await approve(TOK('1'), '192.0.2.9', T0 + 100 + i)).statusCode, 200);
  for (let i = 0; i < 10; i++) assert.equal((await approve(TOK('2'), '192.0.2.9', T0 + 200 + i)).statusCode, 200);
  fake.rows('previews').forEach((p) => { p.status = 'open'; });
  const r21 = await preview.run(ev('POST', { p: TOK('2'), action: 'approve' }, { ip: '192.0.2.9' }), deps({ now: T0 + 300 }));
  assert.equal(r21.statusCode, 429);

  const look = (now) => preview.run(ev('GET', null, { ip: '192.0.2.77', query: { p: TOK('0') } }), deps({ now }));
  for (let i = 0; i < 300; i++) assert.equal((await look(T0 + i)).statusCode, 200);
  const r301 = await look(T0 + 400);
  assert.equal(r301.statusCode, 429); assert.ok(r301.headers['Retry-After']);
  assert.equal((await look(T0 + HOUR + 1000)).statusCode, 200, 'the window slides: allowed again an hour later');
});

test('limits: a blocked address gets 403; a missing limits table lets looking through but never sending', async () => {
  await seed();
  fake.tables.ip_blocks = [{ ip: '192.0.2.66', lifted_at: null }, { ip: '192.0.2.67', lifted_at: '2026-12-01T00:00:00Z' }];
  const blocked = await preview.run(ev('GET', null, { ip: '192.0.2.66', query: { p: TOK('a') } }), deps());
  assert.equal(blocked.statusCode, 403);
  assert.equal((await preview.run(ev('POST', { p: TOK('a'), action: 'changes', message: 'Please change the headline.' }, { ip: '192.0.2.66' }), deps())).statusCode, 403);
  assert.equal(sent.length, 0);
  assert.equal((await preview.run(ev('GET', null, { ip: '192.0.2.67', query: { p: TOK('a') } }), deps())).statusCode, 200, 'a lifted block no longer applies');

  // The limits table missing (migration not run): looking and approving fail open, sending email fails closed.
  const noLimits = async (method, p, o) => { if (p.startsWith('rate_events')) { const e = new Error('relation "rate_events" does not exist'); e.status = 404; throw e; } return fake.db(method, p, o); };
  assert.equal((await preview.run(ev('GET', null, { query: { p: TOK('a') } }), deps({ db: noLimits }))).statusCode, 200);
  const closed = await preview.run(ev('POST', { p: TOK('a'), action: 'changes', message: 'Please change the headline.' }), deps({ db: noLimits }));
  assert.equal(closed.statusCode, 502);
  assert.equal(sent.length, 0, 'an endpoint that sends email never runs unlimited');
});

test('limits: the counting rule itself, and the wait in words', () => {
  const now = T0;
  const at = (minsAgo) => new Date(now - minsAgo * 60000).toISOString();
  assert.deepEqual(rate.decide([], { max: 2, windowMs: HOUR }, now), { ok: true, remaining: 1 });
  assert.equal(rate.decide([at(10), at(70)], { max: 2, windowMs: HOUR }, now).ok, true, 'a request older than the window no longer counts');
  const full = rate.decide([at(50), at(10)], { max: 2, windowMs: HOUR }, now);
  assert.equal(full.ok, false); assert.equal(full.retryAfterSec, 600, 'free again when the oldest counted request ages out');
  assert.equal(rate.waitText(30), 'a minute'); assert.equal(rate.waitText(600), '10 minutes'); assert.equal(rate.waitText(3600), 'an hour'); assert.equal(rate.waitText(7300), '3 hours');
  assert.equal(rate.byEmail('Dana@Harbor.example', 3, HOUR).key, 'email:' + rate.sha('dana@harbor.example'), 'an address is stored only as its hash');
  assert.doesNotMatch(rate.byEmail('dana@harbor.example', 3, HOUR).key, /dana|harbor/);
});

/* ====================================================================== the go-live date */
test('go-live: trial_ends_at is written once, and Stripe\'s trial_end is set to the same second', async () => {
  const profile = { id: 'p1', plan: 'core', plan_status: 'active', account_type: 'paid', stripe_subscription_id: 'sub_1', go_live_at: null, trial_ends_at: null };
  const posts = []; let saved = null;
  const request = async (m, p, params) => { if (m === 'GET') return { id: 'sub_1', status: 'trialing', trial_end: Math.floor((T0 + 12 * DAY) / 1000) }; posts.push([p, params]); return {}; };
  const now = T0 + 987;                                   // not on a whole second
  const r = await goLive.anchor(profile, { now, request, key: 'k', save: async (patch) => { saved = patch; Object.assign(profile, patch); } });
  assert.equal(r.billing, 'set'); assert.equal(r.anchored, true);
  assert.equal(posts.length, 1);
  assert.equal(posts[0][0], 'subscriptions/sub_1');
  assert.equal(posts[0][1].proration_behavior, 'none');
  assert.equal(Number(posts[0][1].trial_end) * 1000, Date.parse(saved.trial_ends_at), 'Stripe and the profile hold the same moment');
  assert.equal(Date.parse(saved.trial_ends_at) - Date.parse(saved.go_live_at), 30 * DAY, 'the charge lands on day 31, go-live being day 1');
  assert.equal(Date.parse(saved.go_live_at), Math.floor(now / 1000) * 1000);
  // Pressing it again changes nothing, anywhere.
  const again = await goLive.anchor(profile, { now: now + 5 * DAY, request, key: 'k', save: async () => { throw new Error('must not save'); } });
  assert.equal(again.billing, 'unchanged'); assert.equal(again.trialEndsAt, saved.trial_ends_at);
  assert.equal(posts.length, 1);
});

test('go-live: Front Desk holds its charge for the line; a client already billing keeps every date; no plan sets none', async () => {
  const calls = [];
  const request = async (m, p, params) => { calls.push([m, p, params]); return { id: 'sub_2', status: 'active' }; };
  let patch = null;
  const save = async (x) => { patch = x; };
  let r = await goLive.anchor({ id: 'fd', plan: 'front_desk', plan_status: 'active', account_type: 'paid', stripe_subscription_id: 'sub_fd', go_live_at: null }, { now: T0, request, key: 'k', save });
  assert.equal(r.billing, 'line_hold');
  assert.equal(calls.length, 0, 'the Front Desk hold is untouched: the line going live ends it');
  assert.equal(Date.parse(patch.trial_ends_at) - Date.parse(patch.go_live_at), 30 * DAY, 'the refund deadline still comes from go-live');

  r = await goLive.anchor({ id: 'old', plan: 'core', plan_status: 'active', account_type: 'paid', stripe_subscription_id: 'sub_2', go_live_at: null, trial_ends_at: '2026-10-01T00:00:00.000Z' }, { now: T0, request, key: 'k', save });
  assert.equal(r.billing, 'already_billing');
  assert.deepEqual(Object.keys(patch), ['go_live_at'], 'no charge date and no refund window is reopened');
  assert.equal(calls.filter((c) => c[0] === 'POST').length, 0);

  r = await goLive.anchor({ id: 'comp', plan: 'core', plan_status: 'active', account_type: 'comp', go_live_at: null }, { now: T0, request, key: 'k', save });
  assert.equal(r.billing, 'none'); assert.deepEqual(Object.keys(patch), ['go_live_at']);
  r = await goLive.anchor({ id: 'files', plan: null, plan_status: 'none', account_type: 'paid', go_live_at: null }, { now: T0, request, key: 'k', save });
  assert.equal(r.billing, 'none');
});

test('go-live: if Stripe refuses the date nothing is saved; if the save fails it says so and can be repeated', async () => {
  const profile = { id: 'p1', plan: 'core', plan_status: 'active', account_type: 'paid', stripe_subscription_id: 'sub_1', go_live_at: null, trial_ends_at: null };
  let saves = 0;
  const refuse = async (m) => { if (m === 'GET') return { id: 'sub_1', status: 'trialing', trial_end: 1 }; const e = new Error('Stripe is down'); e.status = 503; throw e; };
  await assert.rejects(goLive.anchor(profile, { now: T0, request: refuse, key: 'k', save: async () => { saves++; } }), /Stripe is down/);
  assert.equal(saves, 0); assert.equal(profile.go_live_at, null);
  const fine = async (m) => (m === 'GET' ? { id: 'sub_1', status: 'trialing', trial_end: 1 } : {});
  await assert.rejects(goLive.anchor(profile, { now: T0, request: fine, key: 'k', save: async () => { throw new Error('db down'); } }), (e) => e.code === 'save_failed');
});

test('mirror: what a Stripe event may do to trial_ends_at', () => {
  const trialing = { id: 'sub_1', status: 'trialing', trial_end: Math.floor((T0 + 20 * DAY) / 1000) };
  const iso = new Date(trialing.trial_end * 1000).toISOString();
  // Before the migration there is no go-live column: exactly the old behaviour.
  assert.equal(goLive.mirror({ plan: 'core' }, trialing, 'core', T0), iso);
  assert.equal(goLive.mirror({ plan: 'core' }, { id: 'sub_1', status: 'active' }, 'core', T0), null);
  // Not live: the checkout's trial is a hold, never a charge date.
  assert.equal(goLive.mirror({ plan: 'core', go_live_at: null, trial_ends_at: null }, trialing, 'core', T0), null);
  // Live and in the free month, same subscription: mirrors Stripe.
  const live = { plan: 'core', go_live_at: new Date(T0 - 10 * DAY).toISOString(), trial_ends_at: iso, stripe_subscription_id: 'sub_1' };
  assert.equal(goLive.mirror(live, trialing, 'core', T0), iso);
  // The free month is over: the date stays as the record.
  assert.equal(goLive.mirror(live, { id: 'sub_1', status: 'active' }, 'core', T0), undefined);
  assert.equal(goLive.mirror({ ...live, trial_ends_at: new Date(T0 - DAY).toISOString() }, trialing, 'core', T0), undefined, 'a later trial never reopens a passed deadline');
  // Another subscription (an upgrade bought on a plan link) is not a second free month.
  assert.equal(goLive.mirror(live, { ...trialing, id: 'sub_2' }, 'core', T0), undefined);
  // Front Desk: set at go-live as the refund deadline only.
  assert.equal(goLive.mirror({ ...live, plan: 'front_desk' }, trialing, 'front_desk', T0), undefined);
});

test('hold: while a client waits on us the first charge is pushed out; never once they are live', async () => {
  const posts = [];
  const request = async (m, p, params) => { posts.push([p, params]); return {}; };
  const waitingCore = { plan: 'core', plan_status: 'active', account_type: 'paid', go_live_at: null };
  const sub = (daysOut) => ({ id: 'sub_1', status: 'trialing', trial_end: Math.floor((T0 + daysOut * DAY) / 1000) });
  assert.equal((await goLive.hold(waitingCore, sub(20), null, { now: T0, request, key: 'k' })).action, 'none', 'not close yet');
  const held = await goLive.hold(waitingCore, sub(3), null, { now: T0, request, key: 'k' });
  assert.equal(held.action, 'held');
  assert.equal(Number(posts[0][1].trial_end), sub(3).trial_end + 30 * 86400);
  assert.equal(posts[0][1].proration_behavior, 'none');
  // Live: never moved again.
  posts.length = 0;
  assert.equal((await goLive.hold({ ...waitingCore, go_live_at: new Date(T0).toISOString() }, sub(3), null, { now: T0, request, key: 'k' })).action, 'none');
  // Front Desk waits on the line, not the site.
  const fd = { plan: 'front_desk', plan_status: 'active', account_type: 'paid', go_live_at: new Date(T0).toISOString() };
  assert.equal(goLive.waiting(fd, { front_desk_status: 'ordered' }), true);
  assert.equal(goLive.waiting(fd, { front_desk_status: 'live' }), false);
  assert.equal((await goLive.hold(fd, sub(2), { front_desk_status: 'ordered' }, { now: T0, request, key: 'k' })).action, 'held');
  assert.equal(posts.length, 1);
  // Before the migration nothing is held (the site behaves as it did).
  assert.equal(goLive.waiting({ plan: 'core', plan_status: 'active', account_type: 'paid' }, null), false);
  assert.equal(goLive.waiting({ plan: 'core', plan_status: 'active', account_type: 'comp', go_live_at: null }, null), false);
});

test('plan change on a live account: the new subscription\'s trial is not a second free month', async () => {
  const posts = [];
  const request = async (m, p, params) => { posts.push([p, params]); return {}; };
  const freeEnd = Math.floor((T0 + 12 * DAY) / 1000);
  const account = { go_live_at: new Date(T0 - 18 * DAY).toISOString(), trial_ends_at: new Date(freeEnd * 1000).toISOString(), stripe_subscription_id: 'sub_old' };
  const fresh = { id: 'sub_new', status: 'trialing', trial_end: Math.floor((T0 + 30 * DAY) / 1000) };
  let r = await goLive.carryOver(account, fresh, { status: 'trialing' }, { now: T0, request, key: 'k' });
  assert.equal(r.action, 'carried'); assert.equal(Number(posts[0][1].trial_end), freeEnd, 'still in the free month: the charge stays on its date');
  // Free month long over: the next charge stays at the end of the period already paid for.
  const paidThrough = Math.floor((T0 + 9 * DAY) / 1000);
  r = await goLive.carryOver({ ...account, trial_ends_at: new Date(T0 - 40 * DAY).toISOString() }, fresh, { status: 'active', current_period_end: paidThrough }, { now: T0, request, key: 'k' });
  assert.equal(r.action, 'carried'); assert.equal(Number(posts[1][1].trial_end), paidThrough);
  // Not live, or the same subscription: nothing to carry.
  assert.equal((await goLive.carryOver({ ...account, go_live_at: null }, fresh, null, { now: T0, request, key: 'k' })).action, 'none');
  assert.equal((await goLive.carryOver({ ...account, stripe_subscription_id: 'sub_new' }, fresh, null, { now: T0, request, key: 'k' })).action, 'none');
  assert.equal(posts.length, 2);
});

/* ====================================================================== the daily guard */
test('billing guard: a hold about to run out is pushed, logged, flagged and emailed to the owner only', async () => {
  const account = { id: crypto.randomUUID(), email: 'dana@harborlight.example', business_name: 'Harbor Light Plumbing', plan: 'core', plan_status: 'active', account_type: 'paid', stripe_subscription_id: 'sub_1', go_live_at: null, trial_ends_at: null };
  const liveOne = { id: crypto.randomUUID(), email: 'live@example.com', business_name: 'Live Co', plan: 'core', plan_status: 'active', account_type: 'paid', stripe_subscription_id: 'sub_live', go_live_at: new Date(T0 - DAY).toISOString() };
  const broken = { id: crypto.randomUUID(), email: 'b@example.com', business_name: 'Broken Co', plan: 'core', plan_status: 'active', account_type: 'paid', stripe_subscription_id: 'sub_404', go_live_at: null };
  fake.tables.profiles = [account, liveOne, broken];
  const posts = [];
  const request = async (m, p, params) => {
    if (m === 'GET' && p === 'subscriptions/sub_1') return { id: 'sub_1', status: 'trialing', trial_end: Math.floor((T0 + 2 * DAY) / 1000) };
    if (m === 'GET') { const e = new Error('No such subscription'); e.status = 404; throw e; }
    posts.push([p, params]); return {};
  };
  const r = await billingGuard.run({ now: T0, db: fake.db, request, key: 'k', sendEmail: email.sendEmail });
  assert.deepEqual(r, { checked: 2, held: 1, failed: 1 });
  assert.equal(posts.length, 1); assert.equal(posts[0][0], 'subscriptions/sub_1');
  assert.equal(Number(posts[0][1].trial_end), Math.floor((T0 + 2 * DAY) / 1000) + 30 * 86400);
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'billing.charge_held' && a.outcome === 'held'));
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'billing.charge_held' && a.outcome === 'failed'));
  assert.equal(fake.rows('risk_flags').length, 1); assert.match(fake.rows('risk_flags')[0].title, /first charge held, not live yet/);
  assert.equal(sent.length, 2);
  assert.ok(sent.every((m) => m.to === email.OWNER), 'the client is never emailed by the guard');
  assert.match(sent.find((m) => /Check this hold by hand/.test(m.subject)).text, /Broken Co/);
  // No key, or the migration not run: it does nothing and says why.
  assert.match((await billingGuard.run({ now: T0, db: fake.db, request, key: '', sendEmail: email.sendEmail })).skipped, /STRIPE_SECRET_KEY/);
  fake.tables.profiles = [{ id: 'x', plan: 'core', plan_status: 'active', account_type: 'paid', stripe_subscription_id: 'sub_9' }];
  assert.match((await billingGuard.run({ now: T0, db: fake.db, request, key: 'k', sendEmail: email.sendEmail })).skipped, /migration-finish-dec13/);
});

/* ====================================================================== the webhook, end to end */
function signed(type, object) {
  const body = JSON.stringify({ id: 'evt_' + crypto.randomBytes(6).toString('hex'), type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex');
  return { httpMethod: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body };
}
const holdEnd = () => Math.floor(Date.now() / 1000) + 30 * 86400;
function paidSession(p, extra = {}) {
  const q = previews.quote(p);
  return { id: 'cs_' + crypto.randomBytes(4).toString('hex'), mode: q.plan ? 'subscription' : 'payment', payment_status: 'paid', customer: 'cus_new', payment_link: null,
    subscription: q.plan ? 'sub_new' : null, customer_details: { email: p.email, name: 'Dana Reyes', phone: null }, consent: { terms_of_service: 'accepted' },
    custom_fields: [{ key: 'portfolio', dropdown: { value: 'yes' } }], amount_total: q.todayCents, created: Math.floor(Date.now() / 1000),
    metadata: { sunstead_preview: p.id, bundle: q.bundle, build: p.build, plan: q.plan || 'none', billing: q.interval, launch: q.launch, extra_pages: String(q.extraPages), renewal_line: previews.words(p).renewKey }, ...extra };
}

test('payment on an approved preview: account made, plan started, no charge date until go-live, consent kept server-side', async () => {
  const p = await seed({ status: 'approved', approved_ip: '203.0.113.7', approved_ua: 'TestBrowser/1.0', domain: 'harborlight.example' });
  const subs = { sub_new: { id: 'sub_new', status: 'trialing', customer: 'cus_new', trial_end: holdEnd(), current_period_end: holdEnd(), items: { data: [{ quantity: 1, price: { id: 'price_test_core', unit_amount: 15000, recurring: { interval: 'month' } } }] } } };
  stripeImpl = async (m, pth) => { if (m === 'GET' && subs[pth.split('/')[1]]) return subs[pth.split('/')[1]]; if (m === 'POST') return {}; const e = new Error('not found'); e.status = 404; throw e; };
  const r = await webhook.handler(signed('checkout.session.completed', paidSession(p)));
  assert.equal(r.statusCode, 200);
  const acct = fake.rows('profiles').find((x) => x.email === 'dana@harborlight.example');
  assert.ok(acct, 'the payment made the account: no signup before paying');
  assert.equal(generated[0].type, 'invite'); assert.equal(generated[0].data.source, 'preview'); assert.equal(generated[0].data.business_name, 'Harbor Light Plumbing');
  assert.equal(acct.plan, 'core'); assert.equal(acct.plan_status, 'active'); assert.equal(acct.build, 'one_pager_launch'); assert.equal(acct.locked_rate_cents, 15000);
  assert.equal(acct.trial_ends_at, null, 'not live yet: the checkout trial is a hold, not the free month');
  assert.equal(acct.next_billing_date, null, 'no charge date is shown before go-live');
  assert.equal(acct.domain, 'harborlight.example');
  assert.equal(p.status, 'paid'); assert.equal(p.business_id, acct.id); assert.ok(p.paid_at);
  // Consent: the Terms acceptance and the optional portfolio yes, with the address that pressed Approve.
  const recs = fake.rows('consent_records');
  const terms = recs.find((c) => c.consent_text.startsWith(legal.CONSENT_TEXT.checkout));
  assert.ok(terms.consent_text.endsWith(' Renewal line shown (lead_catch_month): "Free for your first month after your site goes live. Then $150 a month, charged automatically until you cancel. Cancel anytime online."'), 'the agreement names the renewal line the buyer saw');
  assert.ok(terms); assert.equal(terms.surface, 'checkout'); assert.equal(terms.ip, '203.0.113.7'); assert.equal(terms.user_agent, 'TestBrowser/1.0');
  assert.ok(recs.find((c) => c.consent_text === legal.CONSENT_TEXT.portfolio));
  assert.equal(acct.portfolio_ok, true);
  assert.equal(acct.terms_version_accepted, legal.LEGAL.terms.version);
  // The buyer's email: the sign-in link and what the preview promised (a mockup: 5 business days).
  // Two emails to the buyer: the sign-in link, then the approved "what we need" email (F1).
  const mine = sent.filter((m) => m.to === 'dana@harborlight.example');
  assert.equal(mine.length, 2);
  assert.match(mine[0].text, /token=invite-/);
  assert.doesNotMatch(mine[0].text, /live within 1 hour/);
  assert.match(mine[1].text, /within 5 business days/);
  assert.doesNotMatch(mine[1].text, /\{|undefined|null/);
  const logged = fake.rows('email_sends');
  assert.deepEqual(logged.map((r) => [r.template, r.status]).sort(), [['F1', 'sent'], ['checkoutSignIn', 'sent']]);
  assert.ok(sent.find((m) => m.to === email.OWNER), 'the owner is told');
  assert.equal(fake.rows('unmatched_payments').length, 0);
  assert.equal(stripeCalls.filter((c) => c[0] === 'POST' && /subscriptions/.test(c[1])).length, 0, 'the hold is left alone at checkout');

  // Three days before the hold would end, Stripe says so: still not live, so the hold is pushed and only the owner hears.
  sent = [];
  subs.sub_new.trial_end = Math.floor(Date.now() / 1000) + 3 * 86400;
  await webhook.handler(signed('customer.subscription.trial_will_end', subs.sub_new));
  const push = stripeCalls.find((c) => c[0] === 'POST' && c[1] === 'subscriptions/sub_new');
  assert.ok(push, 'the hold was pushed');
  assert.equal(Number(push[2].trial_end), subs.sub_new.trial_end + 30 * 86400);
  assert.equal(sent.length, 1); assert.equal(sent[0].to, email.OWNER);
  assert.match(sent[0].subject + sent[0].text, /Harbor Light Plumbing/);

  // The owner marks the site live: one date, on the profile and on Stripe.
  stripeCalls = [];
  const live = await adminClient.run({ httpMethod: 'POST', headers: { authorization: 'Bearer tok_adm' }, body: JSON.stringify({ action: 'setup', business_id: acct.id, field: 'site_live', on: true }) }, { sendEmail: email.sendEmail, templates: email.templates });
  assert.equal(live.statusCode, 200);
  assert.equal(out(live).golive.billing, 'set');
  const set = stripeCalls.find((c) => c[0] === 'POST' && c[1] === 'subscriptions/sub_new');
  assert.equal(Number(set[2].trial_end) * 1000, Date.parse(acct.trial_ends_at), 'trial end equals trial_ends_at, set at go-live, not checkout');
  assert.equal(Date.parse(acct.trial_ends_at) - Date.parse(acct.go_live_at), 30 * DAY);
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'setup.go_live'));
  // Live now: a later trial_will_end (the real three-day notice) pushes nothing.
  stripeCalls = []; sent = [];
  subs.sub_new.trial_end = Math.floor(Date.parse(acct.trial_ends_at) / 1000);
  await webhook.handler(signed('customer.subscription.trial_will_end', subs.sub_new));
  assert.equal(stripeCalls.filter((c) => c[0] === 'POST').length, 0, 'once live, the charge date is never moved');
});

test('payment on a build-only preview: the build, no plan, no charge date, the files page promise', async () => {
  const p = await seed({ build: 'website_launch', plan: null, status: 'approved' });
  stripeImpl = async () => { const e = new Error('not found'); e.status = 404; throw e; };
  const s = paidSession(p, { custom_fields: [{ key: 'portfolio', dropdown: { value: 'no' } }] });
  assert.equal((await webhook.handler(signed('checkout.session.completed', s))).statusCode, 200);
  const acct = fake.rows('profiles').find((x) => x.email === 'dana@harborlight.example');
  assert.equal(acct.build, 'website_launch'); assert.equal(acct.plan, null); assert.equal(acct.account_type, 'paid');
  assert.equal(acct.portfolio_ok, false);
  assert.equal(fake.rows('consent_records').filter((c) => c.consent_text === legal.CONSENT_TEXT.portfolio).length, 0, 'a no is not a consent record');
  assert.equal(p.status, 'paid');
  // The sign-in link, then the approved build-only confirmation (B1) with the fee that was paid.
  const mine = sent.filter((m) => m.to === 'dana@harborlight.example');
  assert.equal(mine.length, 2);
  assert.equal(mine[1].subject, 'Your build-only site is confirmed. What happens next');
  assert.match(mine[1].text, /confirmed at \$[\d,]+, paid in full\./);
  for (const m of mine) assert.doesNotMatch(m.text, /free month|live within 1 hour|undefined|null/);
});

test('payment on a yearly preview: billed yearly, the locked rate stays the monthly rate', async () => {
  const p = await seed({ plan: 'core', billing: 'year', launch: 'ready', status: 'approved' });
  const sub = { id: 'sub_new', status: 'trialing', customer: 'cus_new', trial_end: holdEnd(), current_period_end: holdEnd(), items: { data: [{ quantity: 1, price: { id: 'price_adhoc_yearly', unit_amount: 150000, recurring: { interval: 'year' } } }] } };
  stripeImpl = async (m, pth) => { if (m === 'GET' && pth === 'subscriptions/sub_new') return sub; if (m === 'POST') return {}; const e = new Error('not found'); e.status = 404; throw e; };
  await webhook.handler(signed('checkout.session.completed', paidSession(p)));
  const acct = fake.rows('profiles').find((x) => x.email === 'dana@harborlight.example');
  assert.equal(acct.plan, 'core'); assert.equal(acct.billing_interval, 'year');
  assert.equal(acct.locked_rate_cents, 15000, 'the locked rate is the monthly rate; each yearly charge is 10x that');
  const welcome = sent.find((m) => m.to === 'dana@harborlight.example');
  assert.match(welcome.text, /live within 1 hour/);
  // A later subscription event with the yearly price changes neither the plan nor the locked rate.
  await webhook.handler(signed('customer.subscription.updated', sub));
  assert.equal(acct.plan, 'core'); assert.equal(acct.locked_rate_cents, 15000); assert.equal(acct.trial_ends_at, null);
});

test('a session with someone else\'s metadata can\'t pass for a preview purchase', async () => {
  stripeImpl = async () => { const e = new Error('not found'); e.status = 404; throw e; };
  const s = { id: 'cs_x', mode: 'payment', payment_status: 'paid', customer: 'cus_x', payment_link: 'plink_someone_else', customer_details: { email: 'stranger@example.com', name: 'S' },
    consent: null, custom_fields: [], amount_total: 335000, metadata: { sunstead_preview: 'not-a-uuid', build: 'website_launch', plan: 'none' } };
  await webhook.handler(signed('checkout.session.completed', s));
  assert.equal(fake.rows('profiles').filter((x) => x.email === 'stranger@example.com').length, 0);
  assert.equal(fake.rows('unmatched_payments').length, 1);
});

/* ====================================================================== the owner's side */
const post = (token, body) => ({ httpMethod: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const adminDeps = { sendEmail: email.sendEmail, templates: email.templates };

test('owner: creating a preview returns the link, the bar code and the client\'s sentences; every change is logged', async () => {
  assert.equal((await adminClient.run(post('tok_own', { action: 'preview_create' }), adminDeps)).statusCode, 403, 'admins only');
  let r = await adminClient.run(post('tok_adm', { action: 'preview_create', business_name: '', email: 'nope', preview_url: 'http://x', build: 'one_pager_launch', plan: 'core' }), adminDeps);
  assert.equal(r.statusCode, 422);
  assert.deepEqual(Object.keys(out(r).fields).sort(), ['business_name', 'email', 'preview_url']);
  r = await adminClient.run(post('tok_adm', { action: 'preview_create', business_name: 'Ybor Barber Co.', first_name: 'Luis', email: 'luis@ybor.example', preview_url: 'https://ybor-preview.example/', build: 'website_launch', plan: 'front_desk', billing: 'month', extra_pages: 1, launch: 'ready' }), adminDeps);
  assert.equal(r.statusCode, 200);
  const made = out(r).preview;
  assert.match(made.token, previews.TOKEN);
  assert.equal(made.link, `https://sunsteadstudio.com/preview/?p=${made.token}`);
  assert.equal(made.snippet, `<script src="https://sunsteadstudio.com/preview-bar.js" data-preview="${made.token}" async></script>`);
  assert.equal(made.words.today, '$2,500 when you approve: $1,950 for your website, $200 for 1 extra page and $350 to set up your phone line.');
  assert.equal(made.created_by, 'admin@example.com');
  // Edit: rules that span fields are checked on the whole row.
  r = await adminClient.run(post('tok_adm', { action: 'preview_update', id: made.id, billing: 'year' }), adminDeps);
  assert.equal(r.statusCode, 422); assert.ok(out(r).fields.billing);
  r = await adminClient.run(post('tok_adm', { action: 'preview_update', id: made.id, plan: 'core', extra_pages: 0 }), adminDeps);
  assert.equal(out(r).preview.words.today, '$1,950 when you approve, for your website.');
  // An opened checkout was made from the old terms: editing reopens the preview.
  fake.rows('previews')[0].status = 'approved';
  r = await adminClient.run(post('tok_adm', { action: 'preview_update', id: made.id, launch: 'mockup' }), adminDeps);
  assert.equal(out(r).preview.status, 'open');
  // Withdraw, reopen, and a paid preview is a record.
  r = await adminClient.run(post('tok_adm', { action: 'preview_update', id: made.id, set: 'withdraw' }), adminDeps);
  assert.equal(out(r).preview.status, 'withdrawn');
  assert.equal((await preview.run(ev('GET', null, { query: { p: made.token } }), deps())).statusCode, 404, 'a withdrawn link stops working');
  r = await adminClient.run(post('tok_adm', { action: 'preview_update', id: made.id, set: 'reopen' }), adminDeps);
  assert.equal(out(r).preview.status, 'open');
  fake.rows('previews')[0].status = 'paid';
  assert.equal((await adminClient.run(post('tok_adm', { action: 'preview_update', id: made.id, set: 'withdraw' }), adminDeps)).statusCode, 409);
  const kinds = fake.rows('audit_log').map((a) => a.kind);
  for (const k of ['preview.created', 'preview.edited', 'preview.withdrawn', 'preview.reopened']) assert.ok(kinds.includes(k), k);
});

test('owner view: a paid client who is not live reads "Paid, not live yet", never "Free month"', () => {
  const now = new Date(T0);
  const base = { plan: 'core', plan_status: 'active', account_type: 'paid' };
  assert.equal(consoleLib.billingOf({ ...base, go_live_at: null, trial_ends_at: null }, [], now).label, 'Paid, not live yet');
  assert.equal(consoleLib.billingOf({ ...base, go_live_at: new Date(T0 - DAY).toISOString(), trial_ends_at: new Date(T0 + 29 * DAY).toISOString() }, [], now).label, 'Free month');
  assert.equal(consoleLib.billingOf({ ...base, go_live_at: new Date(T0 - 40 * DAY).toISOString(), trial_ends_at: new Date(T0 - 10 * DAY).toISOString() }, [], now).label, 'Paid up');
  assert.equal(consoleLib.billingOf({ ...base, plan: 'front_desk', go_live_at: new Date(T0).toISOString(), trial_ends_at: new Date(T0 + 30 * DAY).toISOString() }, [], now, { front_desk_status: 'ordered' }).label, 'Held until the line is live');
  assert.equal(consoleLib.billingOf({ ...base, plan: 'front_desk', go_live_at: new Date(T0).toISOString(), trial_ends_at: new Date(T0 + 30 * DAY).toISOString() }, [], now, { front_desk_status: 'live' }).label, 'Paid up', 'Front Desk never shows a free month');
  assert.equal(consoleLib.billingOf({ ...base, trial_ends_at: new Date(T0 + DAY).toISOString() }, [], now).label, 'Free month', 'before the migration: as before');
});

/* ====================================================================== the bar itself, and the database */
test('preview bar: no markup from strings, a checked token, https-only redirects, the footer credit', () => {
  const bar = read('preview-bar.js');
  assert.doesNotMatch(bar, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
  assert.match(bar, /\/\^\[a-f0-9\]\{32\}\$\/\.test\(token\)/);
  assert.match(bar, /\/\^https:\\\/\\\/\/\.test\(r\.data\.url\)/, 'only an https checkout address is followed');
  assert.match(bar, /attachShadow/);
  assert.match(bar, /Site by Sunstead Studio/);
  assert.match(bar, /Approve & launch/); assert.match(bar, /Request changes/);
  // Approve opens a step that shows what is due and how the plan renews, at one size, above the button that opens checkout.
  assert.match(bar, /class: 'due lead', text: w\.today/); assert.match(bar, /class: 'due', text: w\.renew/); assert.match(bar, /Continue to checkout/);
  assert.doesNotMatch(bar, /\$\d/, 'no price is typed into the bar: every figure comes from the catalog through the server');
  assert.match(bar, /prefers-reduced-motion/);
  assert.doesNotMatch(bar, /animation-timeline/);
});

test('a live client, end to end in Stripe events: the reminder once, the cancellation, the refund, then the confirmation', async () => {
  const pack = lib('email-pack.js');
  const ends = new Date(Date.now() + 3 * DAY).toISOString();
  const id = crypto.randomUUID();
  fake.rows('profiles').push({ id, email: 'sam@bayside.example', business_name: 'Bayside Barber', owner_first_name: 'Sam', plan: 'core', plan_status: 'active', account_type: 'paid', is_admin: false,
    locked_rate_cents: 15000, billing_interval: 'month', domain: 'bayside.example', domain_hold: 'client_owned', stripe_customer_id: 'cus_live', stripe_subscription_id: 'sub_live',
    go_live_at: new Date(Date.now() - 27 * DAY).toISOString(), trial_ends_at: ends, next_billing_date: ends, cancelled_at: null, cancel_effective_at: null,
    build_type: 'one-pager', build_fee_cents: 95000, build_fee_paid_at: new Date(Date.now() - 40 * DAY).toISOString(), files_only: false });
  const sub = { id: 'sub_live', status: 'trialing', customer: 'cus_live', trial_end: Math.floor(Date.parse(ends) / 1000), current_period_end: Math.floor(Date.parse(ends) / 1000), items: { data: [{ quantity: 1, price: { id: 'price_test_core', unit_amount: 15000, recurring: { interval: 'month' } } }] } };
  stripeImpl = async (m) => { if (m === 'GET') return sub; return {}; };
  sent = [];
  const mine = () => sent.filter((m) => m.to === 'sam@bayside.example');
  // Three days before the first charge, Stripe says so: the approved reminder goes, with the date on record.
  await webhook.handler(signed('customer.subscription.trial_will_end', sub));
  assert.equal(mine().length, 1);
  assert.ok(mine()[0].text.includes(pack.day(ends))); assert.match(mine()[0].text, /\$150\/mo/);
  assert.equal(stripeCalls.filter((c) => c[0] === 'POST').length, 0, 'a live client\'s charge date is never moved');
  // Stripe sends the event again under a new id: nothing more goes.
  await webhook.handler(signed('customer.subscription.trial_will_end', sub));
  assert.equal(mine().length, 1);
  // They cancel in the free month: the owner hears, and the client's confirmation waits for the refund.
  const gone = { ...sub, status: 'canceled', canceled_at: Math.floor(Date.now() / 1000), ended_at: Math.floor(Date.now() / 1000) };
  await webhook.handler(signed('customer.subscription.deleted', gone));
  const acct = fake.rows('profiles').find((x) => x.id === id);
  assert.equal(acct.plan_status, 'inactive'); assert.ok(acct.cancelled_at);
  assert.ok(sent.find((m) => m.to === email.OWNER && /^Cancelled: Bayside Barber/.test(m.subject)));
  assert.equal(mine().length, 1);
  assert.equal(fake.rows('email_sends').find((r) => r.template === 'F5B').status, 'held');
  // The owner refunds the build fee in Stripe: the confirmation goes by itself, stating the refund.
  await webhook.handler(signed('charge.refunded', { id: 'ch_1', object: 'charge', customer: 'cus_live', amount_refunded: 95000, created: Math.floor(Date.now() / 1000) }));
  assert.equal(mine().length, 2);
  assert.match(mine()[1].text, /\$950/);
  assert.doesNotMatch(mine()[1].text, /\{[a-z_]+\}|undefined|null/);
  assert.equal(fake.rows('email_sends').find((r) => r.template === 'F5B').status, 'sent');
  // A second refund event for the same charge sends nothing more.
  await webhook.handler(signed('charge.refunded', { id: 'ch_1', object: 'charge', customer: 'cus_live', amount_refunded: 95000, created: Math.floor(Date.now() / 1000) }));
  assert.equal(mine().length, 2);
});

test('migration: new tables sit behind row level security, the profile guard is an allowlist, schema.sql is in sync', () => {
  const mig = read('supabase/migration-finish-dec13.sql');
  const schema = read('supabase/schema.sql');
  for (const t of ['previews', 'rate_events', 'ip_blocks', 'email_sends']) assert.match(mig, new RegExp(`alter table public\\.${t} enable row level security`));
  assert.match(mig, /unique \(template, event_key\)/, 'one send per event is the database\'s promise, not only the code\'s');
  for (const c of ['build_fee_cents', 'build_fee_paid_at', 'domain_hold', 'cancelled_at', 'cancel_effective_at', 'files_only']) assert.match(mig, new RegExp(`add column if not exists ${c} `));
  assert.match(mig, /email_fact_columns_added/);
  assert.match(mig, /select public\.enforce_mfa_policies\(\);/);
  assert.match(mig, /editable text\[\] := array\['business_name', 'owner_first_name', 'phone', 'domain', 'updated_at'\]/);
  assert.match(mig, /\(to_jsonb\(new\) - editable\) is distinct from \(to_jsonb\(old\) - editable\)/);
  assert.match(mig, /add column if not exists go_live_at timestamptz/);
  // The backfill never touches a charge date.
  const backfill = mig.slice(mig.indexOf('-- 6. Clients who were already live'), mig.indexOf('-- Check: what the migration left'));
  assert.doesNotMatch(backfill, /set\s+trial_ends_at/);
  assert.match(mig, /paid_plans_without_go_live_date/);
  assert.match(mig, /delete from public\.rate_events where at < now\(\) - interval '30 days'/);
  assert.ok(schema.includes(mig.slice(mig.indexOf('-- 1. profiles: the go-live moment'))), 'schema.sql carries the same statements');
});

test('the daily guard is scheduled, and the webhook listens for the trial-ending event', () => {
  assert.match(read('netlify.toml'), /\[functions\."billing-guard-run"\]\s*\n\s*schedule = "37 9 \* \* \*"/);
  assert.match(read('netlify/functions/stripe-webhook.js'), /'customer\.subscription\.trial_will_end'/);
  assert.ok(fs.existsSync(path.join(ROOT, 'netlify/functions/billing-guard-run.js')));
});
