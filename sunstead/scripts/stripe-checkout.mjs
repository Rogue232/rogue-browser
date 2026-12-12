#!/usr/bin/env node
// Sets up the public checkout in Stripe (Dec 12, 2026) to match https://sunsteadstudio.com/plans/,
// then writes every ID into netlify/lib/stripe-ids.js. Safe to run again: prices are found by their
// lookup_key and links by metadata.sunstead_key, so nothing is created twice.
//
//   node scripts/stripe-checkout.mjs --dry-run       print the plan, call nothing
//   node scripts/stripe-checkout.mjs                 create what's missing, write stripe-ids.js
//   node scripts/stripe-checkout.mjs --deactivate-old  also switch off the retired $250/$500/$100/$130 links
//
// The key: STRIPE_SECRET_KEY from the environment (never printed, never written anywhere).
// Nothing here charges anyone. Payment Links only take money when a buyer completes one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://sunsteadstudio.com';
const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const FRONT_DESK_HOLD_DAYS = 60; // Front Desk's $550 waits until the owner marks the line live (that ends the trial)

// One price per thing sold. Amounts in cents; the lookup_key makes re-runs find the same price.
const PRICES = {
  one_pager_launch: { product: 'One-pager build', amount: 95000, lookup: 'sunstead_2026_12_one_pager' },
  website_launch:   { product: 'Website build (up to 6 pages)', amount: 195000, lookup: 'sunstead_2026_12_website' },
  one_pager_files:  { product: 'One-pager, design and files only', amount: 195000, lookup: 'sunstead_2026_12_one_pager_files' },
  website_files:    { product: 'Website, design and files only', amount: 335000, lookup: 'sunstead_2026_12_website_files' },
  extra_page:       { product: 'Extra page', amount: 20000, lookup: 'sunstead_2026_12_extra_page' },
  phone_setup:      { product: 'Front Desk phone setup', amount: 35000, lookup: 'sunstead_2026_12_phone_setup' },
  core:             { product: 'Core plan', amount: 15000, lookup: 'sunstead_2026_12_core', monthly: true },
  autopilot:        { product: 'Autopilot plan', amount: 25000, lookup: 'sunstead_2026_12_autopilot', monthly: true },
  front_desk:       { product: 'Front Desk plan', amount: 55000, lookup: 'sunstead_2026_12_front_desk', monthly: true },
};

// The links (catalog.js BUNDLES + the extra page). items: price keys; trial: days before the plan bills.
const LINKS = {
  one_pager_core:       { items: ['one_pager_launch', 'core'], trial: 30, done: '/welcome/' },
  one_pager_autopilot:  { items: ['one_pager_launch', 'autopilot'], trial: 30, done: '/welcome/' },
  one_pager_front_desk: { items: ['one_pager_launch', 'phone_setup', 'front_desk'], trial: FRONT_DESK_HOLD_DAYS, done: '/welcome/front-desk/' },
  website_core:         { items: ['website_launch', 'core'], trial: 30, done: '/welcome/' },
  website_autopilot:    { items: ['website_launch', 'autopilot'], trial: 30, done: '/welcome/' },
  website_front_desk:   { items: ['website_launch', 'phone_setup', 'front_desk'], trial: FRONT_DESK_HOLD_DAYS, done: '/welcome/front-desk/' },
  one_pager_files:      { items: ['one_pager_files'], done: '/welcome/files/' },
  website_files:        { items: ['website_files'], done: '/welcome/files/' },
  extra_page:           { items: ['extra_page'], quantity: true, message: 'Payment received. Nick adds your page to your site and emails you when it’s live. Your receipt comes from Stripe.' },
};

// The retired links: switched off only with --deactivate-old. Grandfathered subscriptions keep running.
const OLD_LINKS = ['plink_1UiNdZ2OAFCAfHDMpL36bxQw', 'plink_1UiNfS2OAFCAfHDMIXibTYvx', 'plink_1UiNhU2OAFCAfHDMOwaFGJOM', 'plink_1UiNil2OAFCAfHDMFMHH4ECO'];

const TERMS_TEXT = `I agree to the [Terms of Service](${SITE}/terms.html) and [Privacy Policy](${SITE}/privacy.html).`;

function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}
async function stripe(method, p, params) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('STRIPE_SECRET_KEY is not set');
  const q = params ? form(params).toString() : '';
  const url = `https://api.stripe.com/v1/${p}${method === 'GET' && q ? `?${q}` : ''}`;
  const res = await fetch(url, { method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: method === 'GET' ? undefined : q });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status}: ${data.error && data.error.message}`);
  return data;
}

async function ensurePrice(key) {
  const spec = PRICES[key];
  const found = await stripe('GET', 'prices', { 'lookup_keys[]': spec.lookup, active: true, limit: 1 });
  if (found.data[0]) {
    const p = found.data[0];
    if (p.unit_amount !== spec.amount) throw new Error(`${spec.lookup} is ${p.unit_amount}, expected ${spec.amount}: fix it in Stripe first`);
    return p.id;
  }
  if (DRY) return `price_new_${key}`;
  const product = await stripe('POST', 'products', { name: spec.product, metadata: { sunstead_key: key } });
  const price = await stripe('POST', 'prices', {
    product: product.id, currency: 'usd', unit_amount: spec.amount, lookup_key: spec.lookup,
    recurring: spec.monthly ? { interval: 'month' } : undefined, metadata: { sunstead_key: key },
  });
  console.log(`created price ${spec.lookup} (${spec.product}, $${spec.amount / 100}${spec.monthly ? '/mo' : ''})`);
  return price.id;
}

async function existingLinks() {
  const out = {};
  let starting;
  for (;;) {
    const page = await stripe('GET', 'payment_links', { limit: 100, active: true, starting_after: starting });
    for (const l of page.data) if (l.metadata && l.metadata.sunstead_key) out[l.metadata.sunstead_key] = l;
    if (!page.has_more) break;
    starting = page.data[page.data.length - 1].id;
  }
  return out;
}

function linkBody(key, spec, priceIds) {
  const body = {
    line_items: spec.items.map((k, i) => ({ price: priceIds[k], quantity: 1, adjustable_quantity: spec.quantity ? { enabled: true, minimum: 1, maximum: 20 } : undefined })),
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: TERMS_TEXT } },
    metadata: { sunstead_key: key },
    allow_promotion_codes: false,
    billing_address_collection: 'auto',
  };
  if (key !== 'extra_page') body.custom_fields = [{ key: 'business_name', label: { type: 'custom', custom: 'Business name' }, type: 'text' }];
  if (spec.done) body.after_completion = { type: 'redirect', redirect: { url: `${SITE}${spec.done}` } };
  else body.after_completion = { type: 'hosted_confirmation', hosted_confirmation: { custom_message: spec.message } };
  if (spec.trial) {
    body.subscription_data = { trial_period_days: spec.trial, metadata: { sunstead_key: key } };
    body.payment_method_collection = 'always';
  }
  return body;
}

function writeIds(found) {
  const file = path.join(ROOT, 'netlify', 'lib', 'stripe-ids.js');
  let src = fs.readFileSync(file, 'utf8');
  for (const [key, v] of Object.entries(found)) {
    const ids = Array.isArray(v.priceId) ? `[${v.priceId.map((x) => `'${x}'`).join(', ')}]` : `'${v.priceId}'`;
    const re = new RegExp(`(\\n  ${key}:\\s*\\{ )url: '[^']*', linkId: '[^']*', priceId: (?:'[^']*'|\\[[^\\]]*\\])`);
    if (!re.test(src)) throw new Error(`stripe-ids.js has no one-line entry for ${key}`);
    src = src.replace(re, `$1url: '${v.url || ''}', linkId: '${v.linkId || ''}', priceId: ${ids}`);
  }
  fs.writeFileSync(file, src);
}

const priceIds = {};
for (const k of Object.keys(PRICES)) priceIds[k] = await ensurePrice(k);
const have = DRY ? {} : await existingLinks();
const ids = {};
for (const [key, spec] of Object.entries(LINKS)) {
  let link = have[key];
  if (!link && !DRY) {
    link = await stripe('POST', 'payment_links', linkBody(key, spec, priceIds));
    console.log(`created link ${key}`);
  } else if (link) console.log(`link ${key} already there`);
  else console.log(`would create link ${key}: ${spec.items.map((k) => `${PRICES[k].product} $${PRICES[k].amount / 100}${PRICES[k].monthly ? '/mo' : ''}`).join(' + ')}${spec.trial ? `, plan bills after ${spec.trial} days` : ''}`);
  ids[key] = { url: link ? link.url : '', linkId: link ? link.id : '', priceId: spec.items.length === 1 ? priceIds[spec.items[0]] : spec.items.map((k) => priceIds[k]) };
}
// The plans, builds and phone setup are sold only inside the links above; their price IDs are filled so
// renewals, trial ends and billing-portal plan switches still match (url stays blank: no standalone link).
for (const k of ['core', 'autopilot', 'front_desk', 'phone_setup', 'one_pager_launch', 'website_launch']) ids[k] = { url: '', linkId: '', priceId: priceIds[k] };

if (DRY) { console.log('Dry run: nothing created, stripe-ids.js unchanged.'); process.exit(0); }
writeIds(ids);
console.log('stripe-ids.js written.');

if (args.has('--deactivate-old')) {
  for (const id of OLD_LINKS) {
    try { const l = await stripe('POST', `payment_links/${id}`, { active: false }); console.log(`deactivated ${id} (${l.active ? 'still active!' : 'off'})`); }
    catch (e) { console.log(`could not deactivate ${id}: ${e.message}`); }
  }
}
