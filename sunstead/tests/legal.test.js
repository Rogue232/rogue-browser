// The legal rebuild (Dec 17, 2026): versioned documents and their fingerprints, the agreement log, the
// unpaid-invoice clock (pause at 14 days, the owner's item at 30), the owner's two cancel actions, the
// terms-change notice, the two PDFs and the ship check. No network: Supabase is an in-memory stand-in,
// email is captured, Stripe is a function in the test. Every account here is made up.
// Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeFakeDb } = require('./helpers/fake-db');

const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const fn = (f) => path.join(ROOT, 'netlify', 'functions', f);
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

process.env.STRIPE_SECRET_KEY = 'sk_test_only';
const fake = makeFakeDb({});
const sb = require(lib('supabase.js'));
sb.db = fake.db;
let users = {}, profiles = {};
sb.userFromToken = async (t) => users[t] || null;
sb.getProfile = async (id) => profiles[id] || null;
sb.updateProfile = async (id, patch) => { Object.assign(profiles[id], patch); return profiles[id]; };
const email = require(lib('email.js'));
let sent = [];
email.sendEmail = async (msg) => { sent.push(msg); return { id: `re_${sent.length}` }; };

const legal = require(lib('legal.js'));
const T = require(lib('legal-text.js'));
const agreements = require(lib('agreements.js'));
const dunning = require(lib('dunning.js'));
const legalNotice = require(lib('legal-notice.js'));
const legalPdf = require(lib('legal-pdf.js'));
const pack = require(lib('email-pack.js'));
const adminClient = require(fn('admin-client.js'));

const DAY = 86400000;
const NOW = Date.parse('2027-03-01T15:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const PAY = '11111111-1111-4111-8111-111111111111';   // a made-up paying client
const FD = '33333333-3333-4333-8333-333333333333';    // a made-up Front Desk client
const COMP = '44444444-4444-4444-8444-444444444444';  // a made-up complimentary account
const ADM = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  fake.reset(); sent = [];
  users = { tok_adm: { id: ADM } };
  const base = { plan_status: 'active', is_admin: false, account_type: 'paid', services_paused_at: null, services_paused_invoice: null, cancelled_at: null, cancel_effective_at: null };
  profiles = {
    [PAY]: { ...base, id: PAY, email: 'owner@example.com', business_name: 'Bayside Barber (test)', owner_first_name: 'Sam', plan: 'core', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', go_live_at: iso(NOW - 120 * DAY), trial_ends_at: iso(NOW - 90 * DAY) },
    [FD]: { ...base, id: FD, email: 'fd@example.com', business_name: 'Harbor Plumbing (test)', owner_first_name: 'Lee', plan: 'front_desk', stripe_customer_id: 'cus_2', stripe_subscription_id: 'sub_2', go_live_at: iso(NOW - 120 * DAY) },
    [COMP]: { ...base, id: COMP, email: 'comp@example.com', business_name: 'Gifted Welding (test)', owner_first_name: 'Ray', plan: 'core', account_type: 'comp' },
    [ADM]: { id: ADM, email: 'admin@example.com', plan: null, plan_status: 'none', is_admin: true },
  };
  fake.tables.profiles = Object.values(profiles);
});
const post = (body) => ({ httpMethod: 'POST', headers: { authorization: 'Bearer tok_adm' }, body: JSON.stringify(body) });
const out = (r) => JSON.parse(r.body);
const failed = (invoice, businessId, daysAgo, cents = 15000) => ({ stripe_event_id: `evt_${invoice}`, business_id: businessId, kind: 'invoice_failed', amount_cents: cents, stripe_object_id: invoice, occurred_at: iso(NOW - daysAgo * DAY) });

/* ---------------------------------------------------------------- versions and fingerprints */
test('versions: every current document is published with the SHA-256 of its text, and older versions stay listed', () => {
  for (const key of T.DOC_KEYS) {
    const pub = legal.published(key);
    assert.ok(pub, `${key} ${legal.LEGAL[key].version} is published`);
    assert.equal(pub.sha256, T.hash(key), `${key}: the fingerprint is of the text as it stands (npm run legal:publish)`);
    assert.match(pub.sha256, /^[0-9a-f]{64}$/);
    assert.equal(pub.current, true);
  }
  for (const key of ['terms', 'privacy']) {
    const old = legal.published(key, legal.PREVIOUS);
    assert.ok(old && !old.current, `${key} ${legal.PREVIOUS} is still listed`);
    assert.equal(old.path, `/${key}/${legal.PREVIOUS}/`);
    assert.notEqual(old.sha256, legal.published(key).sha256);
  }
  // A different text gives a different fingerprint: nothing is hashed from a constant.
  assert.notEqual(T.hash('terms'), T.hash('privacy'));
});

test('versions: the migration and the schema file carry exactly the published rows, and the schema holds the migration word for word', () => {
  const migration = read('supabase/migration-legal-dec17.sql'), schema = read('supabase/schema.sql');
  for (const sql of [migration, schema]) {
    const block = sql.slice(sql.indexOf('-- legal_documents:start'), sql.indexOf('-- legal_documents:end'));
    for (const v of legal.VERSIONS) assert.ok(block.includes(`('${v.document}', '${v.version}', ${v.number}, '${v.effective}', '${v.sha256}', '${v.path}')`), `${v.document} ${v.version} is in the legal_documents rows`);
    assert.equal((block.match(/^\s+\('/gm) || []).length, legal.VERSIONS.length, 'and no other row');
  }
  assert.ok(schema.includes(migration), 'supabase/schema.sql ends with the migration, unchanged');
  // The log can only be appended to, sits behind row-level security, and gives a client no write policy.
  for (const t of ['legal_documents', 'agreements', 'legal_notices']) {
    assert.match(migration, new RegExp(`alter table public\\.${t} enable row level security`));
    assert.match(migration, new RegExp(`before update or delete on public\\.${t}`));
    assert.doesNotMatch(migration, new RegExp(`create policy[^;]*on public\\.${t}\\s+for (insert|update|delete|all)`), `${t}: no client write policy`);
  }
  assert.match(migration, /select public\.enforce_mfa_policies\(\);/);
  for (const m of agreements.METHODS) assert.ok(migration.includes(`'${m}'`), `the database allows the method "${m}"`);
});

test('pages: version, effective date and the previous version are at the top; the old version is still readable; the review mark is in the repo only', async () => {
  const m = await import('../site-src/legal.mjs');
  for (const [key, html] of [['terms', m.terms()], ['privacy', m.privacy()]]) {
    assert.match(html, new RegExp(`Version</dt>\\s*<dd>${legal.LEGAL[key].number}`), `${key}: version number`);
    assert.ok(html.includes(legal.longDate(legal.LEGAL[key].version)), `${key}: effective date`);
    assert.ok(html.includes(`href="/${key}/${legal.PREVIOUS}/"`), `${key}: link to the previous version`);
    assert.doesNotMatch(html, /PENDING ATTORNEY REVIEW/, 'the review mark is not on the page');
    assert.ok(fs.existsSync(path.join(ROOT, key, legal.PREVIOUS, 'index.html')), `/${key}/${legal.PREVIOUS}/ is built`);
    assert.match(read(`${key}/${legal.PREVIOUS}/index.html`), /noindex/);
    assert.ok(!fs.existsSync(path.join(ROOT, `${key}.html`)), `${key}.html is gone (it redirects)`);
  }
  for (const f of ['site-src/legal.mjs', 'netlify/lib/legal-text.js']) assert.match(read(f).split('\n')[0], /^\/\/ PENDING ATTORNEY REVIEW before first paying client/, `${f} is marked at the top`);
  const redirects = read('_redirects');
  for (const line of [/^\/terms\.html\s+\/terms\/\s+301/m, /^\/privacy\.html\s+\/privacy\/\s+301/m, /^\/cancellation\s+\/cancel\/\s+301/m]) assert.match(redirects, line);
  // The summary answers the reader's three questions and each answer links into the document.
  const terms = m.terms();
  for (const q of ['What happens if I cancel?', 'Who owns my website and domain?', 'What do you do with my customers’ calls and emails?']) assert.ok(terms.replace(/&rsquo;|&#39;/g, '’').includes(q) || terms.includes(q.replace('’', '\'')), q);
  // Plans links each plan to its own section of the Terms.
  const plans = read('plans/index.html');
  for (const id of ['lead-catch', 'front-desk', 'revenue-recovery']) { assert.ok(plans.includes(`href="/terms/#${id}"`), `Plans links to /terms/#${id}`); assert.ok(terms.includes(`id="${id}"`), `/terms/ has #${id}`); }
  // The cancel page works an example for each plan, from the catalog's own numbers.
  const cancel = m.cancel().replace(/<[^>]+>/g, ' ');
  for (const plan of ['Lead Catch', 'Front Desk', 'Revenue Recovery']) assert.match(cancel, new RegExp(`on ${plan}`), `an example on ${plan}`);
});

test('ship check: production is refused while a placeholder or a TODO remains; today nothing remains', async () => {
  const { findings } = await import('../scripts/ship-check.mjs');
  const list = findings({ today: legal.VERSION });
  assert.deepEqual(list, [], 'nothing blocks production: the owner settled the name, the county and the three gaps on Dec 17, 2026');
  assert.equal(T.COUNTY, 'Hillsborough County');
  assert.equal(T.DOC_KEYS.flatMap((k) => T.todos(k)).length, 0);
  // The check itself still refuses a placeholder, a TODO on a built page and a stale date.
  const src = read('scripts/ship-check.mjs');
  assert.match(src, /PLACEHOLDER = \/\\\[\[A-Z\]\[A-Z \]\+\\\]\//);
  assert.ok(/\[[A-Z][A-Z ]+\]/.test('[LEGAL ENTITY NAME]') && !/\[[A-Z][A-Z ]+\]/.test(T.ENTITY));
  assert.match(src, /TODO in /); assert.match(src, /still shows a TODO/); assert.match(src, /still shows a placeholder/);
  // No personal name is printed (owner, Dec 17): the business is named, and that is all.
  for (const k of ['terms', 'privacy']) assert.ok(T.plainText(k).includes('Sunstead Studio, a Florida business in Lutz, Florida'), k);
  for (const k of T.DOC_KEYS) assert.doesNotMatch(T.plainText(k), /doing business as|\bNick\b|TODO/, k);
  assert.ok(!list.some((l) => /fingerprint|text changed|legal_documents rows|not in netlify/.test(l)), 'the published fingerprints and the migration are in step');
  assert.ok(findings({ today: '2099-01-01', live: '' }).some((l) => l.includes('effective date')), 'a version that has not shipped must be dated the day it ships');
  assert.deepEqual(findings({ today: '2099-01-01' }), [], 'the version already live keeps its effective date on later deploys');
  const pkg = JSON.parse(read('package.json'));
  for (const s of ['legal:publish', 'legal:export', 'ship:check']) assert.ok(pkg.scripts[s], `npm run ${s}`);
});

/* ---------------------------------------------------------------- the agreement log */
test('agreements: one row per document with its version and fingerprint; a repeat is ignored; a missing table never breaks checkout', async () => {
  const input = { clientId: PAY, userId: PAY, email: 'owner@example.com', method: 'checkout checkbox', ip: '203.0.113.9', userAgent: 'UA', checkoutSessionId: 'cs_test_1', detail: 'I agree', recordedBy: 'stripe', sourceRef: 'cs_test_1' };
  await agreements.accepted(input);
  await agreements.accepted(input); // Stripe delivers the same event twice
  const rows = fake.rows('agreements');
  assert.deepEqual(rows.map((r) => r.document).sort(), ['privacy', 'terms']);
  for (const r of rows) {
    assert.equal(r.kind, 'agreed'); assert.equal(r.method, 'checkout checkbox');
    assert.equal(r.version, legal.LEGAL[r.document].version);
    assert.equal(r.hash, T.hash(r.document));
    assert.equal(r.ip, '203.0.113.9'); assert.equal(r.checkout_session_id, 'cs_test_1'); assert.equal(r.client_id, PAY);
  }
  assert.throws(() => agreements.row({ ...input, document: 'terms', method: 'phone call' }), /unknown method/);
  assert.throws(() => agreements.row({ ...input, document: 'terms', sourceRef: '' }), /source_ref/);
  assert.deepEqual(agreements.METHODS.slice(0, 3), ['checkout checkbox', 'portal', 'email reply'], 'the owner\'s three methods');
  const broken = async () => { const e = new Error('relation "agreements" does not exist'); e.status = 404; throw e; };
  const r = await agreements.accepted({ ...input, sourceRef: 'cs_test_2' }, { db: broken });
  assert.ok(r, 'no throw: the payment still completes and the gap is logged');
});

test('acceptance: existing clients get 30 days from their own notice; with no notice sent nobody is blocked', () => {
  const v = legal.LEGAL.terms.lastMaterial, behind = { terms: legal.PREVIOUS, privacy: legal.PREVIOUS };
  const at = (days) => new Date(Date.parse(v) + days * DAY);
  // Before the notices table exists: the clock runs from the publish date, as it always did.
  assert.equal(legal.acceptance(behind, at(31)).blocking, true);
  // The table exists and this client has not been sent the notice: asked, never blocked.
  const waiting = legal.acceptance(behind, at(200), { noticeAt: null });
  assert.equal(waiting.needed, true); assert.equal(waiting.blocking, false);
  // Sent on day 10: blocked from day 40, not before.
  const sentOn = iso(Date.parse(v) + 10 * DAY);
  assert.equal(legal.acceptance(behind, at(39), { noticeAt: sentOn }).blocking, false);
  assert.equal(legal.acceptance(behind, at(41), { noticeAt: sentOn }).blocking, true);
  assert.equal(legal.acceptance({ terms: v, privacy: legal.LEGAL.privacy.lastMaterial }, at(400), { noticeAt: sentOn }).needed, false);
  assert.equal(legal.noticeKey(), `change:${v}`);
});

/* ---------------------------------------------------------------- unpaid invoices */
test('unpaid invoice: nothing at day 13; at day 14 plan services pause and the client is told once; the site and alerts are never in the list', async () => {
  fake.tables.payments = [failed('in_1', PAY, 13)];
  let r = await dunning.run({ now: NOW });
  assert.equal(r.paused, 0); assert.equal(sent.length, 0);
  assert.equal(profiles[PAY].services_paused_at, null);

  fake.tables.payments = [failed('in_1', PAY, 14)];
  r = await dunning.run({ now: NOW });
  assert.equal(r.paused, 1);
  assert.ok(profiles[PAY].services_paused_at); assert.equal(profiles[PAY].services_paused_invoice, 'in_1');
  assert.equal(dunning.paused(profiles[PAY]), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'owner@example.com');
  assert.equal(sent[0].subject, 'Your plan services are paused until your invoice is paid');
  assert.match(sent[0].text, /Your invoice of \$150 from February 15, 2027 is still unpaid after 14 days/);
  assert.match(sent[0].text, /Your website\s+stays online and your form alerts keep coming/);
  assert.match(sent[0].text, /Paused until the invoice is paid: small updates and your monthly report\./);
  assert.match(sent[0].text, /still unpaid on March 17, 2027, 30 days after it first failed, your plan may be cancelled/);
  assert.doesNotMatch(pack.pausedList('core') + pack.pausedList('front_desk'), /website|form alert|lead alert/i);
  // The next day's run changes nothing and sends nothing.
  r = await dunning.run({ now: NOW + DAY });
  assert.equal(r.paused, 0); assert.equal(sent.length, 1, 'one email per invoice');
  assert.equal(fake.rows('risk_flags').length, 0, 'no owner item before day 30 on a website plan');
  assert.equal(profiles[PAY].plan_status, 'active', 'nothing is cancelled by a machine');
});

test('unpaid invoice: a complimentary account is never touched; a Front Desk line gets one owner item to pause by hand', async () => {
  fake.tables.payments = [failed('in_c', COMP, 40), failed('in_2', FD, 15, 55000)];
  const r = await dunning.run({ now: NOW });
  assert.equal(profiles[COMP].services_paused_at, null, 'complimentary: no pause');
  assert.ok(!sent.some((m) => m.to === 'comp@example.com'), 'complimentary: no email');
  assert.equal(r.paused, 1);
  assert.match(sent[0].text, /small updates, your monthly report and call answering\./);
  const items = fake.rows('risk_flags');
  assert.equal(items.length, 1);
  assert.equal(items[0].source_id, 'dunning-line:in_2'); assert.match(items[0].title, /pause the phone line/);
});

test('unpaid invoice: at day 30 the owner gets one item; paying lifts the pause and closes it; nothing cancels by itself', async () => {
  fake.tables.payments = [failed('in_1', PAY, 31)];
  let r = await dunning.run({ now: NOW });
  assert.equal(r.paused, 1); assert.equal(r.flagged, 1);
  const item = fake.rows('risk_flags').find((f) => f.source_id === 'dunning:in_1');
  assert.ok(item); assert.match(item.title, /invoice unpaid 30 days\. Cancel the plan\?/); assert.match(item.detail, /Nothing is cancelled by itself/);
  assert.equal(require(lib('tiers.js')).careful(item), true, 'closing it asks first');
  assert.match(require(lib('tiers.js')).restateResolve(item), /does not cancel their plan, lift the pause or change anything in Stripe/);
  await dunning.run({ now: NOW + DAY });
  assert.equal(fake.rows('risk_flags').filter((f) => f.source_id === 'dunning:in_1').length, 1, 'one item, not one a day');
  assert.equal(profiles[PAY].plan_status, 'active');

  // Stripe reports the invoice paid: the webhook's station lifts the pause and closes the item.
  const billing = require(lib('stations/billing/billing-events.js'));
  await billing.handle({ id: 'evt_paid', type: 'invoice.paid', created: Math.floor(NOW / 1000), data: { object: { id: 'in_1', customer: 'cus_1', amount_paid: 15000, currency: 'usd' } } });
  assert.equal(profiles[PAY].services_paused_at, null); assert.equal(profiles[PAY].services_paused_invoice, null);
  assert.ok(fake.rows('risk_flags').find((f) => f.source_id === 'dunning:in_1').resolved_at);
  r = await dunning.run({ now: NOW + 2 * DAY });
  assert.equal(r.unpaid, 0); assert.equal(r.paused, 0);
});

test('unpaid invoice: a paused client cannot file a change request and is told why; the monthly report skips them', async () => {
  profiles[PAY].services_paused_at = iso(NOW); profiles[PAY].services_paused_invoice = 'in_1';
  users.tok_own = { id: PAY };
  const submit = require(fn('submit-request.js')).handler;
  const r = await submit({ httpMethod: 'POST', headers: { authorization: 'Bearer tok_own' }, body: JSON.stringify({ type: 'text', title: 'New hours', details: 'Open till 6' }) }, {});
  assert.equal(r.statusCode, 403);
  assert.equal(out(r).code, 'services_paused');
  assert.match(out(r).error, /paused until your open invoice is paid\. Your website and form alerts are still on/);
  assert.match(read('netlify/lib/stations/retention/value-report.js'), /if \(p\.services_paused_at\) \{[^}]*continue;/);
  assert.match(read('netlify/functions/billing-guard-run.js'), /dunning\.run\(\)/, 'the daily run keeps the clock');
});

/* ---------------------------------------------------------------- the owner's cancel actions */
const stripeFor = (sub, calls) => async (method, p, params) => {
  calls.push([method, p, params || null]);
  if (method === 'GET') return sub;
  if (method === 'DELETE') return { ...sub, status: 'canceled', canceled_at: Math.floor(NOW / 1000), ended_at: Math.floor(NOW / 1000) };
  return { ...sub, cancel_at_period_end: true, cancel_at: sub.current_period_end, canceled_at: Math.floor(NOW / 1000) };
};

test('owner: an emailed cancellation asks first, then cancels as the client\'s own button would and is logged as an email reply', async () => {
  const sub = { id: 'sub_1', status: 'active', current_period_end: Math.floor((Date.now() + 12 * DAY) / 1000) };
  const calls = [], deps = { stripeRequest: stripeFor(sub, calls), sendEmail: email.sendEmail, templates: email.templates };
  const today = new Date().toISOString().slice(0, 10);
  let r = await adminClient.run(post({ action: 'email_cancel', business_id: PAY }), deps);
  assert.equal(r.statusCode, 422, 'the date their email arrived is required');
  r = await adminClient.run(post({ action: 'email_cancel', business_id: PAY, received_on: today, note: 'Asked by reply to the January report' }), deps);
  assert.equal(r.statusCode, 409);
  const ask = out(r);
  assert.equal(ask.needs_confirm, true);
  assert.match(ask.restate, /cancels Bayside Barber \(test\)'s plan from their email of/);
  assert.match(ask.restate, /No refund is issued by this press/);
  assert.equal(calls.filter((c) => c[0] !== 'GET').length, 0, 'asking changes nothing');
  assert.equal(fake.rows('agreements').length, 0);
  r = await adminClient.run(post({ action: 'email_cancel', business_id: PAY, received_on: today, confirm: ask.token }), deps);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(out(r).mode, 'period_end');
  assert.deepEqual(calls.filter((c) => c[0] !== 'GET').map((c) => c[0]), ['POST'], 'set to end with the paid period, not deleted');
  const row = fake.rows('agreements')[0];
  assert.equal(row.kind, 'cancelled'); assert.equal(row.document, 'cancellation'); assert.equal(row.method, 'email reply');
  assert.equal(row.recorded_by, 'admin@example.com'); assert.equal(row.hash, T.hash('cancellation'));
  assert.ok(fake.rows('audit_log').some((a) => a.kind === 'admin.email_cancel' || a.kind === 'billing.cancel_recorded'), 'in the audit trail');
});

test('owner: cancelling for non-payment is refused before day 30, asks first after it, and is the only thing that cancels', async () => {
  const sub = { id: 'sub_1', status: 'past_due', current_period_end: Math.floor((Date.now() + 3 * DAY) / 1000) };
  const calls = [], deps = { stripeRequest: stripeFor(sub, calls), sendEmail: email.sendEmail, templates: email.templates };
  const real = Date.now();
  fake.tables.payments = [{ ...failed('in_1', PAY, 0), occurred_at: iso(real - 20 * DAY) }];
  let r = await adminClient.run(post({ action: 'dunning_cancel', business_id: PAY }), deps);
  assert.equal(r.statusCode, 409);
  assert.match(out(r).error, /20 days unpaid\. The terms allow cancelling after 30/);
  r = await adminClient.run(post({ action: 'dunning_cancel', business_id: COMP }), deps);
  assert.equal(r.statusCode, 409); assert.match(out(r).error, /complimentary account has no invoices/);

  fake.tables.payments = [{ ...failed('in_1', PAY, 0), occurred_at: iso(real - 33 * DAY) }];
  fake.tables.risk_flags = [{ id: 7, kind: 'other', source_id: 'dunning:in_1', business_id: PAY, title: 't', resolved_at: null }];
  r = await adminClient.run(post({ action: 'dunning_cancel', business_id: PAY }), deps);
  assert.equal(r.statusCode, 409);
  const ask = out(r);
  assert.match(ask.restate, /cancels Bayside Barber \(test\)'s plan today for non-payment: their invoice has been unpaid for 33 days/);
  assert.match(ask.restate, /Their domain stays theirs and their files are kept 60 days/);
  assert.match(ask.restate, /does not refund anything/);
  assert.equal(calls.filter((c) => c[0] !== 'GET').length, 0);
  r = await adminClient.run(post({ action: 'dunning_cancel', business_id: PAY, confirm: ask.token }), deps);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(calls.filter((c) => c[0] !== 'GET').map((c) => [c[0], c[1]]), [['DELETE', 'subscriptions/sub_1']], 'stopped today');
  const row = fake.rows('agreements')[0];
  assert.equal(row.method, 'owner action'); assert.match(row.detail, /non-payment: invoice in_1 unpaid 33 days/);
  assert.ok(fake.rows('risk_flags')[0].resolved_at, 'the 30-day item closes');
});

/* ---------------------------------------------------------------- the terms-change notice */
test('notice: a draft sends nothing; Send asks first, goes once to every active client and logs who got it; a complimentary account is never told it pays', async () => {
  fake.tables.legal_notices = [];
  const d = await legalNotice.draft({ now: NOW });
  assert.equal(d.available, true);
  assert.deepEqual(d.emails.map((e) => e.to).sort(), ['comp@example.com', 'fd@example.com', 'owner@example.com']);
  assert.equal(sent.length, 0, 'reading the draft sends nothing');
  const comp = d.emails.find((e) => e.to === 'comp@example.com'), paying = d.emails.find((e) => e.to === 'owner@example.com');
  assert.equal(comp.subject, 'Our terms are changing on March 31, 2027');
  assert.match(comp.text, /Your account is complimentary, so nothing here changes what you pay: nothing is billed to you\./);
  assert.doesNotMatch(comp.text, /Your plan and your price stay the same|your card|your rate/i);
  assert.match(paying.text, /Your plan and your price stay the same\./);
  for (const e of d.emails) {
    assert.match(e.text, /They apply to your account from March 31, 2027, 30 days from today/);
    assert.match(e.text, /https:\/\/sunsteadstudio\.com\/terms\/2026-12-13\//);
    assert.match(e.text, /you can cancel before March 31, 2027/);
    assert.doesNotMatch(e.text, /\bSMS\b|text message|ADA compliant|more leads|guarantee/i);
  }

  const deps = { sendEmail: email.sendEmail, templates: email.templates };
  let r = await adminClient.run(post({ action: 'legal_notice_send' }), deps);
  assert.equal(r.statusCode, 409);
  const ask = out(r);
  assert.match(ask.restate, /emails the terms change notice to 3 clients now/);
  assert.match(ask.restate, /can't be unsent/);
  assert.equal(sent.length, 0); assert.equal(fake.rows('legal_notices').length, 0);
  r = await adminClient.run(post({ action: 'legal_notice_send', confirm: ask.token }), deps);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(out(r).result.sent, 3);
  assert.equal(sent.length, 3);
  const rows = fake.rows('legal_notices');
  assert.equal(rows.length, 3);
  for (const n of rows) { assert.equal(n.notice, legal.noticeKey()); assert.equal(n.template, 'legalNotice'); assert.equal(n.sent_by, 'admin@example.com'); assert.match(n.effective_on, /^\d{4}-\d{2}-\d{2}$/); }
  // Pressing again finds nobody waiting and sends nothing.
  r = await adminClient.run(post({ action: 'legal_notice_send' }), deps);
  assert.equal(r.statusCode, 409); assert.match(out(r).error, /already been sent this notice/);
  assert.equal(sent.length, 3);
  // Before the migration: nothing can be sent and nobody is held to the new terms.
  const none = await legalNotice.state({ db: async (m, p) => { if (p.startsWith('legal_notices')) { const e = new Error('relation legal_notices does not exist'); e.status = 404; throw e; } return fake.db(m, p); } });
  assert.equal(none.available, false);
});

/* ---------------------------------------------------------------- the PDFs */
test('PDFs: one client\'s agreement history and the lawyer\'s pack are real PDFs carrying the record', async () => {
  await agreements.accepted({ clientId: PAY, email: 'owner@example.com', method: 'checkout checkbox', ip: '203.0.113.9', userAgent: 'UA', checkoutSessionId: 'cs_test_1', detail: 'I agree', recordedBy: 'stripe', sourceRef: 'cs_test_1' });
  await agreements.cancelled({ clientId: PAY, email: 'owner@example.com', method: 'portal', sourceRef: 'cancel:sub_1:x', detail: 'Cancelled in the account.' });
  fake.tables.legal_notices = [{ client_id: PAY, email: 'owner@example.com', notice: legal.noticeKey(), documents: 'terms,privacy,cancellation', effective_on: '2027-03-31', template: 'legalNotice', sent_by: 'admin@example.com', sent_at: iso(NOW) }];
  const r = await adminClient.run(post({ action: 'agreement_history', business_id: PAY }), {});
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(out(r).entries, 3); assert.equal(out(r).notices, 1);
  assert.match(out(r).filename, /^agreement-history-bayside-barber-test\.pdf$/);
  const pdf = Buffer.from(out(r).pdf, 'base64').toString('latin1');
  assert.ok(pdf.startsWith('%PDF-1.4') && pdf.trimEnd().endsWith('%%EOF'));
  for (const s of ['Agreement history', 'Bayside Barber \\(test\\)', 'checkout checkbox', T.hash('terms'), '203.0.113.9', 'cs_test_1', 'Cancelled the plan under', legal.noticeKey()]) assert.ok(pdf.includes(s), `the history shows ${s}`);

  const lawyer = legalPdf.lawyerPack({ greeting: 'Hi, this is Maya, an AI assistant, on a recorded line.', recoveryEmail: { status: 'DRAFT, not in use', subject: 'S', text: 'Body' }, schemaSql: 'create table x ();' }).toString('latin1');
  for (const s of ['PENDING ATTORNEY REVIEW before first paying client', 'Terms of Service', 'Privacy Policy', 'How cancelling works', 'Open TODOs and placeholders', 'on a recorded line', 'DRAFT, not in use', 'Retention schedule', 'create table x', 'Sunstead Studio, a Florida business', 'How the business is named']) {
    assert.ok(lawyer.includes(s), `the lawyer's pack carries: ${s}`);
  }
  const src = read('scripts/legal-export.mjs');
  assert.match(src, /from '\.\/demo-line\/agent\.mjs'/, 'the greeting is the agent\'s own');
  assert.match(src, /DRAFT, not in use/);
});

/* ---------------------------------------------------------------- nothing sneaks back in */
test('wording: no texting clause, no old files rule, no banned promise in any current legal text or new email', () => {
  const texts = T.DOC_KEYS.map((k) => T.plainText(k));
  const emails = ['servicesPaused', 'legalNotice'].map((id) => pack._T[id].body({ first: 'A', amount: '$1', invoice_date: 'd', paused_list: 'x', cancel_date: 'd', effective_date: 'd', comp_line: 'c' }));
  const allowed = ['We do not send text messages for you or to you.', 'She never makes outbound calls or sends texts.'];
  for (let t of texts) {
    for (const a of allowed) t = t.replace(a, '');
    assert.doesNotMatch(t, /text messag|\bSMS\b|reply STOP|\btexting\b|we(?:'ll| will) text/i);
  }
  for (const t of texts.concat(emails.filter((e) => !/replaces the old rule/.test(e)))) assert.doesNotMatch(t, /first paid month|one month at your plan rate|one month of (?:your )?plan fee/i, 'the old files rule');
  for (const t of texts.concat(emails)) assert.doesNotMatch(t, /ADA compliant|generate leads|more leads|every quote request|every call is answered|every email is delivered|guarantee[ds]? (?:leads|calls|rankings|revenue)/i);
  assert.equal(T.ENTITY, 'Sunstead Studio, a Florida business', 'the owner\'s wording; no personal name');
});
