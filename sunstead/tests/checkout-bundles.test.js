// The public checkout (Dec 12, 2026): one Payment Link per build and plan, plus the build-only links.
// Payment is the signup: a checkout from an email with no account creates the dashboard account and
// emails a one-time sign-in link. Purchases are matched by the Payment Link ID, never the amount.
// Drives the real webhook with signed events; Stripe, Supabase Auth, the database and email are mocked.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const lib = (f) => require(path.join(__dirname, '..', 'netlify', 'lib', f));

const stripe = lib('stripe.js'), sb = lib('supabase.js'), email = lib('email.js'), gotrue = lib('gotrue.js'), legal = lib('legal.js');
const IDS = lib('stripe-ids.js');
for (const k of Object.keys(IDS)) Object.assign(IDS[k], { linkId: 'plink_test_' + k, priceId: 'price_test_' + k, url: IDS[k].url || 'https://buy.stripe.com/test_' + k });
const catalog = lib('catalog.js');

let profiles, tables, sent, subs, generated, stripePosts;
stripe.stripeRequest = async (method, p, params) => {
  if (method === 'POST') { stripePosts.push([p, params]); return {}; }
  const id = p.split('/')[1];
  if (method === 'GET' && subs[id]) return subs[id];
  const e = new Error('not found'); e.status = 404; throw e;
};
email.sendEmail = async (m) => { sent.push(m); };
sb.getProfile = async (id) => profiles[id] || null;
sb.updateProfile = async (id, patch) => { Object.assign(profiles[id], patch); return profiles[id]; };
sb.db = async (method, p, opts = {}) => {
  const [table, query = ''] = p.split('?');
  const rows = tables[table] || (tables[table] = []);
  if (method === 'POST') {
    if (table === 'stripe_events' && rows.some((r) => r.id === opts.body.id)) { const e = new Error('dup'); e.status = 409; throw e; }
    rows.push(opts.body); return [];
  }
  if (method === 'DELETE') return [];
  if (method === 'GET' && table === 'profiles') {
    const byEmail = query.match(/email=ilike\.([^&]+)/);
    if (byEmail) return Object.values(profiles).filter((pr) => pr.email.toLowerCase() === decodeURIComponent(byEmail[1]).toLowerCase());
    const m = query.match(/(stripe_subscription_id|stripe_customer_id)=eq\.([^&]+)/);
    return Object.values(profiles).filter((pr) => m && pr[m[1]] === decodeURIComponent(m[2]));
  }
  return [];
};
// Supabase Auth: an invite creates the user, and the database trigger creates the profile ('free').
gotrue.adminGenerateLink = async (body) => {
  generated.push(body);
  const existing = Object.values(profiles).find((p) => p.email === body.email);
  if (body.type === 'invite') {
    if (existing) return { error: 'A user with this email address has already been registered', status: 422 };
    const id = 'new_' + crypto.randomBytes(3).toString('hex');
    profiles[id] = { id, email: body.email, business_name: body.data.business_name, owner_first_name: body.data.owner_first_name, account_type: 'free', plan: null, plan_status: 'none' };
    return { data: { id, email: body.email, action_link: 'https://auth.example.test/verify?token=invite-' + id } };
  }
  return { data: { id: existing && existing.id, action_link: 'https://auth.example.test/verify?token=magic' } };
};
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_only';
process.env.STRIPE_SECRET_KEY = 'sk_test_only';
process.env.SITE_URL = 'https://sunsteadstudio.com';
const webhook = require(path.join(__dirname, '..', 'netlify', 'functions', 'stripe-webhook.js'));

const T0 = Date.UTC(2026, 11, 12) / 1000;
function signed(type, object) {
  const body = JSON.stringify({ id: 'evt_' + crypto.randomBytes(6).toString('hex'), type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex');
  return { httpMethod: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body };
}
const planSub = (id, plan, extra = {}) => Object.assign({ id, status: 'trialing', customer: 'cus_new', trial_end: T0 + 30 * 86400, current_period_end: T0 + 30 * 86400,
  items: { data: [{ quantity: 1, price: { id: 'price_plan_' + plan, unit_amount: catalog.PLANS[plan].cents } }] } }, extra);
const session = (link, extra = {}) => Object.assign({
  id: 'cs_' + crypto.randomBytes(4).toString('hex'), mode: 'subscription', payment_status: 'paid', customer: 'cus_new', payment_link: 'plink_test_' + link,
  customer_details: { email: 'Owner@NewBiz.test', name: 'Robin Vega', phone: null }, consent: { terms_of_service: 'accepted' },
  custom_fields: [{ key: 'business_name', text: { value: 'Vega Roofing' } }], amount_total: 230000, created: T0,
}, extra);

beforeEach(() => {
  profiles = {}; tables = { stripe_events: [], unmatched_payments: [], consent_records: [] }; sent = []; subs = {}; generated = []; stripePosts = [];
});

test('catalog amounts: combined links, build-only links, extra page; the plans have their own links (Dec 13)', () => {
  const b = catalog.BUNDLES;
  assert.deepEqual(Object.keys(b).sort(), ['one_pager_core', 'one_pager_files', 'one_pager_front_desk', 'website_core', 'website_files', 'website_front_desk'],
    'no Autopilot and no Revenue Recovery order path (Dec 16 offer reset)');
  assert.equal(b.one_pager_core.cents, 95000);
  assert.equal(b.website_core.cents, 195000);
  assert.equal(b.one_pager_front_desk.cents, 95000 + 35000, 'Front Desk charges the build and the $350 setup at checkout');
  assert.equal(b.website_front_desk.cents, 195000 + 35000);
  assert.equal(b.one_pager_files.cents, 195000);
  assert.equal(b.website_files.cents, 335000);
  assert.equal(b.one_pager_files.mode, 'payment');
  assert.equal(b.one_pager_files.plan, null);
  assert.equal(catalog.EXTRAS.extra_page.cents, 20000);
  assert.equal(IDS.revenue_recovery, undefined, 'Revenue Recovery has no Stripe entry at all');
  for (const k of ['core', 'front_desk']) assert.equal(require(path.join(__dirname, '..', 'netlify', 'lib', 'stripe-ids.js'))[k] && /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9]+$/.test(IDS[k].url), true);
});

test('payment is the signup: a new buyer on Website + Front Desk gets an account, the build, the plan, consent and a sign-in link', async () => {
  subs.sub_fd = planSub('sub_fd', 'front_desk');
  const r = await webhook.handler(signed('checkout.session.completed', session('website_front_desk', { subscription: 'sub_fd' })));
  assert.equal(r.statusCode, 200);
  assert.equal(generated.length, 1);
  assert.equal(generated[0].type, 'invite');
  assert.equal(generated[0].email, 'owner@newbiz.test');
  assert.equal(generated[0].data.source, 'checkout');
  assert.equal(generated[0].data.business_name, 'Vega Roofing');
  assert.equal(generated[0].data.owner_first_name, 'Robin');
  const p = Object.values(profiles)[0];
  assert.equal(p.build, 'website_launch');
  assert.equal(p.plan, 'front_desk');
  assert.equal(p.plan_status, 'active');
  assert.equal(p.account_type, 'paid');
  assert.equal(p.locked_rate_cents, 55000);
  assert.equal(p.stripe_subscription_id, 'sub_fd');
  assert.equal(p.terms_version_accepted, legal.LEGAL.terms.version);
  assert.equal(p.privacy_version_accepted, legal.LEGAL.privacy.version);
  const rec = tables.consent_records[0];
  assert.equal(rec.surface, 'checkout');
  assert.equal(rec.business_id, p.id);
  assert.equal(rec.consent_text, legal.CONSENT_TEXT.checkout);
  assert.equal(tables.unmatched_payments.length, 0);
  const welcome = sent.find((m) => m.to === 'owner@newbiz.test');
  assert.ok(welcome, 'the buyer gets the sign-in email');
  assert.match(welcome.text, /token=invite-/);
  assert.match(welcome.text, /live within 1 hour/);
  assert.equal(welcome.subject, 'Your Sunstead sign-in link');
  assert.match(welcome.text, /26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559/);
  assert.doesNotMatch(welcome.text, /month of .* is free|30 days from today/, 'Front Desk has no free month');
  // A preview that launches now gets its next email at go-live (F4, with the real charge facts): no F1.
  assert.equal(sent.filter((m) => m.to === 'owner@newbiz.test').length, 1);
  assert.ok(sent.find((m) => /New checkout: Website \+ Front Desk for Vega Roofing/.test(m.subject)), 'the owner is told');
});

test('an email that already has an account: no second account; the purchase is added and a sign-in link sent', async () => {
  profiles.acct1 = { id: 'acct1', email: 'owner@newbiz.test', owner_first_name: 'Robin', business_name: 'Vega Roofing', account_type: 'free', plan: null, plan_status: 'none' };
  subs.sub_core = planSub('sub_core', 'core');
  await webhook.handler(signed('checkout.session.completed', session('one_pager_core', { subscription: 'sub_core', amount_total: 95000 })));
  assert.equal(Object.keys(profiles).length, 1);
  assert.deepEqual(generated.map((g) => g.type), ['magiclink']);
  assert.equal(profiles.acct1.build, 'one_pager_launch');
  assert.equal(profiles.acct1.plan, 'core');
  assert.equal(profiles.acct1.locked_rate_cents, 15000);
  assert.equal(profiles.acct1.trial_ends_at, new Date((T0 + 30 * 86400) * 1000).toISOString());
  const welcome = sent.find((m) => m.to === 'owner@newbiz.test');
  assert.match(welcome.text, /token=magic/);
  assert.doesNotMatch(welcome.text, /30 days from today|day 30/);
});

test('build-only (design and files only): the build, no plan, and an email that says so', async () => {
  await webhook.handler(signed('checkout.session.completed', session('website_files', { mode: 'payment', subscription: null, amount_total: 335000 })));
  const p = Object.values(profiles)[0];
  assert.equal(p.build, 'website_launch');
  assert.equal(p.plan, null);
  assert.equal(p.account_type, 'paid');
  const mine = sent.filter((m) => m.to === 'owner@newbiz.test');
  assert.equal(mine.length, 2, 'the sign-in link, then the approved build-only confirmation (B1)');
  assert.doesNotMatch(mine[0].text, /live within 1 hour/);
  assert.equal(mine[1].subject, 'Your build-only site is confirmed. What happens next');
  assert.match(mine[1].text, /Your build-only website is confirmed at \$3,350, paid in full\./);
  assert.match(mine[1].text, /What's not included: hosting, updates, lead alerts, and phone answering/);
  assert.equal(p.files_only, true);
  assert.equal(p.build_fee_cents, 335000);
});

test('matched by the Payment Link, never the amount: an unknown link with a familiar amount creates nothing', async () => {
  await webhook.handler(signed('checkout.session.completed', session('nope', { mode: 'payment', payment_link: 'plink_someone_else', amount_total: 195000 })));
  assert.equal(Object.keys(profiles).length, 0, 'no account from an unmatched payment');
  assert.equal(generated.length, 0);
  assert.equal(tables.unmatched_payments.length, 1);
});

test('a checkout without the Terms box ticked still applies the purchase but records no consent', async () => {
  subs.sub_ap = planSub('sub_ap', 'core');
  await webhook.handler(signed('checkout.session.completed', session('website_core', { subscription: 'sub_ap', consent: null })));
  const p = Object.values(profiles)[0];
  assert.equal(p.plan, 'core');
  assert.equal(tables.consent_records.length, 0);
  assert.equal(p.terms_version_accepted, undefined);
});

test('marking a Front Desk line live ends the trial in Stripe, so $550 starts that day', async () => {
  const adminClient = require(path.join(__dirname, '..', 'netlify', 'functions', 'admin-client.js'));
  profiles.fd = { id: 'fd', email: 'fd@example.test', plan: 'front_desk', plan_status: 'active', stripe_subscription_id: 'sub_fd' };
  subs.sub_fd = planSub('sub_fd', 'front_desk');
  let r = await adminClient.ACTIONS.front_desk({ business_id: 'fd', status: 'live' }, { email: 'owner@example.test' });
  assert.equal(r.status, 200);
  assert.equal(r.body.billing, 'started');
  assert.deepEqual(stripePosts, [['subscriptions/sub_fd', { trial_end: 'now', proration_behavior: 'none' }]]);
  assert.match(r.log.detail, /\$550 billing started today/);
  subs.sub_fd.status = 'active';
  r = await adminClient.ACTIONS.front_desk({ business_id: 'fd', status: 'live' }, { email: 'owner@example.test' });
  assert.equal(r.body.billing, 'already');
  assert.equal(stripePosts.length, 1, 'never touches a subscription that is already billing');
});

test('success pages: the wording the owner asked for, and accurate next steps for each link', () => {
  const fs = require('node:fs');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const launch = read('welcome/index.html'), fd = read('welcome/front-desk/index.html'), files = read('welcome/files/index.html');
  for (const pg of [launch, fd]) {
    // the dash and the unit are held to their words with non-breaking spaces: same wording
    assert.match(pg, /You’re in\. Your site is being launched\s— live within 1\shour\./);
    assert.match(pg, /Check your email for your sign-in link/);
    // our own pages carry the nationwide footer line, not a "Site by Sunstead Studio" credit (owner, Dec 15, 2026)
    assert.match(pg, /Based in Tampa Bay, building for businesses across the US\./);
    assert.doesNotMatch(pg, /Site by Sunstead Studio/);
  }
  assert.match(launch, /free month starts when your site goes live/);
  assert.match(launch, /first monthly charge lands about day 31/);
  assert.doesNotMatch(launch, /30 days from today/);
  assert.match(fd, /Front Desk has no free month: \$550 a month starts the day your line goes live/);
  assert.doesNotMatch(files, /being launched/);
  assert.match(files, /design and site files/);
  assert.match(launch, /noindex/);
});

test('separate links (Dec 13): a new buyer on the One-pager link gets an account and sign-in link; their Lead Catch link later adds the plan with no second welcome', async () => {
  const r = await webhook.handler(signed('checkout.session.completed', session('one_pager_launch', { mode: 'payment', amount_total: 95000 })));
  assert.equal(r.statusCode, 200);
  assert.deepEqual(generated.map((g) => g.type), ['invite']);
  const p = Object.values(profiles)[0];
  assert.equal(p.build, 'one_pager_launch');
  assert.equal(tables.unmatched_payments.length, 0);
  const welcome = sent.find((m) => m.to === 'owner@newbiz.test');
  assert.match(welcome.text, /Your payment went through/);
  assert.match(welcome.text, /live within 1 hour/);
  assert.doesNotMatch(welcome.text, /null|undefined/);
  assert.match(welcome.text, /token=invite-/);
  const before = sent.length;
  subs.sub_c = planSub('sub_c', 'core');
  await webhook.handler(signed('checkout.session.completed', session('core', { subscription: 'sub_c', payment_status: 'no_payment_required', amount_total: 0 })));
  assert.equal(Object.keys(profiles).length, 1, 'same email, same account');
  assert.equal(p.plan, 'core'); assert.equal(p.locked_rate_cents, 15000);
  assert.equal(sent.length, before, 'no second welcome');
});

test('separate links: a new buyer on the Lead Catch link alone gets an account, Lead Catch and the sign-in link', async () => {
  subs.sub_c2 = planSub('sub_c2', 'core');
  await webhook.handler(signed('checkout.session.completed', session('core', { subscription: 'sub_c2', payment_status: 'no_payment_required', amount_total: 0 })));
  const p = Object.values(profiles)[0];
  assert.equal(p.plan, 'core'); assert.equal(p.plan_status, 'active');
  const welcome = sent.find((m) => m.to === 'owner@newbiz.test');
  assert.equal(welcome.subject, 'Your Sunstead sign-in link');
  assert.match(welcome.text, /token=invite-/);
  // No charge date is promised here: it is set at go-live and stated in the site-live email.
  assert.doesNotMatch(welcome.text, /free|30 days|day 30/);
});
