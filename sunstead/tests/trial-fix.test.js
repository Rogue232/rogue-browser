// Stripe webhook — products are recognised by the Payment Link used or the subscription's Price (IDs in
// netlify/lib/stripe-ids.js), never by the amount. A free first month (checkout total $0) activates the
// right plan at the right locked rate and records the trial end.
// Drives the real handler with correctly signed events; Stripe, Supabase and email are mocked.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const lib = (f) => require(path.join(__dirname, '..', 'netlify', 'lib', f));

const stripe = lib('stripe.js'), sb = lib('supabase.js'), email = lib('email.js');
let subs, profiles, tables, sent, stripeCalls, lineItems;
// Test IDs stand in for the real ones filled in after Stripe setup.
const IDS = lib('stripe-ids.js');
for (const k of Object.keys(IDS)) Object.assign(IDS[k], { linkId: 'plink_test_' + k, priceId: 'price_test_' + k, url: IDS[k].url || 'https://buy.stripe.com/test_' + k });
// Fixture prices: each test subscription carries the Price ID of the product it stands for.
const PRICE = { 7500: 'price_test_upkeep', 13000: 'price_test_core', 15000: 'price_test_upkeep_large', 39900: 'price_test_managed', 19900: 'price_test_portal_management' };
stripe.stripeRequest = async (method, p) => {
  stripeCalls.push(method + ' ' + p);
  const id = p.split('/')[1];
  if (method === 'GET' && p.startsWith('checkout/sessions/')) {
    const sid = p.split('/')[2];
    if (lineItems[sid]) return { data: [{ price: { id: lineItems[sid] } }] };
    const e = new Error('not found'); e.status = 404; throw e;
  }
  if (method === 'GET' && subs[id]) return subs[id];
  if (method === 'DELETE') return {};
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
  if (method === 'DELETE') { tables[table] = rows.filter((r) => !query.includes(encodeURIComponent(r.id))); return []; }
  if (method === 'GET' && table === 'profiles') {
    const m = query.match(/(?:^|&)(stripe_subscription_id|stripe_customer_id|portal_addon_subscription_id)=eq\.([^&]+)/);
    return Object.values(profiles).filter((pr) => m && pr[m[1]] === decodeURIComponent(m[2]));
  }
  return [];
};
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_only';
process.env.STRIPE_SECRET_KEY = 'sk_test_only';
const webhook = require(path.join(__dirname, '..', 'netlify', 'functions', 'stripe-webhook.js'));

const T0 = Date.UTC(2026, 10, 17) / 1000;           // Nov 17 2026
const TRIAL_END = T0 + 30 * 86400;                  // Dec 17 2026
function signed(type, object, id = 'evt_' + crypto.randomBytes(6).toString('hex')) {
  const body = JSON.stringify({ id, type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex');
  return { httpMethod: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body };
}
const sub = (id, cents, extra = {}) => Object.assign({ id, status: 'active', customer: 'cus_1', current_period_end: T0 + 30 * 86400, items: { data: [{ quantity: 1, price: { id: PRICE[cents] || 'price_not_sunstead', unit_amount: cents } }] } }, extra);
const session = (extra) => Object.assign({ id: 'cs_' + crypto.randomBytes(4).toString('hex'), mode: 'subscription', payment_status: 'paid', client_reference_id: 'acct1', customer: 'cus_1', customer_details: { email: 'owner@cafe.test' } }, extra);

beforeEach(() => {
  subs = {}; sent = []; stripeCalls = []; lineItems = {}; tables = { stripe_events: [], unmatched_payments: [] };
  profiles = { acct1: { id: 'acct1', email: 'owner@cafe.test', owner_first_name: 'Pat', plan: null, plan_status: 'none', account_type: 'paid', stripe_subscription_id: null, trial_ends_at: null } };
});

test('free first month: $0 checkout activates Upkeep at $75 and records when the trial ends', async () => {
  subs.sub_trial = sub('sub_trial', 7500, { status: 'trialing', trial_end: TRIAL_END, current_period_end: TRIAL_END });
  const r = await webhook.handler(signed('checkout.session.completed', session({ subscription: 'sub_trial', payment_status: 'no_payment_required', amount_subtotal: 0, amount_total: 0 })));
  assert.equal(r.statusCode, 200);
  const p = profiles.acct1;
  assert.equal(p.plan, 'upkeep');
  assert.equal(p.plan_status, 'active');
  assert.equal(p.locked_rate_cents, 7500, 'locked rate is the real monthly price, not the $0 first charge');
  assert.equal(p.trial_ends_at, '2026-12-17T00:00:00.000Z');
  assert.equal(p.next_billing_date, '2026-12-17');
  assert.equal(p.stripe_subscription_id, 'sub_trial');
  assert.equal(tables.unmatched_payments.length, 0, 'not filed as an unmatched payment');
  assert.equal(sent.length, 1); assert.match(sent[0].subject + sent[0].text, /Lead Catch/, 'a grandfathered key is shown as Lead Catch (no stale plan names)');
});

test('each plan is recognised from its subscription price during a trial', async () => {
  for (const [cents, key] of [[7500, 'upkeep'], [15000, 'upkeep_large'], [39900, 'managed']]) {
    profiles.acct1.plan = null; profiles.acct1.plan_status = 'none'; profiles.acct1.stripe_subscription_id = null;
    subs['sub_' + key] = sub('sub_' + key, cents, { status: 'trialing', trial_end: TRIAL_END });
    await webhook.handler(signed('checkout.session.completed', session({ subscription: 'sub_' + key, payment_status: 'no_payment_required', amount_subtotal: 0 })));
    assert.equal(profiles.acct1.plan, key);
    assert.equal(profiles.acct1.locked_rate_cents, cents);
  }
});

test('ordinary paid checkout (no trial) behaves exactly as before', async () => {
  subs.sub_paid = sub('sub_paid', 15000);
  await webhook.handler(signed('checkout.session.completed', session({ subscription: 'sub_paid', amount_subtotal: 15000, amount_total: 15000 })));
  assert.equal(profiles.acct1.plan, 'upkeep_large');
  assert.equal(profiles.acct1.locked_rate_cents, 15000);
  assert.equal(profiles.acct1.trial_ends_at, null);
  assert.equal(profiles.acct1.next_billing_date, '2026-12-17');
});

test('one-time builds: the $150 Dec 1 launch fee is recognised by its payment link, with no extra Stripe lookups', async () => {
  await webhook.handler(signed('checkout.session.completed', session({ mode: 'payment', payment_link: 'plink_test_preview_build', amount_subtotal: 15000, amount_total: 15000 })));
  assert.equal(profiles.acct1.build, 'preview_build');
  assert.equal(profiles.acct1.plan, null);
  assert.equal('trial_ends_at' in profiles.acct1 && profiles.acct1.trial_ends_at, null);
  assert.deepEqual(stripeCalls, []);
});

test('a subscription price that is not a Sunstead plan is still filed as unmatched, with the real price', async () => {
  subs.sub_odd = sub('sub_odd', 9900, { status: 'trialing', trial_end: TRIAL_END });
  await webhook.handler(signed('checkout.session.completed', session({ subscription: 'sub_odd', payment_status: 'no_payment_required', amount_subtotal: 0 })));
  assert.equal(profiles.acct1.plan_status, 'none');
  assert.equal(tables.unmatched_payments.length, 1);
  assert.equal(tables.unmatched_payments[0].amount_cents, 9900);
  assert.equal(tables.unmatched_payments[0].payload.price_id, 'price_not_sunstead', 'the IDs are kept so the owner can link it later');
  assert.equal(sent.length, 1, 'owner told about the unmatched payment');
});

test('an amount alone never identifies anything: $150 on a price we do not know is unmatched, not Priority', async () => {
  subs.sub_150 = sub('sub_150', 15000);
  subs.sub_150.items.data[0].price.id = 'price_someone_elses_150';
  await webhook.handler(signed('checkout.session.completed', session({ subscription: 'sub_150', amount_subtotal: 15000, amount_total: 15000 })));
  assert.equal(profiles.acct1.plan, null);
  assert.equal(tables.unmatched_payments.length, 1);
  await webhook.handler(signed('checkout.session.completed', session({ mode: 'payment', payment_link: 'plink_unknown', amount_subtotal: 15000, amount_total: 15000 })));
  assert.equal(profiles.acct1.build, undefined, 'a $150 one-time payment on an unknown link is not the Dec 1 launch fee');
  assert.equal(tables.unmatched_payments.length, 2);
});

test('Lead Catch (key core): activates from its payment link at $130, keeps the trial date, and sends no legacy welcome', async () => {
  subs.sub_core = sub('sub_core', 13000, { status: 'trialing', trial_end: TRIAL_END, current_period_end: TRIAL_END });
  await webhook.handler(signed('checkout.session.completed', session({ subscription: 'sub_core', payment_link: 'plink_test_core', payment_status: 'no_payment_required', amount_subtotal: 0 })));
  const p = profiles.acct1;
  assert.equal(p.plan, 'core'); assert.equal(p.plan_status, 'active');
  assert.equal(p.locked_rate_cents, 13000);
  assert.equal(p.trial_ends_at, '2026-12-17T00:00:00.000Z');
  assert.equal(sent.length, 0, 'new Lead Catch clients hear from us at go-live, not from the legacy "plan is active" email');
});

test('launch fees: $250 and $500 builds by payment link; an extra page never replaces the build', async () => {
  await webhook.handler(signed('checkout.session.completed', session({ mode: 'payment', payment_link: 'plink_test_website_launch', amount_total: 50000 })));
  assert.equal(profiles.acct1.build, 'website_launch');
  assert.equal(profiles.acct1.stripe_customer_id, 'cus_1');
  await webhook.handler(signed('checkout.session.completed', session({ mode: 'payment', payment_link: 'plink_test_extra_page', amount_total: 20000 })));
  assert.equal(profiles.acct1.build, 'website_launch');
  assert.equal(tables.unmatched_payments.length, 0);
  profiles.acct1.build = null;
  await webhook.handler(signed('checkout.session.completed', session({ mode: 'payment', payment_link: 'plink_test_one_pager_launch', amount_total: 25000 })));
  assert.equal(profiles.acct1.build, 'one_pager_launch');
});

test('a one-time checkout without a known link falls back to the price it bought', async () => {
  const s = session({ mode: 'payment', amount_total: 50000 });
  lineItems[s.id] = 'price_test_website_launch';
  await webhook.handler(signed('checkout.session.completed', s));
  assert.equal(profiles.acct1.build, 'website_launch');
  assert.ok(stripeCalls.some((c) => c === `GET checkout/sessions/${s.id}/line_items`));
});

test('Lead Catch started by hand at go-live attaches to the client through their Stripe customer, once', async () => {
  Object.assign(profiles.acct1, { stripe_customer_id: 'cus_1', build: 'website_launch' });
  const live = sub('sub_golive', 13000, { status: 'trialing', trial_end: TRIAL_END, current_period_end: TRIAL_END });
  await webhook.handler(signed('customer.subscription.created', live));
  const p = profiles.acct1;
  assert.equal(p.plan, 'core'); assert.equal(p.plan_status, 'active');
  assert.equal(p.stripe_subscription_id, 'sub_golive');
  assert.equal(p.locked_rate_cents, 13000);
  assert.equal(p.trial_ends_at, '2026-12-17T00:00:00.000Z');
  // A second subscription for a client who already has an active plan is never attached (nothing cancelled).
  const other = sub('sub_second', 13000);
  await webhook.handler(signed('customer.subscription.created', other));
  assert.equal(p.stripe_subscription_id, 'sub_golive');
  assert.equal(stripeCalls.some((c) => c.startsWith('DELETE')), false);
});

test('grandfathered: a renewal on a price we do not recognise leaves the plan and the locked rate alone', async () => {
  Object.assign(profiles.acct1, { plan: 'upkeep', plan_status: 'active', locked_rate_cents: 7500, stripe_subscription_id: 'sub_gf' });
  const renewal = sub('sub_gf', 7500);
  renewal.items.data[0].price.id = 'price_old_unlisted';
  await webhook.handler(signed('customer.subscription.updated', renewal));
  assert.equal(profiles.acct1.plan, 'upkeep');
  assert.equal(profiles.acct1.locked_rate_cents, 7500);
  assert.equal(profiles.acct1.plan_status, 'active');
});

test('trial ending: subscription.updated to active clears the trial date; still trialing keeps it', async () => {
  Object.assign(profiles.acct1, { plan: 'upkeep', plan_status: 'active', locked_rate_cents: 7500, stripe_subscription_id: 'sub_t', trial_ends_at: '2026-12-17T00:00:00.000Z' });
  await webhook.handler(signed('customer.subscription.updated', sub('sub_t', 7500, { status: 'trialing', trial_end: TRIAL_END })));
  assert.equal(profiles.acct1.trial_ends_at, '2026-12-17T00:00:00.000Z');
  await webhook.handler(signed('customer.subscription.updated', sub('sub_t', 7500, { status: 'active', trial_end: TRIAL_END })));
  assert.equal(profiles.acct1.trial_ends_at, null);
  assert.equal(profiles.acct1.plan, 'upkeep'); assert.equal(profiles.acct1.locked_rate_cents, 7500);
});

test('if Stripe cannot be reached the event is released so Stripe retries it', async () => {
  const evt = signed('checkout.session.completed', session({ subscription: 'sub_missing', amount_subtotal: 0, payment_status: 'no_payment_required' }), 'evt_retry');
  const r = await webhook.handler(evt);
  assert.equal(r.statusCode, 500);
  assert.equal(tables.stripe_events.length, 0, 'event released');
  assert.equal(profiles.acct1.plan_status, 'none');
});

test('a forged event is rejected before anything happens', async () => {
  const evt = signed('checkout.session.completed', session({ subscription: 'x' }));
  // Replace the whole signature (changing one character could leave it unchanged 1 time in 16).
  evt.headers['stripe-signature'] = evt.headers['stripe-signature'].replace(/v1=[0-9a-f]+/, 'v1=' + '0'.repeat(64));
  assert.equal((await webhook.handler(evt)).statusCode, 400);
  assert.deepEqual(stripeCalls, []);
});
