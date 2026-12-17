// Dec 7 portal + admin rebuild: lead classification, the plan-gated portal-data function, the monthly
// report (honest zero, no revenue, PDF), billing events, Front Desk call storage, and the owner's admin
// tools (every action audit-logged). No network: Supabase is an in-memory stand-in, email is captured,
// Stripe and Google are never called. Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { makeFakeDb } = require('./helpers/fake-db');

const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const fn = (f) => path.join(ROOT, 'netlify', 'functions', f);

delete process.env.STRIPE_SECRET_KEY;
delete process.env.REPORTS_EMAIL;
delete process.env.GOOGLE_OAUTH_CLIENT_ID;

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

const leadRecord = require(lib('stations/product/lead-record.js'));
const R = require(path.join(ROOT, 'portal', 'lib', 'report-core.js'));
const { renderReport } = require(lib('report-pdf.js'));
const billing = require(lib('stations/billing/billing-events.js'));
const callRecord = require(lib('stations/frontdesk/call-record.js'));
const portalData = require(fn('portal-data.js')).handler;
const adminClient = require(fn('admin-client.js'));
const adminConsole = require(fn('admin-console.js')).handler;
const consoleLib = require(lib('admin-console.js'));

const OWN = '11111111-1111-4111-8111-111111111111';
const ADM = '22222222-2222-4222-8222-222222222222';
const FD = '33333333-3333-4333-8333-333333333333';

beforeEach(() => {
  fake.reset(); sent = [];
  users = { tok_own: { id: OWN }, tok_adm: { id: ADM }, tok_fd: { id: FD } };
  profiles = {
    [OWN]: { id: OWN, email: 'owner@example.com', business_name: 'Bayside Barber', owner_first_name: 'Sam', plan: 'core', plan_status: 'active', is_admin: false, created_at: '2026-09-01T00:00:00Z' },
    [FD]: { id: FD, email: 'fd@example.com', business_name: 'Harbor Plumbing (test)', owner_first_name: 'Lee', plan: 'front_desk', plan_status: 'active', is_admin: false, created_at: '2026-09-01T00:00:00Z' },
    [ADM]: { id: ADM, email: 'admin@example.com', plan: null, plan_status: 'none', is_admin: true },
  };
  fake.tables.profiles = Object.values(profiles);
});

const get = (token, params) => ({ httpMethod: 'GET', headers: token ? { authorization: `Bearer ${token}` } : {}, queryStringParameters: params });
const post = (token, body) => ({ httpMethod: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const out = (r) => JSON.parse(r.body);

/* ---------------- lead classification ---------------- */
test('leads: real, test, spam and duplicate are told apart; only real counts', () => {
  const c = (data, extra = {}) => {
    const payload = { data, site_url: 'https://bayside.example' };
    return leadRecord.classify({ payload, d: leadRecord.details(payload), recent: [], ...extra })[0];
  };
  assert.equal(c({ name: 'Ana Ruiz', email: 'ana@example.com', message: 'Need a fade on Saturday' }), 'real');
  assert.equal(c({ name: 'test', email: 'x@example.com', message: 'test' }), 'test');
  assert.equal(c({ name: 'Nick', email: 'nick@sunsteadstudio.com', message: 'checking the form' }), 'test');
  assert.equal(c({ name: 'Sam', email: 'owner@example.com', message: 'Is this working?' }, { owner: { ownerEmail: 'owner@example.com' } }), 'test', 'the owner testing their own form');
  assert.equal(c({ name: 'Rank Pro', email: 'r@example.com', message: 'We can get you on the first page of Google with backlinks' }), 'spam');
  assert.equal(c({ name: 'Bot', email: 'b@example.com', 'bot-field': 'x', message: 'hi' }), 'spam', 'honeypot filled');
  const recent = [{ email: 'ana@example.com', phone: null, classification: 'real', received_at: new Date().toISOString() }];
  assert.equal(c({ name: 'Ana Ruiz', email: 'ana@example.com', message: 'again' }, { recent }), 'duplicate');
});

test('leads: a stored lead drops the device fields and keeps the source page', async () => {
  fake.tables.form_routes = [{ form_name: 'bayside-quote', business_id: OWN, business_name: 'Bayside Barber', alert_email: 'owner@example.com', active: true, is_test: false }];
  await leadRecord.record({ payload: { form_name: 'bayside-quote', site_url: 'https://bayside.example', data: { name: 'Ana Ruiz', email: 'ana@example.com', service: 'Fade', ip: '1.2.3.4', user_agent: 'x', referrer: 'https://bayside.example/services/' } }, formName: 'bayside-quote', owner: null, isTestTag: false });
  const [row] = fake.rows('leads');
  assert.equal(row.business_id, OWN);
  assert.equal(row.classification, 'real');
  assert.equal(row.source_page, 'bayside.example/services/');
  assert.equal(row.fields.ip, undefined); assert.equal(row.fields.user_agent, undefined);
  assert.equal(fake.rows('audit_log').length, 1, 'every stored lead is audit-logged');
});

/* ---------------- portal-data: the plan decides what is sent ---------------- */
test('portal-data: a Lead Catch client gets no follow-ups and no calls; Front Desk gets calls', async () => {
  fake.tables.leads = [{ id: 'l1', business_id: OWN, received_at: new Date().toISOString(), classification: 'real', contact_name: 'Ana', autopilot_lead_id: null }];
  fake.tables.calls = [{ id: 'c1', business_id: FD, started_at: new Date().toISOString(), caller_name: 'Pat', transcript: 'Agent: Hi', summary: 'Leak', tag: 'New lead', is_lead: true, duration_s: 90 }];
  const core = out(await portalData(get('tok_own', { view: 'home' })));
  assert.equal(core.entitlements.calls, false);
  assert.equal(core.entitlements.followups, false);
  assert.equal(core.numbers.leads.now, 1);
  assert.equal(core.allowance.line, '2 of 2 changes left this month');
  const locked = await portalData(get('tok_own', { view: 'calls' }));
  assert.equal(locked.statusCode, 403, 'a Lead Catch client never receives call data');
  assert.equal(out(locked).calls, undefined);
  const leads = out(await portalData(get('tok_own', { view: 'leads' })));
  assert.equal(leads.leads[0].followup, undefined, 'no follow-up fields on Lead Catch');
  const fd = out(await portalData(get('tok_fd', { view: 'calls' })));
  assert.equal(fd.calls.length, 1);
  assert.equal(fd.calls[0].transcript, 'Agent: Hi');
});

test('portal-data: Google not connected says so, and a zero is a zero', async () => {
  const r = out(await portalData(get('tok_own', { view: 'analytics' })));
  assert.equal(r.numbers.google.connected.ga4, false);
  assert.equal(r.numbers.google.visitors.now, null, 'never estimated');
  assert.equal(r.numbers.leads.now, 0);
});

test('portal-data: an admin may view as a client; a client may not view another client', async () => {
  const r = await portalData(get('tok_adm', { view: 'home', as: FD }));
  assert.equal(r.statusCode, 200);
  assert.equal(out(r).viewingAs.id, FD);
  assert.equal(out(r).plan.name, 'Front Desk');
  const no = await portalData(get('tok_own', { view: 'home', as: FD }));
  assert.equal(no.statusCode, 403);
});

/* ---------------- monthly report ---------------- */
test('report: leads lead, form and phone leads stay separate, no revenue anywhere', () => {
  const data = { month: '2026-11-01', business: 'Sample', planName: 'Front Desk', leads: { real: 4, prev: 3, byService: [] }, phoneLeads: { count: 2, prev: 1 }, calls: { answered: 6, prev: 4 }, followups: { instant: 4, followups: 5, reviews: 1, won: 2, lost: 1 }, google: { connected: { ga4: false, gbp: false } }, work: { updates: 1, fixes: 0, checks: 30, checksOk: 30 } };
  const v = R.view(data);
  assert.deepEqual(v.tiles.map((t) => t.label), ['Leads', 'Phone leads', 'Visitors', 'Calls from Google']);
  assert.equal(v.tiles[0].value, '4'); assert.equal(v.tiles[1].value, '2');
  assert.equal(v.tiles[2].note, R.NOT_CONNECTED, 'Google not connected is said in words');
  const all = JSON.stringify(v) + R.emailLines(data).join('\n');
  assert.doesNotMatch(all, /revenue|\$\d/i, 'never a revenue figure');
  assert.equal(v.sections[0].key, 'leads', 'leads come first');
});

test('report: an honest zero month is zero and waits for Nick\'s note', async () => {
  const vr = require(lib('stations/retention/value-report.js'));
  const report = await vr.generate(profiles[OWN], '2026-11-01');
  assert.equal(report.status, 'needs_note');
  assert.equal(report.data.leads.real, 0);
  assert.equal(fake.rows('risk_flags')[0].kind, 'report_needs_note');
  const d = await vr.deliver(report, profiles[OWN], { sendEmail: email.sendEmail, templates: email.templates });
  assert.equal(d.outcome, 'gated');
  assert.equal(sent.length, 0);
});

test('report: email stays off until REPORTS_EMAIL=on (recorded as dry run)', async () => {
  const vr = require(lib('stations/retention/value-report.js'));
  fake.tables.leads = [{ id: 'l1', business_id: OWN, received_at: '2026-11-10T15:00:00Z', classification: 'real', service: 'Fade' }];
  const report = await vr.generate(profiles[OWN], '2026-11-01');
  assert.equal(report.status, 'ready');
  const d = await vr.deliver(report, profiles[OWN], { sendEmail: email.sendEmail, templates: email.templates, env: {} });
  assert.equal(d.outcome, 'dry_run');
  assert.equal(sent.length, 0);
  assert.ok(fake.rows('audit_log').some((a) => a.outcome === 'dry_run'));
});

test('report PDF: a real one-page PDF with the sample label only on samples', () => {
  const data = { month: '2026-11-01', business: 'Sample Co (sample)', planName: 'Lead Catch', sample: true, leads: { real: 3, prev: 2, byService: [['Fade', 2]] }, google: { connected: { ga4: false, gbp: false } }, work: { updates: 1, checks: 30, checksOk: 30 } };
  const pdf = renderReport(R.view(data));
  const text = pdf.toString('latin1');
  assert.match(text, /^%PDF-1\.4/);
  assert.match(text, /\/Count 1 /, 'fits on one page');
  assert.match(text, /Sample report with made-up numbers/);
  assert.doesNotMatch(renderReport(R.view({ ...data, sample: false })).toString('latin1'), /made-up numbers/);
});

/* ---------------- billing events and calls ---------------- */
test('billing: a failed payment opens a flag; the next paid invoice closes it', async () => {
  fake.tables.profiles = [{ ...profiles[OWN], stripe_customer_id: 'cus_1' }];
  await billing.handle({ id: 'evt_1', type: 'invoice.payment_failed', created: 1765000000, data: { object: { id: 'in_1', customer: 'cus_1', amount_due: 15000, currency: 'usd' } } });
  assert.equal(fake.rows('risk_flags').filter((f) => !f.resolved_at).length, 1);
  // Stripe retries the same invoice; when it is paid, its failed-payment flag closes.
  await billing.handle({ id: 'evt_2', type: 'invoice.paid', created: 1765100000, data: { object: { id: 'in_1', customer: 'cus_1', amount_paid: 15000, currency: 'usd' } } });
  assert.equal(fake.rows('risk_flags').filter((f) => !f.resolved_at).length, 0);
  assert.equal(fake.rows('payments').length, 2);
});

test('billing: a failed payment emails the studio inbox once, never the client; closing its item restates what that does and waits for the second press', async () => {
  fake.tables.profiles = [{ ...profiles[OWN], stripe_customer_id: 'cus_1' }, profiles[ADM]];
  const failed = (id) => ({ id, type: 'invoice.payment_failed', created: 1765000000, data: { object: { id: 'in_1', customer: 'cus_1', amount_due: 15000, currency: 'usd' } } });
  await billing.handle(failed('evt_1'));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, email.OWNER, 'to the studio inbox, not the client');
  assert.match(sent[0].subject, /payment of \$150 failed/);
  // Dec 17, 2026 (decision 10): the note tells the owner what the 14- and 30-day clock will do.
  assert.match(sent[0].text, /after 14 days their plan services pause by themselves \(the site and form alerts stay on\)/);
  assert.match(sent[0].text, /after 30 days you get an item asking whether to cancel/);
  await billing.handle(failed('evt_1b'));   // Stripe retried the same invoice and it failed again
  assert.equal(sent.length, 1, 'one alert per invoice');

  const flag = fake.rows('risk_flags')[0];
  flag.id = 41;   // the real table numbers its rows
  const deps = { sendEmail: email.sendEmail, templates: email.templates };
  let r = await adminClient.run(post('tok_adm', { action: 'flag_resolve', id: 41 }), deps);
  assert.equal(r.statusCode, 409);
  const ask = out(r);
  assert.equal(ask.needs_confirm, true);
  assert.match(ask.restate, /closes the failed-payment item/);
  assert.match(ask.restate, /does not retry the charge, refund anything or change their plan/);
  assert.ok(!fake.rows('risk_flags')[0].resolved_at, 'asking closes nothing');
  r = await adminClient.run(post('tok_adm', { action: 'flag_resolve', id: 41, confirm: 'yes' }), deps);
  assert.equal(r.statusCode, 409, 'only the token from the question confirms it');
  r = await adminClient.run(post('tok_adm', { action: 'flag_resolve', id: 41, confirm: ask.token }), deps);
  assert.equal(r.statusCode, 200);
  assert.ok(fake.rows('risk_flags')[0].resolved_at);

  // A low-stakes item closes in one press.
  fake.rows('risk_flags').push({ id: 42, kind: 'other', source_id: 'pod:site.health:bayside', title: 'Bayside Barber: 1 page did not answer', resolved_at: null });
  r = await adminClient.run(post('tok_adm', { action: 'flag_resolve', id: 42 }), deps);
  assert.equal(r.statusCode, 200);
});

test('calls: a client call is stored with its transcript and the summary emailed once', async () => {
  const info = { callId: 'call_1', name: 'Pat Lee', phone: '+18135550100', summary: 'Leaking water heater', tag: 'New lead', transcript: 'Agent: Thanks for calling\nUser: My heater leaks', durationS: 95, startedAt: '2026-12-05T14:00:00Z' };
  const call = { call_id: 'call_1', agent_id: 'agent_x', transcript: info.transcript };
  const client = { businessId: FD, profile: profiles[FD] };
  const deps = { sendEmail: email.sendEmail, templates: email.templates };
  const r1 = await callRecord.record({ info, call, client, deps });
  assert.equal(r1.stored, true);
  assert.equal(fake.rows('calls')[0].transcript, info.transcript);
  assert.equal(sent.length, 1);
  await callRecord.record({ info, call, client, deps });
  assert.equal(fake.rows('calls').length, 1, 'stored once');
});

/* ---------------- admin tools ---------------- */
test('admin: only an admin can read the console or act', async () => {
  assert.equal((await adminConsole(get('tok_own', {}))).statusCode, 403);
  assert.equal((await adminClient.handler(post('tok_own', { action: 'grant_update', business_id: OWN }))).statusCode, 403);
});

test('admin: one extra update is one tap, audit-logged, and moves the queued request in', async () => {
  const NOW = new Date();
  const month = require(path.join(ROOT, 'portal', 'lib', 'plan-core.js')).monthOf(NOW);
  const next = require(path.join(ROOT, 'portal', 'lib', 'plan-core.js')).addMonths(month, 1);
  fake.tables.requests = [
    { id: 'r1', account_id: OWN, type: 'text_edit', status: 'done', created_at: NOW.toISOString(), allowance_month: month },
    { id: 'r2', account_id: OWN, type: 'text_edit', status: 'done', created_at: NOW.toISOString(), allowance_month: month },
    { id: 'r3', account_id: OWN, type: 'text_edit', title: 'Hours', status: 'submitted', created_at: NOW.toISOString(), allowance_month: next },
  ];
  const r = await adminClient.run(post('tok_adm', { action: 'grant_update', business_id: OWN, reason: 'Goodwill for the holiday rush' }), { sendEmail: email.sendEmail, templates: email.templates });
  assert.equal(r.statusCode, 200);
  assert.equal(fake.rows('plan_overrides').length, 1);
  assert.equal(fake.rows('requests').find((q) => q.id === 'r3').allowance_month, month, 'the queued request moves into this month');
  const log = fake.rows('audit_log').find((a) => a.kind === 'override.granted');
  assert.ok(log); assert.equal(log.actor, 'admin@example.com'); assert.equal(log.outcome, 'done');
});

test('admin: setup, Google IDs and form routes are tools, each audit-logged', async () => {
  const deps = { sendEmail: email.sendEmail, templates: email.templates };
  // Before migration-finish-dec13.sql there is no go-live column: "Mark live" refuses and changes nothing.
  let r = await adminClient.run(post('tok_adm', { action: 'setup', business_id: OWN, field: 'site_live', on: true, site_url: 'https://bayside.example' }), deps);
  assert.equal(r.statusCode, 409);
  assert.match(out(r).error, /migration-finish-dec13\.sql/);
  assert.equal(fake.rows('client_setup').length, 0, 'nothing was marked live');
  // After it: going live writes the one go-live moment and the date 30 days on (no subscription on file here).
  profiles[OWN].go_live_at = null; profiles[OWN].trial_ends_at = null;
  r = await adminClient.run(post('tok_adm', { action: 'setup', business_id: OWN, field: 'site_live', on: true, site_url: 'https://bayside.example' }), deps);
  assert.equal(r.statusCode, 200);
  assert.ok(fake.rows('client_setup')[0].site_live_at);
  assert.equal(out(r).golive.billing, 'no_subscription');
  const livedProfile = fake.rows('profiles').find((q) => q.id === OWN);
  assert.ok(livedProfile.go_live_at, 'go-live is written once');
  assert.equal(Date.parse(livedProfile.trial_ends_at) - Date.parse(livedProfile.go_live_at), 30 * 86400000, 'the free month ends 30 days after go-live');
  r = await adminClient.run(post('tok_adm', { action: 'google', business_id: OWN, ga4_property_id: 'properties/412345678', gbp_location_id: '' }), deps);
  assert.equal(r.statusCode, 200);
  const g = fake.rows('google_connections')[0];
  assert.equal(g.ga4_property_id, '412345678'); assert.equal(g.ga4_status, 'pending', 'connected only after a real pull');
  assert.equal(g.gbp_status, 'not_connected');
  r = await adminClient.run(post('tok_adm', { action: 'google', business_id: OWN, ga4_property_id: 'abc' }), deps);
  assert.equal(r.statusCode, 422);
  r = await adminClient.run(post('tok_adm', { action: 'form_route', business_id: OWN, form_name: 'bayside-quote', alert_email: 'owner@example.com', site_url: 'https://bayside.example', consent_line: '  By submitting, you agree\n Bayside Barber may contact you about your request. ' }), deps);
  assert.equal(r.statusCode, 200);
  assert.equal(fake.rows('form_routes').find((x) => x.form_name === 'bayside-quote').consent_line, 'By submitting, you agree Bayside Barber may contact you about your request.', 'the consent line the form shows is recorded with the route');
  r = await adminClient.run(post('tok_adm', { action: 'google_pull', business_id: OWN }), deps);
  assert.equal(r.statusCode, 409, 'no Google credentials: nothing is pulled, and it says so');
  const kinds = fake.rows('audit_log').map((a) => a.kind);
  for (const k of ['setup.go_live', 'google.ids', 'form_route.saved', 'google.pull']) assert.ok(kinds.includes(k), k);
});

test('admin: resending the welcome email sends the approved text that fits where the client is', async () => {
  const deps = { sendEmail: email.sendEmail, templates: email.templates };
  // Paid and not live yet: nothing fits (their next email is the site-live one), so nothing is sent.
  let r = await adminClient.run(post('tok_adm', { action: 'welcome', business_id: OWN }), deps);
  assert.equal(r.statusCode, 409);
  assert.match(out(r).error, /isn't live yet/);
  assert.equal(sent.length, 0);
  // Live, inside the free month: the site-live email again, with the charge date from the record.
  const ends = new Date(Date.now() + 20 * 86400000).toISOString();
  Object.assign(profiles[OWN], { go_live_at: new Date(Date.now() - 10 * 86400000).toISOString(), trial_ends_at: ends, locked_rate_cents: 15000 });
  fake.tables.client_setup = [{ business_id: OWN, site_url: 'https://bayside.example', site_live_at: profiles[OWN].go_live_at }];
  r = await adminClient.run(post('tok_adm', { action: 'welcome', business_id: OWN }), deps);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(sent[0].to, 'owner@example.com');
  assert.match(sent[0].text, /bayside\.example/);
  assert.match(sent[0].text, /\$150/);
  assert.doesNotMatch(sent[0].text, /\{|undefined|null/);
  // Free month over: the email would state a date in the past, so it is refused and nothing is held.
  profiles[OWN].trial_ends_at = new Date(Date.now() - 86400000).toISOString();
  r = await adminClient.run(post('tok_adm', { action: 'welcome', business_id: OWN }), deps);
  assert.equal(r.statusCode, 409);
  assert.equal(sent.length, 1);
  // No plan: the account-ready email.
  Object.assign(profiles[OWN], { plan: null, plan_status: 'none', go_live_at: null, trial_ends_at: null });
  r = await adminClient.run(post('tok_adm', { action: 'welcome', business_id: OWN }), deps);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(sent.length, 2);
});

test('admin console: problems are visible; the queue runs oldest first', async () => {
  const old = '2026-10-01T00:00:00Z';
  fake.tables.risk_flags = [{ id: 1, kind: 'payment_failed', business_id: OWN, title: 'Bayside Barber: payment failed', opened_at: '2026-12-01T00:00:00Z' }];
  fake.tables.incidents = [{ id: 1, kind: 'site_down', business_id: FD, title: 'Harbor Plumbing: site down', opened_at: '2026-12-05T00:00:00Z' }];
  const r = await consoleLib.overview(new Date('2026-12-07T15:00:00Z'));
  const own = r.clients.find((c) => c.id === OWN), fd = r.clients.find((c) => c.id === FD);
  assert.equal(own.billing.key, 'failed');
  assert.equal(fd.site.key, 'down');
  assert.equal(own.setup.complete, false);
  // Google missing (14 days after signup) is older than the payment flag, so it comes first.
  assert.deepEqual(r.exceptions.map((e) => e.kind).slice(0, 2), ['google_missing', 'google_missing']);
  const dates = r.exceptions.map((e) => e.since);
  assert.deepEqual(dates, [...dates].sort(), 'oldest first');
  assert.ok(r.exceptions.some((e) => e.kind === 'payment_failed'));
  assert.ok(r.exceptions.some((e) => e.kind === 'site_down'));
  assert.ok(old);
});
