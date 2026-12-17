// The email system behind the approved pack (v3.6): one send per event, a missing fact holds the email
// and flags it, the moments each text goes out, the cancellation that fits the facts, the gate on the
// first monthly charge, the daily digest, the dashboard's Cancel plan button and the owner's tools.
// No network: Supabase is an in-memory stand-in, email is captured, Stripe is a stub.
// Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { makeFakeDb } = require('./helpers/fake-db');

const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const fn = (f) => path.join(ROOT, 'netlify', 'functions', f);

process.env.SITE_URL = 'https://sunsteadstudio.com';
process.env.STRIPE_SECRET_KEY = 'sk_test_only';

const fake = makeFakeDb({ unique: { email_sends: [['template', 'event_key']] } });
const sb = require(lib('supabase.js'));
sb.db = fake.db;
let users = {};
const profileRow = (id) => fake.rows('profiles').find((p) => p.id === id) || null;
sb.userFromToken = async (t) => users[t] || null;
sb.getProfile = async (id) => profileRow(id);
sb.updateProfile = async (id, patch) => Object.assign(profileRow(id), patch);

const email = require(lib('email.js'));
const realSend = email.sendEmail;
let sent = [], failNext = 0;
email.sendEmail = async (msg) => {
  if (failNext > 0) { failNext -= 1; throw new Error('mail service said no'); }
  sent.push(msg); return { id: `re_${sent.length}` };
};

const pack = require(lib('email-pack.js'));
const mailer = require(lib('mailer.js'));
const triggers = require(lib('email-triggers.js'));
const fleet = require(lib('fleet.js'));
const planCancel = require(fn('plan-cancel.js'));
const adminClient = require(fn('admin-client.js'));
const consoleLib = require(lib('admin-console.js'));

const DAY = 86400000, HOUR = 3600000;
const NOW = Date.UTC(2026, 11, 16, 15, 0, 0); // a Wednesday
const iso = (ms) => new Date(ms).toISOString();
const OWN = '11111111-1111-4111-8111-111111111111';
const ADM = '22222222-2222-4222-8222-222222222222';
const FD = '33333333-3333-4333-8333-333333333333';
const ADDRESS = '26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559';

// The columns migration-finish-dec13.sql adds are present (null) unless a test takes them away.
const client = (over = {}) => ({
  id: OWN, email: 'sam@bayside.example', business_name: 'Bayside Barber', owner_first_name: 'Sam', plan: 'core', plan_status: 'active', account_type: 'paid',
  is_admin: false, locked_rate_cents: 15000, billing_interval: 'month', domain: 'bayside.example', domain_hold: 'client_owned', created_at: iso(NOW - 40 * DAY),
  go_live_at: null, trial_ends_at: null, next_billing_date: null, cancelled_at: null, cancel_effective_at: null,
  build_type: 'one-pager', build_fee_cents: 95000, build_fee_paid_at: iso(NOW - 20 * DAY), setup_fee_cents: null, files_only: false,
  stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', ...over,
});
const seed = (over) => { const p = client(over); fake.rows('profiles').push(p); return p; };
const mine = (to = 'sam@bayside.example') => sent.filter((m) => m.to === to);
const toOwner = () => sent.filter((m) => m.to === email.OWNER);
const log = (template) => fake.rows('email_sends').filter((r) => !template || r.template === template);
const clean = (text) => { assert.doesNotMatch(text, /\{[a-z_]+\}|undefined|\bnull\b|NaN|Invalid Date/, 'no blank or unfilled field'); assert.match(text, new RegExp(ADDRESS.replace(/[#.]/g, '\\$&'))); };

beforeEach(() => {
  fake.reset(); sent = []; failNext = 0; users = {};
  fleet._reset();
  fake.rows('profiles').push({ id: ADM, email: 'admin@example.com', plan: null, plan_status: 'none', is_admin: true });
  users.tok_adm = { id: ADM, email: 'admin@example.com' };
  users.tok_own = { id: OWN, email: 'sam@bayside.example' };
});

/* ------------------------------------------------------------------ the mailer */
test('mailer: one send per event; the second call for the same event sends nothing', async () => {
  seed();
  const a = await mailer.send('welcomeFree', { to: 'sam@bayside.example', fields: { first: 'Sam', business_suffix: pack.businessSuffix('Bayside Barber') }, eventKey: `welcome:${OWN}`, businessId: OWN });
  const b = await mailer.send('welcomeFree', { to: 'sam@bayside.example', fields: { first: 'Sam', business_suffix: pack.businessSuffix('Bayside Barber') }, eventKey: `welcome:${OWN}`, businessId: OWN });
  assert.equal(a.status, 'sent'); assert.equal(b.status, 'duplicate');
  assert.equal(sent.length, 1);
  clean(sent[0].text);
  const [row] = log('welcomeFree');
  assert.equal(row.status, 'sent'); assert.ok(row.sent_at);
  const river = fake.rows('audit_log').filter((a) => a.kind === 'email.sent');
  assert.equal(river.length, 1, 'one line in the activity log per email that left');
  assert.equal(river[0].business_id, OWN); assert.equal(river[0].outcome, 'done'); assert.match(river[0].detail, / sent: /);
  assert.deepEqual(row.fields, {}, 'what filled it is not kept once it has gone');
  // A different event is a different email.
  assert.equal((await mailer.send('welcomeFree', { to: 'sam@bayside.example', fields: { first: 'Sam', business_suffix: '' }, eventKey: 'again:1', businessId: OWN })).status, 'sent');
});

test('mailer: a missing field holds the email, flags it and sends nothing; it goes once the record is complete', async () => {
  const p = seed({ owner_first_name: '' });
  const held = await mailer.send('requestConfirmation', { to: p.email, fields: { first: '', title: 'New hours', id: 'abc12345' }, eventKey: 'request:r1', businessId: OWN });
  assert.equal(held.status, 'held'); assert.deepEqual(held.missing, ['first']);
  assert.equal(sent.length, 0, 'never "Hi ,"');
  const [row] = log('requestConfirmation');
  assert.equal(row.status, 'held'); assert.equal(row.reason, 'missing: first');
  const [flag] = fake.rows('risk_flags');
  assert.equal(flag.source_id, 'email:requestConfirmation:request:r1'); assert.equal(flag.business_id, OWN);
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'email.held'));
  assert.equal(consoleLib.emailWhy(row.reason), 'Waiting on their first name');
  // Holding it again (a webhook retry) doesn't open a second flag.
  await mailer.send('requestConfirmation', { to: p.email, fields: { first: '', title: 'New hours', id: 'abc12345' }, eventKey: 'request:r1', businessId: OWN });
  assert.equal(fake.rows('risk_flags').length, 1); assert.equal(log().length, 1);
  // The name arrives: the same event sends, with what the client typed kept from the held row.
  p.owner_first_name = 'Sam';
  const r = await triggers.retry(log()[0]);
  assert.equal(r.status, 'sent');
  assert.match(sent[0].text, /^Hi Sam,/); assert.match(sent[0].text, /New hours/);
  assert.equal(log()[0].status, 'sent');
  assert.ok(fake.rows('risk_flags')[0].resolved_at, 'the flag closes when it goes');
  assert.equal((await triggers.retry(log()[0])).status, 'duplicate');
});

test('mailer: a refused send is recorded as failed and may be tried again; no address holds it', async () => {
  seed();
  failNext = 1;
  const r = await mailer.send('clientNewFiles', { to: 'sam@bayside.example', fields: { first: 'Sam', names: ['logo.png'] }, eventKey: 'files:1', businessId: OWN });
  assert.equal(r.status, 'failed'); assert.equal(log()[0].status, 'failed'); assert.equal(sent.length, 0);
  const again = await mailer.send('clientNewFiles', { to: 'sam@bayside.example', fields: { first: 'Sam', names: ['logo.png'] }, eventKey: 'files:1', businessId: OWN });
  assert.equal(again.status, 'sent'); assert.equal(sent.length, 1); assert.equal(log().length, 1);
  const none = await mailer.send('clientNewFiles', { to: '', fields: { first: 'Sam', names: ['a.png'] }, eventKey: 'files:2', businessId: OWN });
  assert.equal(none.status, 'held'); assert.deepEqual(none.missing, ['email address']);
});

test('mailer: a send cut off part way is never re-sent by itself; a person decides', async () => {
  seed();
  fake.rows('email_sends').push({ id: 'aaaaaaaa-0000-4000-8000-000000000001', template: 'F4', event_key: `golive:${OWN}`, business_id: OWN, to_email: 'sam@bayside.example', status: 'sending', claimed_at: iso(NOW - HOUR), created_at: iso(NOW - HOUR), fields: {} });
  assert.equal(await mailer.sweepStuck({ now: NOW }), 1);
  assert.equal(log('F4')[0].status, 'failed'); assert.match(log('F4')[0].reason, /^Cut off mid-send/);
  assert.equal(fake.rows('risk_flags').length, 1);
  const out = await triggers.run({ now: NOW });
  assert.equal(out.retried, 0); assert.equal(mine().length, 0);
  // Dismiss: it will never go, and the flag closes.
  const gone = await mailer.dismiss(log('F4')[0].id, 'admin@example.com');
  assert.equal(gone.status, 'dismissed'); assert.ok(fake.rows('risk_flags')[0].resolved_at);
  assert.equal(await mailer.dismiss(log('F4')[0].id, 'admin@example.com'), null, 'only a held or failed email can be dismissed');
});

test('before the migration: an email that answers the client still goes (unlogged); nothing a clock sends goes', async () => {
  seed();
  const noLog = async (method, p, opts) => {
    if (/^email_sends/.test(p)) { const e = new Error('relation "public.email_sends" does not exist'); e.status = 404; throw e; }
    return fake.db(method, p, opts);
  };
  const a = await mailer.send('welcomeFree', { to: 'sam@bayside.example', fields: { first: 'Sam', business_suffix: '' }, eventKey: 'w1', businessId: OWN, db: noLog });
  assert.equal(a.status, 'sent'); assert.equal(a.unlogged, true); assert.equal(sent.length, 1);
  const b = await mailer.send('F2', { to: 'sam@bayside.example', fields: { first: 'Sam', missing_items: '- Your logo' }, eventKey: 'f2:x', businessId: OWN, db: noLog, scheduled: true });
  assert.equal(b.status, 'skipped'); assert.match(b.reason, /migration-finish-dec13\.sql/);
  const run = await triggers.run({ now: NOW, db: noLog });
  assert.match(run.skipped, /migration-finish-dec13\.sql/);
  assert.equal((await triggers.digest({ now: NOW, db: noLog })).status, 'skipped');
  assert.equal(sent.length, 1);
  // And without the cancellation columns a cancellation writes nothing and emails no one.
  const old = client(); delete old.cancelled_at; delete old.cancel_effective_at;
  assert.equal((await triggers.cancellation(old, { id: 'sub_1', status: 'canceled' })).status, 'none');
});

test('Fleet Pause: a client email waits in the outbox and is logged as queued; a lead alert still goes', async () => {
  seed();
  process.env.RESEND_API_KEY = 'test-key';
  fake.rows('fleet_controls').push({ id: 1, paused: true });
  const posted = [];
  const realFetch = global.fetch;
  global.fetch = async (url, init) => { posted.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ id: 're_x' }), text: async () => '' }; };
  try {
    const r = await mailer.send('welcomeFree', { to: 'sam@bayside.example', fields: { first: 'Sam', business_suffix: '' }, eventKey: 'w-paused', businessId: OWN, sendEmail: realSend });
    assert.equal(r.status, 'queued');
    assert.equal(posted.length, 0, 'nothing reached the mail service');
    assert.equal(fake.rows('outbox').length, 1);
    assert.equal(log('welcomeFree')[0].status, 'queued');
    // Once queued it is not sent a second time by a retry of the same event.
    assert.equal((await mailer.send('welcomeFree', { to: 'sam@bayside.example', fields: { first: 'Sam', business_suffix: '' }, eventKey: 'w-paused', businessId: OWN, sendEmail: realSend })).status, 'duplicate');
    // The lead alert (pack #9) goes from the alerts address and is never held.
    const alert = email.templates.formLeadOwner('Maria Lopez', ['Name: Maria Lopez', 'Phone: 555-0100']);
    await realSend({ to: 'sam@bayside.example', ...alert, replyTo: 'maria@example.com' });
    assert.equal(posted.length, 1);
    assert.equal(posted[0].from, email.ALERT_FROM); assert.equal(posted[0].reply_to, 'maria@example.com');
    assert.match(posted[0].text, /You can reply to this email to reach the customer directly\./);
    assert.match(posted[0].text, /26246 Wesley Chapel Blvd/);
    assert.equal(fake.rows('outbox').length, 1);
  } finally { global.fetch = realFetch; delete process.env.RESEND_API_KEY; fleet._reset(); }
});

/* ------------------------------------------------------------------ the moments */
test('after payment: a mockup with a plan gets F1 from the record; a ready preview gets nothing yet; build-only gets B1', async () => {
  const p = seed();
  fake.rows('previews').push({ id: 'pv1', business_id: OWN, status: 'paid', paid_at: iso(NOW), build: 'one_pager_launch', domain: 'bayside.example', domain_mode: 'own' });
  assert.equal((await triggers.afterPayment(p, { sessionId: 'cs_1', launch: 'ready', filesOnly: false, hasPlan: true })).status, 'none');
  assert.equal(sent.length, 0);
  const r = await triggers.afterPayment(p, { sessionId: 'cs_1', launch: 'mockup', filesOnly: false, hasPlan: true });
  assert.equal(r.status, 'sent');
  const f1 = mine()[0].text;
  clean(f1);
  assert.match(f1, /within 5 business days/);
  assert.match(f1, /bayside\.example/);
  assert.equal((await triggers.afterPayment(p, { sessionId: 'cs_1', launch: 'mockup', filesOnly: false, hasPlan: true })).status, 'duplicate', 'Stripe retrying the webhook sends nothing more');
  // Build-only: the fee is the one that was paid, read from the record.
  Object.assign(p, { plan: null, plan_status: 'none', files_only: true, build_type: 'website', build_fee_cents: 335000 });
  const b1 = await triggers.afterPayment(p, { sessionId: 'cs_2', launch: 'mockup', filesOnly: true, hasPlan: false });
  assert.equal(b1.status, 'sent');
  assert.match(mine()[1].text, /Your build-only website is confirmed at \$3,350, paid in full\./);
  // No fee on record: held, never "confirmed at $0".
  p.build_fee_cents = null;
  const held = await triggers.afterPayment(p, { sessionId: 'cs_3', launch: 'mockup', filesOnly: true, hasPlan: false });
  assert.equal(held.status, 'held'); assert.deepEqual(held.missing, ['build_only_fee']);
});

test('site live (F4): once per client, with the charge date and rate from the record; comp gets none', async () => {
  const ends = iso(NOW + 30 * DAY);
  const p = seed({ go_live_at: iso(NOW), trial_ends_at: ends });
  fake.rows('client_setup').push({ business_id: OWN, site_url: 'https://bayside.example', site_live_at: iso(NOW) });
  const r = await triggers.siteLive(p);
  assert.equal(r.status, 'sent');
  const t = mine()[0].text;
  clean(t);
  assert.match(t, /https:\/\/bayside\.example/);
  assert.ok(t.includes(pack.day(ends)), 'the exact charge date');
  assert.match(t, /\$150/);
  assert.doesNotMatch(t, /30 days|day 30/);
  assert.equal((await triggers.siteLive(p)).status, 'duplicate');
  assert.equal(log('F4')[0].event_key, `golive:${OWN}`);
  // Annual: the yearly amount (10x the locked rate), never the monthly sentence.
  sent = []; fake.tables.email_sends = [];
  p.billing_interval = 'year';
  await triggers.siteLive(p);
  assert.match(mine()[0].text, /\$1,500/);
  // No site address on record: held.
  fake.tables.email_sends = []; fake.tables.client_setup = [{ business_id: OWN }];
  const held = await triggers.siteLive(p);
  assert.equal(held.status, 'held'); assert.ok(held.missing.includes('site_address'));
  // Complimentary and not-live accounts: the email states a charge, so it does not apply.
  assert.equal((await triggers.siteLive({ ...p, account_type: 'comp' })).status, 'none');
  assert.equal((await triggers.siteLive({ ...p, go_live_at: null })).status, 'none');
});

test('site live on Front Desk waits for the phone line, then states the $550 from the day the line went live', async () => {
  const p = seed({ id: FD, email: 'lee@harbor.example', owner_first_name: 'Lee', business_name: 'Harbor Plumbing', plan: 'front_desk', locked_rate_cents: 55000, setup_fee_cents: 35000, go_live_at: iso(NOW - 2 * DAY), trial_ends_at: iso(NOW + 28 * DAY) });
  fake.rows('client_setup').push({ business_id: FD, site_url: 'https://harbor.example', front_desk_status: 'setting_up' });
  let r = await triggers.siteLive(p);
  assert.equal(r.status, 'waiting'); assert.equal(sent.length, 0);
  Object.assign(fake.rows('client_setup')[0], { front_desk_status: 'live', front_desk_live_at: iso(NOW) });
  r = await triggers.siteLive(p);
  assert.equal(r.status, 'waiting', 'no charge date from Stripe yet');
  p.next_billing_date = iso(NOW + 30 * DAY);
  r = await triggers.siteLive(p);
  assert.equal(r.status, 'sent');
  const t = mine('lee@harbor.example')[0].text;
  clean(t);
  assert.match(t, /Front Desk has no free month\. You're billed \$550\/mo from when your phone service went live, and your \$350 setup fee is paid\./);
  assert.ok(t.includes(pack.day(p.next_billing_date)), 'the next charge is the date Stripe gave');
  assert.doesNotMatch(t, /first month is free|free until/i);
});

test('#20 free month ending: monthly plans with a free month only (Lead Catch), exact date and rate; annual is held for the owner', async () => {
  const ends = iso(NOW + 3 * DAY);
  const p = seed({ go_live_at: iso(NOW - 27 * DAY), trial_ends_at: ends });
  const r = await triggers.trialEnding(p, { now: NOW });
  assert.equal(r.status, 'sent');
  const t = mine()[0].text;
  clean(t);
  assert.ok(t.includes(pack.day(ends))); assert.match(t, /\$150\/mo/);
  assert.match(t, /cancel before it, you can do that from your dashboard/);
  assert.equal((await triggers.trialEnding(p, { now: NOW })).status, 'duplicate');
  assert.equal(log('trialEnding')[0].event_key, `trialend:${OWN}:${ends}`);
  // Never for: not live, no date, cancelled, complimentary, Front Desk, a date already passed.
  for (const over of [{ go_live_at: null }, { trial_ends_at: null }, { cancelled_at: iso(NOW) }, { account_type: 'comp' }, { plan: 'front_desk' }, { trial_ends_at: iso(NOW - HOUR) }, { plan_status: 'inactive' }]) {
    assert.equal((await triggers.trialEnding({ ...p, ...over }, { now: NOW })).status, 'none', JSON.stringify(over));
  }
  // Annual billing: the approved text speaks of a monthly charge, so it is held with the reason.
  sent = []; fake.tables.email_sends = []; fake.tables.risk_flags = [];
  const held = await triggers.trialEnding({ ...p, billing_interval: 'year' }, { now: NOW });
  assert.equal(held.status, 'held'); assert.equal(sent.length, 0);
  assert.match(log('trialEnding')[0].reason, /^Annual billing/);
  assert.equal(fake.rows('risk_flags').length, 1);
});

test('the gate: a first charge within two days and no reminder sent alerts the owner once; a reminder that went is quiet', async () => {
  // Monthly, 36 hours out, Stripe's event never came: the run sends the reminder itself, so no alarm.
  const ends = iso(NOW + 36 * HOUR);
  const p = seed({ go_live_at: iso(NOW - 29 * DAY), trial_ends_at: ends });
  fake.rows('client_setup').push({ business_id: OWN, site_url: 'https://bayside.example', domain_connected_at: iso(NOW - 29 * DAY) });
  fake.rows('email_sends').push({ id: 'f4', template: 'F4', event_key: `golive:${OWN}`, business_id: OWN, status: 'sent', sent_at: iso(NOW - 29 * DAY), created_at: iso(NOW - 29 * DAY) });
  let out = await triggers.run({ now: NOW });
  assert.equal(out.sent.trialEnding, 1); assert.equal(out.gate, 0);
  assert.equal(mine().length, 1); assert.equal(toOwner().length, 0);
  // Annual, 36 hours out: the reminder is held, so the owner is told today, once.
  sent = []; fake.tables.email_sends = fake.rows('email_sends').filter((r) => r.template === 'F4'); fake.tables.risk_flags = [];
  p.billing_interval = 'year';
  out = await triggers.run({ now: NOW });
  assert.equal(out.gate, 1);
  assert.equal(mine().length, 0, 'the client is not sent the monthly wording');
  assert.equal(toOwner().length, 1);
  assert.match(toOwner()[0].text, /Bayside Barber/);
  assert.ok(toOwner()[0].text.includes(pack.day(ends)));
  assert.ok(fake.rows('risk_flags').find((f) => /^gate:trialend:/.test(f.source_id)));
  out = await triggers.run({ now: NOW + 3 * HOUR });
  assert.equal(out.gate, 0); assert.equal(toOwner().length, 1, 'told once, not every run');
});

/* ------------------------------------------------------------------ cancellation */
test('cancelled before going live (F5-D): the owner hears at once; the client hears when the refund is a fact, or when the owner says none is due', async () => {
  const p = seed();
  const sub = { id: 'sub_1', status: 'canceled', canceled_at: Math.floor(NOW / 1000), ended_at: Math.floor(NOW / 1000) };
  const r = await triggers.cancellation(p, sub, { source: 'the Cancel plan button in their dashboard', now: NOW });
  assert.equal(r.status, 'held');
  assert.ok(p.cancelled_at && p.cancel_effective_at, 'the cancellation is on the record');
  assert.equal(toOwner().length, 1);
  assert.match(toOwner()[0].subject, /^Cancelled: Bayside Barber/);
  assert.equal(toOwner()[0].replyTo, 'sam@bayside.example');
  assert.equal(mine().length, 0, 'no refund is promised by code');
  // Stripe reports the same cancellation again: no second note, no second flag.
  await triggers.cancellation(p, sub, { now: NOW + 1000 });
  assert.equal(toOwner().length, 1); assert.equal(log('F5D').length, 1);
  // The owner refunds in Stripe: the confirmation states the refund as a fact.
  fake.rows('payments').push({ business_id: OWN, kind: 'refund', amount_cents: 95000, occurred_at: iso(NOW + DAY), stripe_object_id: 're_1' });
  const again = await triggers.retry(log('F5D')[0]);
  assert.equal(again.status, 'sent');
  const t = mine()[0].text;
  clean(t);
  assert.match(t, /\$950/); assert.ok(t.includes(pack.day(iso(NOW + DAY))));
  assert.match(t, /domain/i);
});

test('F5-D with no refund is the owner\'s decision, made on the client\'s page', async () => {
  const p = seed({ cancelled_at: iso(NOW), cancel_effective_at: iso(NOW), plan_status: 'inactive' });
  const post = (body) => ({ httpMethod: 'POST', headers: { authorization: 'Bearer tok_adm' }, body: JSON.stringify(body) });
  const r = await adminClient.run(post({ action: 'email_send', business_id: OWN, template: 'F5D', no_refund: true }), { sendEmail: email.sendEmail });
  assert.equal(r.statusCode, 200, r.body);
  const t = mine()[0].text;
  clean(t);
  assert.match(t, /\$950/); assert.ok(t.includes(pack.day(p.build_fee_paid_at)));
  assert.equal(log('F5D')[0].event_key, triggers.cancelKey(p));
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'email.owner_send'));
  // A client who went live gets F5-A or F5-B, never this one.
  p.go_live_at = iso(NOW - DAY);
  assert.equal((await adminClient.run(post({ action: 'email_send', business_id: OWN, template: 'F5D', no_refund: true }), { sendEmail: email.sendEmail })).statusCode, 409);
  // Nobody who hasn't cancelled gets a cancellation email.
  Object.assign(p, { cancelled_at: null, go_live_at: null });
  assert.equal((await adminClient.run(post({ action: 'email_send', business_id: OWN, template: 'F5D', no_refund: true }), { sendEmail: email.sendEmail })).statusCode, 409);
  assert.equal(mine().length, 1);
});

test('files on exit (Dec 16 rule): unlocked once the build-only price is paid in total; before that the email states the balance; 60 days, read from the record', async () => {
  // A. One-pager on Lead Catch, 7 paid months in: $950 + 7 × $150 = $2,000, past the $1,950 build-only price.
  const end = Math.floor((NOW + 12 * DAY) / 1000);
  const p = seed({ go_live_at: iso(NOW - 260 * DAY), trial_ends_at: iso(NOW - 230 * DAY), build_fee_paid_at: iso(NOW - 270 * DAY) });
  for (let i = 0; i < 7; i++) fake.rows('payments').push({ business_id: OWN, kind: 'invoice_paid', amount_cents: 15000, occurred_at: iso(NOW - (230 - 30 * i) * DAY), stripe_object_id: 'in_a' + i });
  await triggers.cancellation(p, { id: 'sub_1', status: 'active', cancel_at_period_end: true, current_period_end: end }, { source: 'the Cancel plan button in their dashboard', now: NOW });
  let t = mine()[0].text;
  clean(t);
  assert.match(t, /Your complete site files are unlocked/);
  assert.match(t, /within 7 days of your reply/);
  assert.ok(t.includes(pack.day(Date.parse(p.cancelled_at) + 60 * DAY)), 'the window ends 60 days after the cancellation on the record');
  assert.doesNotMatch(t, /remaining balance/, 'nothing left to pay once the build-only price is reached');

  // B. One paid month in: $950 + $150 = $1,100 paid, so $850 is left to reach $1,950.
  fake.reset(); sent.length = 0;
  const q = seed({ go_live_at: iso(NOW - 35 * DAY), trial_ends_at: iso(NOW - 5 * DAY), build_fee_paid_at: iso(NOW - 45 * DAY) });
  fake.rows('payments').push({ business_id: OWN, kind: 'invoice_paid', amount_cents: 15000, occurred_at: iso(NOW - 5 * DAY), stripe_object_id: 'in_2' });
  const end2 = Math.floor((NOW + 25 * DAY) / 1000);
  await triggers.cancellation(q, { id: 'sub_2', status: 'active', cancel_at_period_end: true, current_period_end: end2 }, { source: 'the Cancel plan button in their dashboard', now: NOW });
  t = mine()[0].text;
  clean(t);
  assert.doesNotMatch(t, /files are unlocked/, 'one paid month no longer unlocks the files');
  assert.match(t, /Your site files unlock once you've paid the build-only price in total\. Your remaining balance is \$850\./);
  assert.match(t, /Your domain stays yours either way/);
  assert.ok(t.includes(pack.day(Date.parse(q.cancelled_at) + 60 * DAY)));

  // The free month and a setup fee never count: only invoices from the day billing began.
  const facts = await triggers.cancelFacts({ ...q, trial_ends_at: iso(NOW + 5 * DAY) }, fake.db);
  assert.equal(facts.files.remainingCents, 100000, 'the same $150 before billing began is not a plan month');

  // The sentences themselves: unlocked, a balance to pay, and nothing said when a fact is missing.
  const when = { files_offer_expiry_date: 'February 14, 2027' };
  assert.match(pack.filesLine({ unlocked: false, files_balance: '$850', ...when }), /remaining balance is \$850\. Pay it within 60 days of cancelling \(by February 14, 2027\) and the files are yours; after that date we may delete them\./);
  assert.match(pack.filesLine({ unlocked: true, ...when }), /Reply within 60 days of cancelling \(by February 14, 2027\); after that date we may delete them\./);
  assert.equal(pack.filesLine({ unlocked: true }), null, 'no date on the record, no promise');
  assert.equal(pack.filesLine({ unlocked: false, ...when }), null, 'no balance on the record, no promise');
});

test('cancelled inside the first 30 days (F5-B): waits for the refund, then states it, the files balance and the 60-day date', async () => {
  const ends = iso(NOW + 10 * DAY);
  const p = seed({ go_live_at: iso(NOW - 20 * DAY), trial_ends_at: ends });
  const sub = { id: 'sub_1', status: 'canceled', canceled_at: Math.floor(NOW / 1000), ended_at: Math.floor(NOW / 1000) };
  const r = await triggers.cancellation(p, sub, { now: NOW });
  assert.equal(r.status, 'held'); assert.ok(r.missing.includes('refund_amount'));
  assert.match(toOwner()[0].text, /refund it in Stripe/);
  assert.equal(mine().length, 0);
  fake.rows('payments').push({ business_id: OWN, kind: 'refund', amount_cents: 95000, occurred_at: iso(NOW + 2 * HOUR), stripe_object_id: 're_2' });
  assert.equal((await triggers.retry(log('F5B')[0])).status, 'sent');
  const t = mine()[0].text;
  clean(t);
  assert.match(t, /\$950/);
  assert.match(t, /Your remaining balance is \$1,950\./, 'the build fee came back, so the whole build-only price is left to pay for the files');
  assert.doesNotMatch(t, /one month at your plan rate/);
  assert.ok(t.includes(pack.day(Date.parse(p.cancelled_at) + 60 * DAY)), 'the offer ends 60 days after cancelling');
  assert.equal(log('F5A').length, 0);
});

test('cancelled with a paid period running (F5-A): confirms the end date at once; the webhook echo sends nothing more', async () => {
  const end = Math.floor((NOW + 12 * DAY) / 1000);
  const p = seed({ go_live_at: iso(NOW - 80 * DAY), trial_ends_at: iso(NOW - 50 * DAY) });
  fake.rows('payments').push({ business_id: OWN, kind: 'invoice_paid', amount_cents: 15000, occurred_at: iso(NOW - 50 * DAY), stripe_object_id: 'in_1' });
  const sub = { id: 'sub_1', status: 'active', cancel_at_period_end: true, current_period_end: end };
  const r = await triggers.cancellation(p, sub, { source: 'the Cancel plan button in their dashboard', now: NOW });
  assert.equal(r.status, 'sent');
  assert.equal(p.cancel_effective_at, iso(end * 1000));
  const t = mine()[0].text;
  clean(t);
  assert.ok(t.includes(pack.day(iso(end * 1000))));
  assert.doesNotMatch(t, /refund/i, 'nothing about a refund after the window');
  assert.equal(toOwner().length, 1);
  const echo = await triggers.cancellation(p, sub, { now: NOW + 5000 });
  assert.equal(echo.status, 'duplicate');
  assert.equal(mine().length, 1); assert.equal(toOwner().length, 1);
  // They change their mind, then cancel again later: that is a new cancellation with its own email.
  assert.equal(await triggers.uncancelled(p), true);
  assert.equal(p.cancelled_at, null);
  await triggers.cancellation(p, sub, { now: NOW + 2 * DAY });
  assert.equal(mine().length, 2); assert.equal(toOwner().length, 2);
});

test('Front Desk cancelled after the site went live but before the phone line did: held for the owner to write', async () => {
  const p = seed({ id: FD, email: 'lee@harbor.example', owner_first_name: 'Lee', plan: 'front_desk', locked_rate_cents: 55000, go_live_at: iso(NOW - 5 * DAY), trial_ends_at: iso(NOW + 25 * DAY) });
  fake.rows('client_setup').push({ business_id: FD, front_desk_status: 'setting_up' });
  const r = await triggers.cancellation(p, { id: 'sub_9', status: 'canceled', ended_at: Math.floor(NOW / 1000) }, { now: NOW });
  assert.equal(r.status, 'held');
  assert.equal(mine('lee@harbor.example').length, 0);
  assert.match(log().find((x) => x.status === 'held').reason, /phone line/);
});

test('F12: a client who writes about cancelling or a refund reaches the owner; nothing answers the client', async () => {
  const p = seed();
  assert.equal((await triggers.cancelMention(p, 'Can you change my hours to 9-5?', 'f12:msg:1')).status, 'none');
  const r = await triggers.cancelMention(p, 'I think I want to cancel, how do refunds work?', 'f12:msg:2');
  assert.equal(r.status, 'sent');
  assert.equal(mine().length, 0);
  assert.equal(toOwner().length, 1);
  assert.equal(toOwner()[0].replyTo, 'sam@bayside.example');
  assert.match(toOwner()[0].text, /> I think I want to cancel/);
  assert.equal((await triggers.cancelMention(p, 'I think I want to cancel, how do refunds work?', 'f12:msg:2')).status, 'duplicate');
});

/* ------------------------------------------------------------------ the scheduled run */
test('the run: F2 two days after F1 while something is missing, once; nothing once everything has arrived', async () => {
  seed();
  fake.rows('client_setup').push({ business_id: OWN, intake: { logo: iso(NOW) } });
  fake.rows('email_sends').push({ id: 'f1', template: 'F1', event_key: 'paid:cs_1', business_id: OWN, status: 'sent', sent_at: iso(NOW - 2 * DAY - HOUR), created_at: iso(NOW - 2 * DAY - HOUR) });
  let out = await triggers.run({ now: NOW });
  assert.equal(out.sent.F2, 1);
  const t = mine()[0].text;
  clean(t);
  assert.match(t, /- Photos of your work/); assert.match(t, /- Your services list/);
  assert.doesNotMatch(t, /- Your logo/, 'what has arrived is not asked for again');
  out = await triggers.run({ now: NOW + 3 * HOUR });
  assert.equal(out.sent.F2, undefined); assert.equal(mine().length, 1);
  // Another client: everything is in, so no F2 at all.
  sent = []; fake.tables.email_sends = [{ id: 'f1', template: 'F1', event_key: 'paid:cs_1', business_id: OWN, status: 'sent', sent_at: iso(NOW - 3 * DAY), created_at: iso(NOW - 3 * DAY) }];
  fake.rows('client_setup')[0].intake = { logo: iso(NOW), photos: iso(NOW), services: iso(NOW) };
  await triggers.run({ now: NOW });
  assert.equal(mine().length, 0);
  // Too soon (a day after F1): nothing.
  fake.tables.email_sends[0].sent_at = iso(NOW - DAY); fake.rows('client_setup')[0].intake = {};
  await triggers.run({ now: NOW });
  assert.equal(mine().length, 0);
});

test('the run: the domain reminder, a waiting change preview, a domain renewal and an annual renewal each go once, from the record', async () => {
  const p = seed({ go_live_at: iso(NOW - 400 * DAY), trial_ends_at: iso(NOW - 370 * DAY), billing_interval: 'year', next_billing_date: iso(NOW + 40 * DAY), domain_hold: 'sunstead_registered' });
  fake.rows('client_setup').push({ business_id: OWN, site_url: 'https://bayside.example', dns_guide_url: 'https://sunsteadstudio.com/guides/dns', domain_renews_at: iso(NOW + 20 * DAY).slice(0, 10) });
  fake.rows('email_sends').push({ id: 'f3', template: 'F3', event_key: `f3:${OWN}`, business_id: OWN, status: 'sent', sent_at: iso(NOW - 3 * DAY), created_at: iso(NOW - 3 * DAY) });
  fake.rows('requests').push({ id: 'req1', account_id: OWN, title: 'New service page', status: 'preview_ready', updated_at: iso(NOW - HOUR) });
  fake.rows('email_sends').push({ id: 'st', template: 'statusChange', event_key: `status:req1:preview_ready:${NOW - 3 * DAY}`, business_id: OWN, status: 'sent', sent_at: iso(NOW - 3 * DAY), created_at: iso(NOW - 3 * DAY) });
  const out = await triggers.run({ now: NOW });
  assert.deepEqual(Object.keys(out.sent).sort(), ['F3R', 'F7', 'F8', 'F9']);
  for (const m of mine()) clean(m.text);
  const by = (id) => mine().find((m) => m.subject === log(id)[0].subject).text;
  assert.match(by('F3R'), /https:\/\/sunsteadstudio\.com\/guides\/dns/);
  assert.match(by('F7'), /New service page/);
  assert.ok(by('F7').includes(pack.day(iso(NOW - 3 * DAY))), 'ready since its Preview-ready email, not since the last comment');
  assert.match(by('F8'), /bayside\.example/); assert.ok(by('F8').includes(pack.day(fake.rows('client_setup')[0].domain_renews_at)));
  assert.match(by('F9'), /\$1,500/); assert.ok(by('F9').includes(pack.day(p.next_billing_date)));
  const before = mine().length;
  await triggers.run({ now: NOW + 3 * HOUR });
  assert.equal(mine().length, before, 'each went once');
  // A client-owned domain gets no renewal notice from us.
  sent = []; fake.tables.email_sends = fake.rows('email_sends').filter((r) => r.template !== 'F8'); p.domain_hold = 'client_owned';
  const again = await triggers.run({ now: NOW + 6 * HOUR });
  assert.equal(again.sent.F8, undefined);
});

test('the run: last week\'s fixed outages go out on Monday in one email per client; a held email is tried again with today\'s facts', async () => {
  const MONDAY = Date.UTC(2026, 11, 21, 15, 0, 0);
  const p = seed({ go_live_at: iso(MONDAY - 200 * DAY), trial_ends_at: iso(MONDAY - 170 * DAY), owner_first_name: '' });
  fake.rows('client_setup').push({ business_id: OWN, site_url: 'https://bayside.example', domain_connected_at: iso(MONDAY - 200 * DAY) });
  fake.rows('incidents').push({ id: 1, business_id: OWN, kind: 'site_down', opened_at: iso(MONDAY - 4 * DAY), closed_at: iso(MONDAY - 4 * DAY + HOUR) });
  fake.rows('incidents').push({ id: 2, business_id: OWN, kind: 'site_down', opened_at: iso(MONDAY - 2 * DAY), closed_at: iso(MONDAY - 2 * DAY + HOUR) });
  // Not Monday: nothing.
  await triggers.run({ now: MONDAY - 2 * DAY + 2 * HOUR });
  assert.equal(log('F6').length, 0);
  // Monday, but no first name on record: held and flagged, not sent.
  let out = await triggers.run({ now: MONDAY });
  assert.equal(out.held, 1); assert.equal(mine().length, 0);
  log('F6')[0].created_at = iso(MONDAY); // the stand-in database stamps rows with the real clock
  // The name is filled in; the next run sends the same event.
  p.owner_first_name = 'Sam';
  out = await triggers.run({ now: MONDAY + 3 * HOUR });
  assert.equal(out.retried, 1);
  assert.equal(mine().length, 1);
  clean(mine()[0].text);
  assert.equal((mine()[0].text.match(/unreachable/g) || []).length, 2, 'both outages in the one email');
  await triggers.run({ now: MONDAY + 6 * HOUR });
  assert.equal(mine().length, 1);
});

test('the daily digest: counts client emails by text, counts lead alerts from the leads, lists what is held; once a day', async () => {
  seed();
  seed({ id: FD, email: 'lee@harbor.example', business_name: 'Harbor Plumbing', owner_first_name: 'Lee', go_live_at: iso(NOW - 90 * DAY), trial_ends_at: iso(NOW - 60 * DAY) });
  const row = (template, status, over = {}) => fake.rows('email_sends').push({ id: `${template}-${Math.random()}`, template, event_key: `${template}:${Math.random()}`, business_id: OWN, status, created_at: iso(NOW - 5 * HOUR), sent_at: status === 'sent' ? iso(NOW - 5 * HOUR) : null, ...over });
  row('F1', 'sent'); row('F4', 'sent'); row('F4', 'sent', { business_id: FD });
  row('F2', 'held', { reason: 'missing: first' });
  row('F1', 'sent', { created_at: iso(NOW - 3 * DAY), sent_at: iso(NOW - 3 * DAY) }); // older than a day: not counted
  row('ownerCancelled', 'sent'); // a note to the owner is not a client email
  fake.rows('leads').push({ business_id: FD, classification: 'real', received_at: iso(NOW - 2 * HOUR) }, { business_id: FD, classification: 'spam', received_at: iso(NOW - 3 * HOUR) }, { business_id: FD, classification: 'test', received_at: iso(NOW - 4 * HOUR) });
  const r = await triggers.digest({ now: NOW });
  assert.equal(r.status, 'sent');
  const d = toOwner()[0];
  assert.equal(d.subject, 'Sunstead daily digest: 3 sent, 1 held');
  assert.match(d.text, /Emails to clients in the last 24 hours: 3/);
  assert.match(d.text, /- Payment in: what we need \(F1\): 1/);
  assert.match(d.text, /- Site is live \(F4\): 2/);
  assert.match(d.text, /Lead alerts forwarded: 2 \(plus 1 test probe, never counted as leads\)/);
  assert.match(d.text, /Held, not sent \(1\):\n- Bayside Barber: Still need a few things \(F2\) \(missing: first\)/);
  assert.match(d.text, /Onboarding stalled:\n- /, 'the paid client who is not live after 20 days is named');
  assert.equal((await triggers.digest({ now: NOW + HOUR })).status, 'duplicate');
  assert.equal(toOwner().length, 1);
});

test('the daily digest: "today" items every day, the small ones and the board on Mondays, "now" items only counted', async () => {
  const flag = (over) => fake.rows('risk_flags').push({ id: fake.rows('risk_flags').length + 1, kind: 'other', resolved_at: null, tier: null, opened_at: iso(NOW - HOUR), ...over });
  flag({ source_id: 'pod:site.health:bayside', tier: 'today', title: 'Bayside Barber: the page /privacy/ did not answer (HTTP 404)' });
  flag({ kind: 'payment_failed', source_id: 'in_1', title: 'Bayside Barber: payment of $150 failed' });
  flag({ kind: 'google_missing', source_id: OWN, title: 'Bayside Barber: Google Analytics not connected' });
  flag({ source_id: 'pod:form.test:bayside', tier: 'today', title: 'Closed already', resolved_at: iso(NOW - HOUR) });
  fake.rows('vulnerabilities').push({ id: 1, severity: 'urgent', title: 'A', status: 'open' }, { id: 2, severity: 'minor', title: 'B', status: 'fix_claimed' }, { id: 3, severity: 'soon', title: 'C', status: 'verified' });

  await triggers.digest({ now: NOW });   // a Wednesday
  let text = toOwner()[0].text;
  assert.match(text, /Needs you today \(1\):\n- Bayside Barber: the page \/privacy\/ did not answer \(HTTP 404\)/);
  assert.match(text, /Still open from earlier alerts: 1 \(each was emailed to you when it was found\)\./);
  assert.doesNotMatch(text, /small things|Vulnerability board|Closed already|Google Analytics not connected/);

  sent = [];
  await triggers.digest({ now: NOW + 5 * DAY });   // the Monday after
  text = toOwner()[0].text;
  assert.match(text, /This week's small things \(1\):\n- Bayside Barber: Google Analytics not connected/);
  assert.match(text, /Vulnerability board: 2 open \(1 urgent, 0 fix soon, 0 small, 1 minor\)\. Owner view → Fleet → Board\./);
});

/* ------------------------------------------------------------------ the Cancel plan button */
const cancelCall = (body, stripeLog, sub, stepUp = true) => {
  if (stepUp) fake.tables.auth_step_ups = [{ user_id: OWN, method: 'password', until: iso(Date.now() + 5 * 60000) }];
  else fake.tables.auth_step_ups = [];
  const stripeRequest = async (method, p, params) => {
    stripeLog.push([method, p, params || null]);
    if (method === 'GET') return sub;
    if (method === 'DELETE') return { ...sub, status: 'canceled', canceled_at: Math.floor(NOW / 1000), ended_at: Math.floor(NOW / 1000) };
    if (params && params.cancel_at_period_end === 'true') return { ...sub, cancel_at_period_end: true };
    return { ...sub, cancel_at_period_end: false };
  };
  return planCancel.handler({ httpMethod: 'POST', headers: { authorization: 'Bearer tok_own' }, body: JSON.stringify(body) }, {}, { stripeRequest, now: NOW });
};
const body = (r) => JSON.parse(r.body);

test('Cancel plan, before any monthly charge: says what happens with the end date and the files balance, two taps, stops the plan today', async () => {
  const ends = iso(NOW + 10 * DAY);
  const p = seed({ go_live_at: iso(NOW - 20 * DAY), trial_ends_at: ends });
  const sub = { id: 'sub_1', status: 'trialing', trial_end: Math.floor(Date.parse(ends) / 1000), current_period_end: Math.floor(Date.parse(ends) / 1000) };
  const calls = [];
  let r = await cancelCall({ action: 'look' }, calls, sub);
  assert.equal(r.statusCode, 200);
  assert.equal(body(r).can, true); assert.equal(body(r).mode, 'now');
  assert.ok(body(r).lines[0].includes(pack.day(ends)), 'the refund deadline is the date on record');
  assert.match(body(r).lines.join(' '), /build fee is refunded/);
  assert.equal(calls.filter((c) => c[0] !== 'GET').length, 0, 'looking changes nothing');
  // The first tap shows the date service ends and the files balance, read from the record.
  assert.equal(body(r).endsOn, 'today');
  assert.ok(body(r).balance, 'a live site has a files line');
  assert.match(body(r).lines.join(' '), body(r).balance.known ? /Files balance: \$[\d,]+\./ : /files balance isn't on record yet/);
  assert.match(body(r).lines.join(' '), /Your domain stays yours\./);
  r = await cancelCall({ action: 'cancel' }, calls, sub);
  assert.equal(r.statusCode, 400, 'the second tap carries the confirmation');
  assert.equal(calls.filter((c) => c[0] !== 'GET').length, 0);
  // Two taps (owner, Dec 17, 2026): no password or code is asked for a cancel.
  r = await cancelCall({ action: 'cancel', confirm: 'CANCEL' }, calls, sub, false);
  assert.equal(r.statusCode, 200, r.body);
  // The cancel is in the agreement log, against the Cancellation page of that day and its hash.
  const logged = fake.rows('agreements').filter((a) => a.kind === 'cancelled');
  assert.equal(logged.length, 1);
  assert.equal(logged[0].document, 'cancellation'); assert.equal(logged[0].method, 'portal');
  assert.equal(logged[0].version, require('../netlify/lib/legal').LEGAL.cancellation.version);
  assert.equal(logged[0].hash, require('../netlify/lib/legal-text').hash('cancellation'));
  assert.match(logged[0].detail, /Service ends today/);
  assert.equal(body(r).cancelled, true); assert.equal(body(r).mode, 'now');
  assert.deepEqual(calls.filter((c) => c[0] !== 'GET').map((c) => [c[0], c[1]]), [['DELETE', 'subscriptions/sub_1']]);
  assert.equal(p.plan_status, 'inactive'); assert.ok(p.cancelled_at);
  assert.equal(toOwner().length, 1);
  assert.match(toOwner()[0].text, /Cancel plan button in their dashboard/);
  assert.equal(log('F5B')[0].status, 'held', 'the client\'s confirmation waits for the refund to be a fact');
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'billing.cancel_requested' && a.outcome === 'done'));
});

test('Cancel plan, with a paid period running: runs to the end of what is paid for, and can be taken back', async () => {
  const end = Math.floor((NOW + 12 * DAY) / 1000);
  const p = seed({ go_live_at: iso(NOW - 80 * DAY), trial_ends_at: iso(NOW - 50 * DAY) });
  const sub = { id: 'sub_1', status: 'active', current_period_end: end };
  const calls = [];
  let r = await cancelCall({ action: 'look' }, calls, sub);
  assert.equal(body(r).mode, 'period_end'); assert.equal(body(r).endsOn, pack.day(iso(end * 1000)));
  r = await cancelCall({ action: 'cancel', confirm: 'CANCEL' }, calls, sub);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(calls.filter((c) => c[0] === 'POST').map((c) => c[2]), [{ cancel_at_period_end: 'true' }]);
  assert.equal(p.plan_status, 'active', 'the plan keeps running to the end of the paid period');
  assert.equal(p.cancel_effective_at, iso(end * 1000));
  assert.equal(mine().length, 1, 'F5-A confirms the end date');
  // Already cancelled: a second cancel changes nothing; "Keep my plan" undoes it.
  const cancelled = { ...sub, cancel_at_period_end: true };
  r = await cancelCall({ action: 'cancel', confirm: 'CANCEL' }, calls, cancelled);
  assert.equal(r.statusCode, 409);
  r = await cancelCall({ action: 'look' }, calls, cancelled);
  assert.equal(body(r).why, 'already'); assert.equal(body(r).canKeep, true);
  r = await cancelCall({ action: 'keep' }, calls, cancelled);
  assert.equal(r.statusCode, 200); assert.equal(body(r).kept, true);
  assert.deepEqual(calls[calls.length - 1][2], { cancel_at_period_end: 'false' });
  assert.equal(p.cancelled_at, null); assert.equal(p.cancel_effective_at, null);
  assert.ok(toOwner().find((m) => /^Kept their plan/.test(m.subject)));
  assert.deepEqual(fake.rows('agreements').map((a) => a.kind), ['cancelled', 'cancel_withdrawn'], 'the cancel and the change of mind are both on the log');
  // Nothing to keep when nothing is pending.
  assert.equal((await cancelCall({ action: 'keep' }, calls, sub)).statusCode, 409);
});

test('Cancel plan: only the account owner, only with a plan; a Stripe refusal changes nothing', async () => {
  const p = seed({ go_live_at: iso(NOW - 80 * DAY), trial_ends_at: iso(NOW - 50 * DAY) });
  const calls = [];
  // Not signed in.
  assert.equal((await planCancel.handler({ httpMethod: 'POST', headers: {}, body: '{}' }, {}, {})).statusCode, 401);
  // A team member (staff) cannot cancel.
  users.tok_staff = { id: 'staff-1', email: 'staff@bayside.example' };
  fake.rows('profiles').push({ id: 'staff-1', email: 'staff@bayside.example', is_admin: false });
  assert.equal((await planCancel.handler({ httpMethod: 'GET', headers: { authorization: 'Bearer tok_own' } }, {}, {})).statusCode, 405);
  // No subscription on file.
  p.stripe_subscription_id = null;
  let r = await cancelCall({ action: 'look' }, calls, null);
  assert.equal(body(r).can, false); assert.equal(body(r).why, 'no_plan');
  p.stripe_subscription_id = 'sub_1';
  // Stripe refuses: an honest error, nothing written, no email.
  fake.tables.auth_step_ups = [{ user_id: OWN, method: 'password', until: iso(Date.now() + 5 * 60000) }];
  const stripeRequest = async (method) => { if (method === 'GET') return { id: 'sub_1', status: 'active', current_period_end: Math.floor((NOW + 5 * DAY) / 1000) }; throw new Error('Stripe is down'); };
  r = await planCancel.handler({ httpMethod: 'POST', headers: { authorization: 'Bearer tok_own' }, body: JSON.stringify({ action: 'cancel', confirm: 'CANCEL' }) }, {}, { stripeRequest, now: NOW });
  assert.equal(r.statusCode, 502);
  assert.match(body(r).error, /nothing changed/);
  assert.equal(p.cancelled_at, null); assert.equal(sent.length, 0);
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'billing.cancel_requested' && a.outcome === 'failed'));
});

test('Cancel plan: 5 cancellations or take-backs a day per account; the sixth is refused and touches nothing', async () => {
  const end = Math.floor((NOW + 12 * DAY) / 1000);
  const p = seed({ go_live_at: iso(NOW - 80 * DAY), trial_ends_at: iso(NOW - 50 * DAY) });
  const sub = { id: 'sub_1', status: 'active', current_period_end: end };
  const cancelled = { ...sub, cancel_at_period_end: true };
  const calls = [];
  // Looking, and a cancel that would be refused anyway, are never counted.
  await cancelCall({ action: 'look' }, calls, sub);
  assert.equal((await cancelCall({ action: 'keep' }, calls, sub)).statusCode, 409);
  assert.equal(fake.rows('rate_events').filter((r) => r.bucket === 'plan.cancel').length, 0);
  for (let i = 0; i < 5; i++) {
    const r = i % 2 === 0 ? await cancelCall({ action: 'cancel', confirm: 'CANCEL' }, calls, sub) : await cancelCall({ action: 'keep' }, calls, cancelled);
    assert.equal(r.statusCode, 200, `change ${i + 1} of 5: ${r.body}`);
  }
  assert.equal(fake.rows('rate_events').filter((r) => r.bucket === 'plan.cancel').length, 5);
  const before = { stripe: calls.filter((c) => c[0] !== 'GET').length, mail: sent.length, cancelled_at: p.cancelled_at };
  const sixth = await cancelCall({ action: 'keep' }, calls, cancelled);
  assert.equal(sixth.statusCode, 429, sixth.body);
  assert.equal(body(sixth).error, 'rate_limited'); assert.match(body(sixth).message, /this account\. Try again in /);
  assert.ok(Number(sixth.headers['Retry-After']) > 0);
  assert.deepEqual({ stripe: calls.filter((c) => c[0] !== 'GET').length, mail: sent.length, cancelled_at: p.cancelled_at }, before);
});

/* ------------------------------------------------------------------ the owner's tools */
const adm = (b) => adminClient.run({ httpMethod: 'POST', headers: { authorization: 'Bearer tok_adm' }, body: JSON.stringify(b) }, { sendEmail: email.sendEmail });

test('owner: the record the emails read is edited on the client\'s page, validated and audit-logged', async () => {
  const p = seed({ domain_hold: null, build_fee_cents: null });
  fake.rows('client_setup').push({ business_id: OWN, intake: {} });
  let r = await adm({ action: 'client_facts', business_id: OWN, build_fee_dollars: 'lots' });
  assert.equal(r.statusCode, 422);
  r = await adm({ action: 'client_facts', business_id: OWN, review_url: 'http://insecure.example/x' });
  assert.equal(r.statusCode, 422);
  r = await adm({ action: 'client_facts', business_id: OWN, domain: 'https://Bayside.example/', domain_hold: 'sunstead_registered', domain_renews_on: '2027-06-01', build_fee_dollars: '$1,950', build_fee_paid_on: '2026-12-01', dns_guide_url: 'https://sunsteadstudio.com/guides/dns' });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(p.domain, 'bayside.example'); assert.equal(p.domain_hold, 'sunstead_registered'); assert.equal(p.build_fee_cents, 195000);
  const setup = fake.rows('client_setup')[0];
  assert.equal(setup.domain_renews_at, '2027-06-01'); assert.equal(setup.dns_guide_url, 'https://sunsteadstudio.com/guides/dns');
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'client.facts'));
  // What has arrived for the build.
  r = await adm({ action: 'intake', business_id: OWN, item: 'photos', on: true });
  assert.equal(r.statusCode, 200);
  assert.ok(fake.rows('client_setup')[0].intake.photos);
  assert.equal(fake.rows('client_setup')[0].dns_guide_url, 'https://sunsteadstudio.com/guides/dns', 'ticking intake keeps the rest of the row');
  assert.equal((await adm({ action: 'intake', business_id: OWN, item: 'cat', on: true })).statusCode, 422);
  r = await adm({ action: 'intake', business_id: OWN, item: 'photos', on: false });
  assert.equal(fake.rows('client_setup')[0].intake.photos, undefined);
  // Before the migration the record cannot be written, and it says so.
  delete p.domain_hold;
  r = await adm({ action: 'client_facts', business_id: OWN, domain: 'x.example' });
  assert.equal(r.statusCode, 409); assert.match(JSON.parse(r.body).error, /migration-finish-dec13\.sql/);
});

test('owner: the domain step (F3) goes only after the DNS copy is confirmed and a guide is on record', async () => {
  seed();
  fake.rows('client_setup').push({ business_id: OWN, site_url: 'https://bayside.example' });
  let r = await adm({ action: 'email_send', business_id: OWN, template: 'F3' });
  assert.equal(r.statusCode, 422); assert.match(JSON.parse(r.body).error, /MX/);
  r = await adm({ action: 'email_send', business_id: OWN, template: 'F3', dns_copied: true });
  assert.equal(r.statusCode, 422); assert.match(JSON.parse(r.body).error, /guide/);
  assert.equal(sent.length, 0);
  fake.rows('client_setup')[0].dns_guide_url = 'https://sunsteadstudio.com/guides/dns';
  r = await adm({ action: 'email_send', business_id: OWN, template: 'F3', dns_copied: true });
  assert.equal(r.statusCode, 200, r.body);
  assert.ok(fake.rows('client_setup')[0].dns_copied_at, 'the confirmation is recorded with its time');
  const t = mine()[0].text;
  clean(t);
  assert.match(mine()[0].subject, /bayside\.example/);
  assert.match(t, /https:\/\/sunsteadstudio\.com\/guides\/dns/);
  // Pressing it twice sends nothing more.
  r = await adm({ action: 'email_send', business_id: OWN, template: 'F3', dns_copied: true });
  assert.equal(r.statusCode, 409); assert.equal(mine().length, 1);
  // A template that isn't the owner's to start is refused.
  assert.equal((await adm({ action: 'email_send', business_id: OWN, template: 'F4' })).statusCode, 422);
  assert.equal((await adm({ action: 'email_send', business_id: OWN, template: 'trialEnding' })).statusCode, 422);
});

test('owner: a held email shows on the client\'s page with its reason; Send now and Dismiss work once', async () => {
  const p = seed({ owner_first_name: '' });
  await mailer.send('F2', { to: p.email, fields: { first: '', missing_items: '- Your logo' }, eventKey: `f2:${OWN}`, businessId: OWN });
  await mailer.send('F7', { to: p.email, fields: { first: '', request_title: 'Hours', date: 'December 1, 2026' }, eventKey: 'f7:r1', businessId: OWN });
  let d = await consoleLib.client(OWN, { now: new Date(NOW) });
  assert.equal(d.emails.length, 2);
  assert.ok(d.emails.every((e) => e.status === 'held' && e.why === 'Waiting on their first name'));
  assert.equal(d.emails.find((e) => e.template === 'F2').label, 'Still need a few things (F2)');
  assert.equal(d.facts.build_type, 'one-pager');
  // Send now with the name still missing: still held, and it says what is missing.
  const f2 = log('F2')[0], f7 = log('F7')[0];
  let r = await adm({ action: 'email_retry', id: f2.id });
  assert.equal(r.statusCode, 409); assert.deepEqual(JSON.parse(r.body).missing, ['first']);
  p.owner_first_name = 'Sam';
  fake.rows('client_setup').push({ business_id: OWN, intake: {} });
  r = await adm({ action: 'email_retry', id: f2.id });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(mine().length, 1);
  assert.equal((await adm({ action: 'email_retry', id: f2.id })).statusCode, 409, 'already gone');
  r = await adm({ action: 'email_dismiss', id: f7.id });
  assert.equal(r.statusCode, 200);
  assert.equal(log('F7')[0].status, 'dismissed');
  assert.equal((await adm({ action: 'email_retry', id: f7.id })).statusCode, 409);
  assert.equal(mine().length, 1);
  for (const k of ['email.retry', 'email.dismissed']) assert.ok(fake.rows('audit_log').find((a) => a.kind === k), k);
  // A client who isn't an admin can't reach any of it.
  const asClient = await adminClient.run({ httpMethod: 'POST', headers: { authorization: 'Bearer tok_own' }, body: JSON.stringify({ action: 'email_dismiss', id: f2.id }) }, {});
  assert.equal(asClient.statusCode, 403);
});

/* ------------------------------------------------------------------ what the pages carry */
test('the dashboard has the Cancel plan button the emails promise, and old email links still open', () => {
  const plan = fs.readFileSync(path.join(ROOT, 'portal', 'views', 'plan.js'), 'utf8');
  assert.match(plan, /data-plan-cancel>Cancel plan</);
  assert.match(plan, /SS\.api\('plan-cancel', \{ action: 'look' \}\)/);
  assert.match(plan, /action: 'cancel', confirm: 'CANCEL'/);
  assert.match(plan, /data-plan-keep>Keep my plan</);
  assert.doesNotMatch(plan, /invoices or cancel/, 'Stripe\'s page is no longer where cancelling is sent');
  const shell = fs.readFileSync(path.join(ROOT, 'portal', 'shell.js'), 'utf8');
  assert.match(shell, /function normalise\(/);
  assert.match(shell, /takeAnchor: takeAnchor/);
  // The schedule is registered, and the function is on the deploy list.
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  assert.match(toml, /\[functions\."email-run"\]\s*\n\s*schedule = "19 \*\/3 \* \* \*"/);
  assert.ok(fs.existsSync(fn('email-run.js'))); assert.ok(fs.existsSync(fn('plan-cancel.js')));
});

test('every client-facing text in the pack carries the mailing address and no personal name; none promises texting', () => {
  const sample = { first: 'Sam', business_suffix: '', plan: 'Lead Catch', title: 'T', id: 'abc12345', status: 'in_progress', quoted_reply_text: '> hi', quoted_message_text: '> hi', names: ['a.png'], submitted_fields: 'Name: A',
    trial_end_date: 'January 15, 2027', monthly_rate: '$150', domain_line: 'D.', build_type: 'website', review_days: '10', free_month_line: 'F.', missing_items: '- x', domain: 'x.example', domain_step: 'S.', guide_link: 'https://x.example/g',
    business: 'B', site_address: 'https://x.example', first_charge_line: 'C.', end_date: 'January 1, 2027', files_line: 'F.', balance_line: 'B.', refund_amount: '$950', refund_date: 'January 2, 2027', charge_status_line: 'C.',
    refund_line: 'R.', no_refund_line: '', issue_list: '- x', request_title: 'T', date: 'January 1, 2027', renewal_date: 'January 1, 2027', annual_amount: '$1,500', build_only_fee: '$1,950', review_link: 'https://x.example/r', files_delivery_link: 'https://x.example/f', submitter_name: 'A',
    amount: '$150', invoice_date: 'January 13, 2027', paused_list: pack.pausedList('core'), cancel_date: 'February 12, 2027', effective_date: 'January 16, 2027', comp_line: pack.compLine('comp') };
  for (const id of pack.CLIENT_IDS) {
    const r = pack.render(id, sample);
    assert.equal(r.ok, true, `${id}: ${r.missing}`);
    assert.ok(r.text.includes(ADDRESS), `${id} carries the address`);
    assert.doesNotMatch(r.text, /\bNick\b/, `${id}: no personal name`);
    assert.doesNotMatch(`${r.subject} ${r.text}`, /\btext (?:you|message)|\bSMS\b|we(?:'ll| will) text/i, `${id}: no texting`);
    assert.doesNotMatch(`${r.subject} ${r.text}`, /ADA compliant|\bagency\b|guarantee/i, id);
  }
});
