// Unit tests for the pure server logic: signatures, product matching by Stripe ID, validation, status rules.
// Run with: node --test tests/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const lib = (f) => require(path.join(__dirname, '..', 'netlify', 'lib', f));

const { verifyStripeSignature } = lib('stripe.js');
const { identify, checkoutUrl, upgradeTargets, PLANS, BUILDS, QUOTED_BUILDS, EXTRAS, OFFERED_PLANS, OFFERED_BUILDS } = lib('catalog.js');
const { validateRequest, validateAttachments, canMoveStatus, canSubmit } = lib('validate.js');

function sign(body, secret, t) {
  const sig = crypto.createHmac('sha256', secret).update(`${t}.${body}`, 'utf8').digest('hex');
  return `t=${t},v1=${sig}`;
}

test('accepts a correctly signed Stripe event', () => {
  const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
  const now = 1_800_000_000;
  const evt = verifyStripeSignature(body, sign(body, 'whsec_test', now), 'whsec_test', 300, now);
  assert.equal(evt.id, 'evt_1');
});

test('rejects a wrong secret, a tampered body, and a stale timestamp', () => {
  const body = JSON.stringify({ id: 'evt_2' });
  const now = 1_800_000_000;
  assert.throws(() => verifyStripeSignature(body, sign(body, 'other', now), 'whsec_test', 300, now), /signature mismatch/);
  assert.throws(() => verifyStripeSignature(body + ' ', sign(body, 'whsec_test', now), 'whsec_test', 300, now), /signature mismatch/);
  assert.throws(() => verifyStripeSignature(body, sign(body, 'whsec_test', now - 3600), 'whsec_test', 300, now), /tolerance/);
  assert.throws(() => verifyStripeSignature(body, undefined, 'whsec_test', 300, now), /missing/);
});

// Test IDs stand in for the real ones Codsworth fills in after Stripe setup.
const IDS = lib('stripe-ids.js');
for (const k of Object.keys(IDS)) Object.assign(IDS[k], { linkId: 'plink_test_' + k, priceId: 'price_test_' + k, url: IDS[k].url || 'https://buy.stripe.com/test_' + k });

test('recognises each product by its payment link or its price — never by the amount', () => {
  assert.deepEqual(identify({ mode: 'subscription', paymentLinkId: 'plink_test_core' }), { kind: 'plan', key: 'core' });
  assert.deepEqual(identify({ mode: 'subscription', priceId: 'price_test_core' }), { kind: 'plan', key: 'core' });
  assert.deepEqual(identify({ mode: 'payment', paymentLinkId: 'plink_test_one_pager_launch' }), { kind: 'build', key: 'one_pager_launch' });
  assert.deepEqual(identify({ mode: 'payment', paymentLinkId: 'plink_test_website_launch' }), { kind: 'build', key: 'website_launch' });
  assert.deepEqual(identify({ mode: 'payment', priceId: 'price_test_extra_page' }), { kind: 'extra', key: 'extra_page' });
  // Grandfathered products still match by their own IDs.
  assert.deepEqual(identify({ mode: 'subscription', priceId: 'price_test_upkeep' }), { kind: 'plan', key: 'upkeep' });
  assert.deepEqual(identify({ mode: 'subscription', priceId: 'price_test_managed' }), { kind: 'plan', key: 'managed' });
  // $150 exists twice (Priority monthly, the Dec 1 launch fee one-time): different links, different prices.
  assert.deepEqual(identify({ mode: 'subscription', priceId: 'price_test_upkeep_large' }), { kind: 'plan', key: 'upkeep_large' });
  assert.deepEqual(identify({ mode: 'payment', paymentLinkId: 'plink_test_preview_build' }), { kind: 'build', key: 'preview_build' });
  // The link wins over the price, and the product must fit the checkout mode.
  assert.deepEqual(identify({ mode: 'subscription', paymentLinkId: 'plink_test_core', priceId: 'price_test_upkeep' }), { kind: 'plan', key: 'core' });
  assert.equal(identify({ mode: 'payment', paymentLinkId: 'plink_test_core' }), null, 'a subscription link never activates a one-time build');
  assert.equal(identify({ mode: 'subscription', priceId: 'price_test_website_launch' }), null);
  // Unknown or missing IDs never match; an amount is not an input at all.
  assert.equal(identify({ mode: 'subscription', priceId: 'price_someone_else' }), null);
  assert.equal(identify({ mode: 'payment' }), null);
  assert.equal(identify({ mode: 'subscription', amountCents: 13000 }), null);
  assert.equal(identify(), null);
  assert.equal(require(path.join(__dirname, '..', 'netlify', 'lib', 'catalog.js')).identifyCheckout, undefined, 'amount matching is gone');
});

test('a product whose IDs are blank is never matched', () => {
  const saved = { ...IDS.core };
  Object.assign(IDS.core, { linkId: '', priceId: '' });
  assert.equal(identify({ mode: 'subscription', paymentLinkId: '' }), null);
  assert.equal(identify({ mode: 'subscription', priceId: '' }), null);
  assert.equal(identify({ mode: 'subscription', paymentLinkId: 'plink_test_core' }), null);
  Object.assign(IDS.core, saved);
  // A product can carry several prices (for example a yearly price later).
  IDS.core.priceId = ['price_test_core', 'price_test_core_yearly'];
  assert.deepEqual(identify({ mode: 'subscription', priceId: 'price_test_core_yearly' }), { kind: 'plan', key: 'core' });
  IDS.core.priceId = 'price_test_core';
});

test('prices match the Dec 16 offer; legacy prices are kept for grandfathered clients', () => {
  assert.equal(PLANS.core.cents, 15000);
  assert.equal(PLANS.core.name, 'Lead Catch');
  assert.equal(PLANS.autopilot.cents, 25000, 'kept dark, not sold');
  assert.equal(PLANS.autopilot.offered, false); assert.equal(PLANS.autopilot.shown, false);
  assert.equal(PLANS.front_desk.cents, 55000);
  assert.equal(PLANS.core.freeMonth, true);
  assert.equal(PLANS.autopilot.freeMonth, true);
  assert.equal(PLANS.front_desk.freeMonth, false, 'Front Desk has no free month');
  assert.equal(EXTRAS.phone_setup.cents, 35000);
  assert.equal(PLANS.front_desk.setupKey, 'phone_setup');
  assert.equal(BUILDS.one_pager_launch.cents, 95000);
  assert.equal(BUILDS.website_launch.cents, 195000);
  assert.equal(EXTRAS.extra_page.cents, 20000);
  // The ladder: the website is the one-pager plus five extra pages, and no build price carries plan features.
  assert.equal(BUILDS.website_launch.cents, BUILDS.one_pager_launch.cents + 5 * EXTRAS.extra_page.cents, '$950 + 5 × $200 = $1,950');
  assert.equal(QUOTED_BUILDS.ambitious.quoted, true);
  assert.equal(QUOTED_BUILDS.ambitious.cents, undefined, 'the Ambitious Build has no fixed price');
  assert.equal(Object.keys(BUILDS).some((k) => /bundle|package/i.test(k)), false, 'no bundle or package build');
  assert.deepEqual(OFFERED_PLANS, ['core', 'front_desk']);
  assert.deepEqual(OFFERED_BUILDS, ['one_pager_launch', 'website_launch']);
  assert.equal(PLANS.upkeep.cents, 7500); assert.equal(PLANS.upkeep.legacy, true);
  assert.equal(PLANS.upkeep_large.cents, 15000);
  assert.equal(PLANS.managed.cents, 39900);
  assert.equal(BUILDS.preview_build.cents, 15000); assert.equal(BUILDS.preview_build.legacy, true);
  assert.equal(BUILDS.founding_five, undefined);
  assert.equal(PLANS.managed.link, 'https://buy.stripe.com/00w8wI0bF81Mdb592b9Zm09');
  assert.equal(BUILDS.preview_build.link, 'https://buy.stripe.com/7sYaEQ2jN5TEgnh0vF9Zm03');
});

test('a price change keeps the old links and prices recognised, and only the new link is ever handed out', () => {
  const saved = JSON.parse(JSON.stringify(IDS.one_pager_launch));
  IDS.one_pager_launch.url = '';
  IDS.one_pager_launch.linkId = '';
  IDS.one_pager_launch.priceId = '';
  IDS.one_pager_launch.retired = [{ url: 'https://buy.stripe.com/test_old_250', linkId: 'plink_old_250', priceId: 'price_old_250' }];
  assert.equal(BUILDS.one_pager_launch.link, '', 'no new link yet: checkout stays closed, never the old price');
  assert.deepEqual(identify({ mode: 'payment', paymentLinkId: 'plink_old_250' }), { kind: 'build', key: 'one_pager_launch' });
  assert.deepEqual(identify({ mode: 'payment', priceId: 'price_old_250' }), { kind: 'build', key: 'one_pager_launch' });
  // Codsworth fills in the new $950 link: it is the one handed out, and both generations still match.
  Object.assign(IDS.one_pager_launch, { url: 'https://buy.stripe.com/test_new_950', linkId: 'plink_new_950', priceId: 'price_new_950' });
  assert.equal(BUILDS.one_pager_launch.link, 'https://buy.stripe.com/test_new_950');
  assert.equal(BUILDS.one_pager_launch.linkId, 'plink_new_950');
  assert.deepEqual(identify({ mode: 'payment', paymentLinkId: 'plink_new_950' }), { kind: 'build', key: 'one_pager_launch' });
  assert.deepEqual(identify({ mode: 'payment', paymentLinkId: 'plink_old_250' }), { kind: 'build', key: 'one_pager_launch' });
  assert.equal(identify({ mode: 'subscription', paymentLinkId: 'plink_old_250' }), null, 'a retired one-time link never activates a plan');
  for (const k of Object.keys(saved)) IDS.one_pager_launch[k] = saved[k];
  if (!('retired' in saved)) delete IDS.one_pager_launch.retired;
});

test('the live config: every new price waits for its Stripe IDs, and every retired one is still recognised', () => {
  const real = require('node:fs').readFileSync(path.join(__dirname, '..', 'netlify', 'lib', 'stripe-ids.js'), 'utf8');
  const fresh = new Function('module', real + '; return module.exports;')({});
  for (const k of ['one_pager_launch', 'website_launch', 'extra_page']) {
    assert.ok(Array.isArray(fresh[k].retired) && fresh[k].retired.length, `${k} keeps its old IDs under retired`);
    for (const r of fresh[k].retired) assert.ok(/^plink_/.test(r.linkId) && /^price_/.test(r.priceId), `${k}: retired IDs are real IDs`);
    assert.ok(!fresh[k].retired.some((r) => r.url && r.url === fresh[k].url), `${k}: the old link is never the offered link`);
  }
  assert.ok(fresh.core.retired.length, 'the earlier price behind the Lead Catch key still matches');
});

test('every Stripe ID is read from the one config file', () => {
  IDS.website_launch.linkId = 'plink_changed';
  assert.equal(BUILDS.website_launch.linkId, 'plink_changed');
  assert.deepEqual(identify({ mode: 'payment', paymentLinkId: 'plink_changed' }), { kind: 'build', key: 'website_launch' });
  IDS.website_launch.linkId = 'plink_test_website_launch';
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'netlify', 'lib', 'catalog.js'), 'utf8');
  assert.equal(/buy\.stripe\.com|plink_[A-Za-z0-9]|price_[A-Za-z0-9]/.test(src), false, 'no Stripe IDs or links hardcoded in catalog.js');
});

test('payment links carry the account id and email', () => {
  const u = new URL(checkoutUrl(PLANS.upkeep.link, { accountId: 'abc-123', email: 'pat@example.com' }));
  assert.equal(u.searchParams.get('client_reference_id'), 'abc-123');
  assert.equal(u.searchParams.get('prefilled_email'), 'pat@example.com');
  assert.equal(u.origin + u.pathname, PLANS.upkeep.link);
});

test('upgrades only offer offered plans; grandfathered clients keep their plan', () => {
  assert.deepEqual(upgradeTargets(null).map((p) => p.key), ['core', 'front_desk']);
  assert.deepEqual(upgradeTargets('upkeep'), []);
  assert.deepEqual(upgradeTargets('upkeep_large'), []);
  assert.deepEqual(upgradeTargets('managed'), []);
  assert.deepEqual(upgradeTargets('core').map((p) => p.key), ['front_desk']);
  assert.deepEqual(upgradeTargets('autopilot'), [], 'an account still carrying the retired key is changed by email, never by a button');
  assert.deepEqual(upgradeTargets('front_desk'), []);
});

test('request validation says what to fix', () => {
  const bad = validateRequest('pricing_change', { item: '', new_price: '' });
  assert.equal(bad.ok, false);
  assert.match(bad.errors.item, /Please add/);
  assert.match(bad.errors.new_price, /Please add/);
  const good = validateRequest('pricing_change', { item: 'Lunch combo', old_price: '$12', new_price: '$13' });
  assert.equal(good.ok, true);
  assert.equal(good.title, 'Price change: Lunch combo');
  assert.equal(validateRequest('nope', {}).ok, false);
  assert.equal(validateRequest('product_change', { action: 'Destroy', product: 'x', details: 'y' }).ok, false);
});

test('attachments must be in the client\'s own folder', () => {
  assert.equal(validateAttachments(['u1/file.jpg'], 'u1').ok, true);
  assert.equal(validateAttachments(['u2/file.jpg'], 'u1').ok, false);
  assert.equal(validateAttachments(['u1/../u2/file.jpg'], 'u1').ok, false);
  assert.equal(validateAttachments(['u1/a', 'u1/b', 'u1/c', 'u1/d'], 'u1').ok, false);
});

test('status moves forward and back, never to the same status', () => {
  assert.equal(canMoveStatus('submitted', 'in_progress'), true);
  assert.equal(canMoveStatus('in_progress', 'done'), true);
  assert.equal(canMoveStatus('done', 'in_progress'), true);
  assert.equal(canMoveStatus('done', 'done'), false);
  assert.equal(canMoveStatus('submitted', 'archived'), false);
});

test('only active plans can submit requests', () => {
  assert.equal(canSubmit({ plan_status: 'none', plan: null }), false);
  assert.equal(canSubmit({ plan_status: 'pending', plan: 'upkeep' }), false);
  assert.equal(canSubmit({ plan_status: 'inactive', plan: 'upkeep' }), false);
  assert.equal(canSubmit({ plan_status: 'active', plan: 'upkeep' }), true);
  assert.equal(canSubmit(null), false);
});

test('analytics auto-provision: only an active plan with a domain and no existing site', () => {
  const { shouldProvisionAnalytics } = lib('analytics.js');
  const active = { plan: 'upkeep', plan_status: 'active' };
  assert.equal(shouldProvisionAnalytics(active, null, 'example.com'), 'example.com');
  assert.equal(shouldProvisionAnalytics(active, { id: 's1' }, 'example.com'), null, 'already on');
  assert.equal(shouldProvisionAnalytics({ plan: 'upkeep', plan_status: 'inactive' }, null, 'example.com'), null);
  assert.equal(shouldProvisionAnalytics({ plan: null, plan_status: 'active' }, null, 'example.com'), null);
  assert.equal(shouldProvisionAnalytics(active, null, null), null, 'no domain on file yet');
  assert.equal(shouldProvisionAnalytics(null, null, 'example.com'), null);
});

test('Dec 6 lineup: Autopilot, Front Desk and the phone setup are recognised by their own IDs', () => {
  assert.deepEqual(identify({ mode: 'subscription', priceId: 'price_test_autopilot' }), { kind: 'plan', key: 'autopilot' });
  assert.deepEqual(identify({ mode: 'subscription', paymentLinkId: 'plink_test_front_desk' }), { kind: 'plan', key: 'front_desk' });
  // The phone setup is a one-time extra: it never activates a plan and never replaces the build.
  assert.deepEqual(identify({ mode: 'payment', priceId: 'price_test_phone_setup' }), { kind: 'extra', key: 'phone_setup' });
  assert.equal(identify({ mode: 'subscription', priceId: 'price_test_phone_setup' }), null);
  assert.equal(identify({ mode: 'payment', priceId: 'price_test_front_desk' }), null, 'a plan price never matches a one-time checkout');
});

test('the browser and admin mirrors carry the same prices and order as the catalog', () => {
  const planCore = require(path.join(__dirname, '..', 'portal', 'lib', 'plan-core.js'));
  const { PLAN_ORDER, OFFERED_PLANS } = lib('catalog.js');
  assert.deepEqual(planCore.PLAN_ORDER, PLAN_ORDER);
  assert.deepEqual(PLAN_ORDER, OFFERED_PLANS, 'the ladder is the plans with a checkout today');
  for (const k of ['core', 'front_desk']) {
    assert.equal(planCore.hasFeature(k, 'small_updates'), true, k + ' includes the small monthly updates');
    assert.equal(planCore.PLAN_CENTS[k], PLANS[k].cents, k + ' price matches the catalog');
  }
  assert.equal(planCore.hasFeature('core', 'instant_reply'), false);
  assert.equal(planCore.hasFeature('autopilot', 'instant_reply'), true);
  assert.equal(planCore.hasFeature('front_desk', 'instant_reply'), false, 'Front Desk is Lead Catch plus call answering: no follow-up emails (Dec 16)');
  assert.equal(planCore.hasFeature('autopilot', 'calls'), false);
  assert.equal(planCore.hasFeature('front_desk', 'calls'), true);
  const fs = require('node:fs');
  const app = fs.readFileSync(path.join(__dirname, '..', 'portal', 'app.js'), 'utf8');
  const admin = fs.readFileSync(path.join(__dirname, '..', 'portal', 'lib', 'admin-core.js'), 'utf8');
  // The browser copies are generated from the catalog (site-src/offer-sync.mjs); tests/offer.test.js checks they are
  // current. Here: each carries the block, and nothing outside it types a plan price.
  for (const src of [app, admin]) {
    assert.match(src, /offer:start \(generated from netlify\/lib\/catalog\.js/);
    for (const k of OFFERED_PLANS) assert.ok(src.includes(`"key":"${k}","name":"${PLANS[k].name}","cents":${PLANS[k].cents}`), `the generated offer carries ${k}`);
  }
});

test('no stale tier names, prices or perks in the portal and admin', () => {
  const fs = require('node:fs');
  const files = ['app.js', 'lib/admin-core.js', 'lib/plan-core.js', 'client.js', 'admin.js', 'admin-clients.js', 'admin-requests.js', 'admin-exceptions.js']
    .concat(fs.readdirSync(path.join(__dirname, '..', 'portal', 'views')).map((f) => 'views/' + f))
    .map((f) => path.join(__dirname, '..', 'portal', f)).filter((f) => fs.existsSync(f));
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const rel = path.relative(path.join(__dirname, '..'), f);
    assert.doesNotMatch(src, /\$(75|130|399)\b|\b(7500|13000|39900)\b/, `${rel} carries an old price`);
    assert.doesNotMatch(src, /'(Upkeep|Priority|Managed)'|Quarterly section refresh|Same-day urgent|Unlimited changes/, `${rel} carries an old tier name or perk`);
    assert.doesNotMatch(src, /chat assistant/i, `${rel} promises a chat assistant`);
  }
});

test('the chat assistant is cut everywhere it was promised (Nick, Dec 7, 2026)', () => {
  const fs = require('node:fs');
  const root = path.join(__dirname, '..');
  const files = ['site-src/pages.mjs', 'site-src/lib.mjs', 'netlify/lib/catalog.js', 'scripts/demo-line/agent.mjs', 'plans/index.html', 'index.html', 'faq/index.html'];
  for (const rel of files) {
    const f = path.join(root, rel);
    if (!fs.existsSync(f)) continue;
    assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /chat assistant|chatbot/i, `${rel} still promises a chat assistant`);
  }
});
