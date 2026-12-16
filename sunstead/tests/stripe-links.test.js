// The live Payment Links (owner, Dec 13, 2026). Each link's ID must resolve to the product whose catalog
// price is what that link charges. The amounts below are what each Stripe checkout page showed when it
// was opened on Dec 13, 2026. Runs on the real stripe-ids.js (no test IDs swapped in).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const IDS = require(path.join(__dirname, '..', 'netlify', 'lib', 'stripe-ids.js'));
const catalog = require(path.join(__dirname, '..', 'netlify', 'lib', 'catalog.js'));

const LIVE = {
  one_pager_launch: { url: 'https://buy.stripe.com/aFafZa0bF4PA4Ez6U39Zm0l', charges: 95000 },
  website_launch:   { url: 'https://buy.stripe.com/6oU5kwcYr0zkef992b9Zm0m', charges: 195000 },
  extra_page:       { url: 'https://buy.stripe.com/8x2fZacYr4PA8UPguD9Zm0n', charges: 20000 },
  one_pager_files:  { url: 'https://buy.stripe.com/00wfZa3nRa9U5ID92b9Zm0o', charges: 195000 },
  website_files:    { url: 'https://buy.stripe.com/aFacMYaQjbdY3Av7Y79Zm0p', charges: 335000 },
  core:             { url: 'https://buy.stripe.com/00w5kw3nR1Doef92DN9Zm0q', charges: 15000 },
  front_desk:       { url: 'https://buy.stripe.com/cNi28kaQj81MgnhguD9Zm0s', charges: 55000 + 35000 },
};
const product = (k) => catalog.PLANS[k] || catalog.BUILDS[k] || catalog.EXTRAS[k] || catalog.BUNDLES[k];

test('every live link resolves, by its plink_ ID, to the product whose price it charges', () => {
  for (const [key, live] of Object.entries(LIVE)) {
    const p = product(key);
    assert.equal(p.link, live.url, `${key}: url`);
    assert.match(IDS[key].linkId, /^plink_1Um0/, `${key}: link ID`);
    const found = catalog.identify({ paymentLinkId: IDS[key].linkId });
    assert.equal(found && found.key, key, `${key}: identified by link ID`);
    const cents = key === 'front_desk' ? p.cents + catalog.EXTRAS.phone_setup.cents : p.cents;
    assert.equal(cents, live.charges, `${key}: catalog price matches what the link charges`);
  }
});

test('Autopilot is not sold (Dec 16 offer reset): no link is handed out; its old link is still recognised for a purchase in flight', () => {
  assert.equal(IDS.autopilot.url, '');
  assert.equal(catalog.PLANS.autopilot.link, '');
  assert.equal(catalog.PLANS.autopilot.offered, false);
  assert.equal(IDS.revenue_recovery, undefined, 'Revenue Recovery has no Stripe entry');
  for (const f of ['link', 'mode', 'linkIds', 'priceIds']) assert.equal(catalog.PLANS.revenue_recovery[f], undefined, `Revenue Recovery has no ${f}`);
  const old = IDS.autopilot.retired[0];
  assert.match(old.linkId, /^plink_/);
  const found = catalog.identify({ paymentLinkId: old.linkId });
  assert.equal(found && found.key, 'autopilot');
});

test('no live url points at a retired link, and no two products share a link', () => {
  const urls = Object.values(IDS).map((e) => e && e.url).filter(Boolean);
  assert.equal(new Set(urls).size, urls.length);
  const retired = Object.values(IDS).flatMap((e) => (e && e.retired) || []).map((r) => r.url).filter(Boolean);
  for (const u of retired) assert.equal(urls.includes(u), false);
});
