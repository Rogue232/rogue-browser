// Autopilot engine: flags, the signed tap links (forged links refused), the follow-up sequence and
// every stop condition, the review request, Fleet Pause, and that Carone Care's alert is unchanged.
// No network: Supabase is an in-memory stand-in and email is captured. Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeFakeDb } = require('./helpers/fake-db');

const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const fn = (f) => path.join(ROOT, 'netlify', 'functions', f);
const DAY = 86400000;

process.env.AUTOPILOT_LINK_SECRET = 'test-link-secret-not-real';
process.env.AUTOPILOT_ENABLED = 'on';
process.env.SITE_URL = 'https://sunsteadstudio.com';
delete process.env.FORM_FORWARD_SECRET;
delete process.env.AUTOPILOT_REPLY_DOMAIN;

const fake = makeFakeDb({ unique: { autopilot_sends: [['lead_id', 'kind']] }, defaults: { autopilot_leads: { status: 'open', replied_at: null, sequence_stopped_at: null, review_requested_at: null }, autopilot_sends: { attempts: 0 } } });
const sb = require(lib('supabase.js'));
sb.db = fake.db;
const email = require(lib('email.js'));
let sent = [];
email.sendEmail = async (msg) => { sent.push(msg); return { id: `re_${sent.length}` }; };
const fleet = require(lib('fleet.js'));
const autopilot = require(lib('autopilot.js'));
const { businessByKey } = require(lib('form-owners.js'));
const forward = require(fn('form-forward.js')).handler;
const tap = require(fn('autopilot-tap.js')).handler;
const run = require(fn('autopilot-run.js')).handler;
const reply = require(fn('autopilot-reply.js'));

const TEST_BIZ = 'sunstead-autopilot-test';
beforeEach(() => {
  fake.reset(); sent = []; fleet._reset();
  process.env.AUTOPILOT_ENABLED = 'on';
  process.env.AUTOPILOT_LINK_SECRET = 'test-link-secret-not-real';
});

const post = (body) => ({ httpMethod: 'POST', headers: {}, queryStringParameters: null, body: JSON.stringify(body) });
const testLead = (over = {}) => ({
  form_name: TEST_BIZ,
  data: { name: 'Dana Reyes', email: 'dana@example.com', phone: '(813) 555-0142', service: 'Water heater replacement', details: 'Leaking from the bottom.', ...over },
});
async function newTestLead(over) {
  const r = await forward(post(testLead(over)));
  assert.equal(r.statusCode, 200);
  return fake.rows('autopilot_leads')[0];
}
const linksIn = (text) => Object.fromEntries([...text.matchAll(/(WON|LOST|JOB DONE)[^:]*: (\S+)/g)].map((m) => [m[1], m[2]]));
const query = (url) => Object.fromEntries(new URL(url).searchParams);
const tapGet = (url) => tap({ httpMethod: 'GET', headers: {}, queryStringParameters: query(url) });
const tapPost = (url) => tap({ httpMethod: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(query(url)).toString() });
const leadEmails = () => sent.filter((m) => m.autopilot);

/* ---------------- flags and Carone ---------------- */

test('flags: on only for a business row with autopilot:true AND AUTOPILOT_ENABLED=on with a link secret', () => {
  assert.equal(autopilot.activeFor(businessByKey(TEST_BIZ)), true);
  assert.equal(autopilot.activeFor(businessByKey('carone-quote')), false, 'Carone Care is never flagged');
  process.env.AUTOPILOT_ENABLED = '';
  assert.equal(autopilot.activeFor(businessByKey(TEST_BIZ)), false);
  process.env.AUTOPILOT_ENABLED = 'on'; delete process.env.AUTOPILOT_LINK_SECRET;
  assert.equal(autopilot.activeFor(businessByKey(TEST_BIZ)), false, 'no secret, no Autopilot');
});

test('only the test business is flagged: no real client row has autopilot', () => {
  const { forms } = require(lib('form-owners.js'));
  const flagged = Object.entries(forms).filter(([, v]) => v.autopilot).map(([k]) => k);
  assert.deepEqual(flagged, [TEST_BIZ]);
  assert.equal(forms[TEST_BIZ].test, true);
});

test('Carone Care: alert text is the approved one, no links, no lead row, no extra email (even with the global flag on)', async () => {
  const r = await forward(post({
    form_name: 'carone-quote', site_url: 'https://caronecarellc.com',
    data: { name: 'Maria Lopez', contact: 'maria@example.com', service: 'Pressure washing', details: 'Driveway.' },
    ordered_human_fields: [
      { title: 'Name', value: 'Maria Lopez' }, { title: 'Contact', value: 'maria@example.com' },
      { title: 'Service', value: 'Pressure washing' }, { title: 'Details', value: 'Driveway.' },
    ],
  }));
  assert.equal(r.statusCode, 200);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].to, 'ccarone103@gmail.com');
  assert.equal(sent[0].from, 'Sunstead Studio <notifications@sunsteadstudio.com>');
  assert.equal(sent[0].subject, 'New quote request from your website — Maria Lopez');
  assert.equal(sent[0].text, `A new request just came in from the quote form on your website.

Name: Maria Lopez
Contact: maria@example.com
Service: Pressure washing
Details: Driveway.

You can reply to this email to reach the customer directly.

— Sunstead Studio (we keep your website working; this alert is part of it)
26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559`);
  // Dec 13: the approved pack (#9) adds the studio's mailing address under the sign-off. Nothing else moved.
  // Dec 7: every lead is now stored per client (leads + audit_log, item 4), but Carone never touches
  // the Autopilot tables and the alert above is unchanged.
  assert.equal(fake.calls.filter((c) => /autopilot_/.test(c.path)).length, 0, 'Carone never touches the Autopilot tables');
  const stored = fake.rows('leads');
  assert.equal(stored.length, 1);
  assert.equal(stored[0].form_name, 'carone-quote');
  assert.equal(stored[0].classification, 'real');
  assert.equal(stored[0].email, 'maria@example.com');
});

test('global flag off: the test business gets a plain alert too, and nothing is recorded', async () => {
  process.env.AUTOPILOT_ENABLED = '';
  await forward(post(testLead()));
  assert.equal(sent.length, 2);
  assert.doesNotMatch(sent[0].text, /WON|autopilot-tap/);
  assert.equal(fake.calls.filter((c) => /autopilot_/.test(c.path)).length, 0, 'nothing recorded in the Autopilot tables');
  assert.equal(fake.rows('leads')[0].classification, 'test', 'the test business\'s lead is stored and classed as a test, never counted');
});

/* ---------------- a new lead ---------------- */

test('test business: alert carries three signed links, the lead gets an instant reply from the business name', async () => {
  const lead = await newTestLead();
  assert.equal(lead.business_key, TEST_BIZ);
  assert.equal(lead.is_test, true);
  assert.equal(lead.lead_email, 'dana@example.com');
  const alert = sent.find((m) => m.to === 'hello@sunsteadstudio.com' && /New quote request/.test(m.subject));
  const links = linksIn(alert.text);
  assert.deepEqual(Object.keys(links).sort(), ['JOB DONE', 'LOST', 'WON']);
  for (const [word, url] of Object.entries(links)) {
    const v = autopilot.verifyTap(query(url));
    assert.equal(v.ok, true, word);
    assert.equal(v.leadId, lead.id);
  }
  const instant = leadEmails();
  assert.equal(instant.length, 1);
  assert.equal(instant[0].to, 'dana@example.com');
  assert.equal(instant[0].from, '"Sunstead Test Plumbing" <notifications@sunsteadstudio.com>');
  assert.equal(instant[0].replyTo, 'hello@sunsteadstudio.com');
  assert.match(instant[0].text, /^Hi Dana,/);
  assert.match(instant[0].text, /Water heater replacement/);
  assert.match(instant[0].text, /Nick\nSunstead Test Plumbing\n\n--\nSent for Sunstead Test Plumbing by Sunstead Studio, 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559$/);
  const after = fake.rows('autopilot_leads')[0];
  assert.equal(after.next_step, 'day2');
  assert.equal(fake.rows('autopilot_sends').filter((s) => s.kind === 'instant' && s.status === 'sent').length, 1);
  assert.deepEqual(fake.rows('autopilot_events').map((e) => e.kind), ['lead']);
});

test('a lead with no email address: recorded and counted, but no sequence', async () => {
  const lead = await newTestLead({ email: '', contact: '' });
  assert.equal(lead.lead_email, null);
  assert.equal(lead.next_step, null);
  assert.equal(lead.stop_reason, 'no_email');
  assert.equal(leadEmails().length, 0);
});

test('lead details: email found in a "contact" field, phone kept apart', () => {
  const d = autopilot.leadDetails({ name: 'Al', contact: 'al@example.com', phone: '813-555-0101' });
  assert.equal(d.email, 'al@example.com');
  assert.equal(d.phone, '813-555-0101');
  assert.equal(autopilot.leadDetails({ contact: '813 555 0101' }).email, null);
});

/* ---------------- the tap endpoint ---------------- */

test('tap: GET shows a confirm button and changes nothing; POST records won and stops the follow-ups', async () => {
  const lead = await newTestLead();
  const url = linksIn(sent.find((m) => /New quote request/.test(m.subject)).text).WON;
  const writesBefore = fake.calls.filter((c) => c.method !== 'GET').length;
  const g = await tapGet(url);
  assert.equal(g.statusCode, 200);
  assert.match(g.body, /<button type="submit">Mark as won<\/button>/);
  assert.equal(fake.calls.filter((c) => c.method !== 'GET').length, writesBefore, 'GET writes nothing');
  assert.equal(fake.rows('autopilot_leads')[0].status, 'open');

  const p = await tapPost(url);
  assert.equal(p.statusCode, 200);
  assert.match(p.body, /Marked as won — follow-ups stopped\./);
  const row = fake.rows('autopilot_leads')[0];
  assert.equal(row.status, 'won');
  assert.ok(row.won_at && row.status_at);
  assert.equal(row.next_step, null);
  assert.equal(row.stop_reason, 'won');
  assert.ok(fake.rows('autopilot_events').some((e) => e.kind === 'won' && e.lead_id === lead.id));
});

test('tap: a forged signature is refused with 403 before anything is read or written', async () => {
  const lead = await newTestLead();
  const good = query(linksIn(sent.find((m) => /New quote request/.test(m.subject)).text).LOST);
  const before = fake.calls.length;
  const forgedSig = { ...good, s: Buffer.from('x'.repeat(32)).toString('base64url') };
  const swapped = { ...good, a: 'won' };                 // reuse the LOST signature for WON
  const otherLead = { ...good, l: '00000000-0000-4000-8000-000000000000' };
  const longerLife = { ...good, e: String(Number(good.e) + 86400) };
  const signedElsewhere = { ...good, s: autopilot.signTap(lead.id, 'lost', Number(good.e), 'some-other-secret') };
  for (const bad of [forgedSig, swapped, otherLead, longerLife, signedElsewhere]) {
    for (const r of [await tap({ httpMethod: 'GET', headers: {}, queryStringParameters: bad }), await tap({ httpMethod: 'POST', headers: {}, body: new URLSearchParams(bad).toString() })]) {
      assert.equal(r.statusCode, 403);
      assert.match(r.body, /isn’t valid/);
    }
  }
  assert.equal(fake.calls.length, before, 'no database call for a forged link');
  assert.equal(fake.rows('autopilot_leads')[0].status, 'open');
});

test('tap: missing pieces 403, expired 410, flag off 404', async () => {
  await newTestLead();
  const good = query(linksIn(sent.find((m) => /New quote request/.test(m.subject)).text).WON);
  assert.equal((await tap({ httpMethod: 'GET', headers: {}, queryStringParameters: {} })).statusCode, 403);
  const exp = Math.floor(Date.now() / 1000) - 60;
  const expired = { ...good, e: String(exp), s: autopilot.signTap(good.l, 'won', exp) };
  assert.equal((await tap({ httpMethod: 'POST', headers: {}, body: new URLSearchParams(expired).toString() })).statusCode, 410);
  process.env.AUTOPILOT_ENABLED = '';
  assert.equal((await tapPost(`https://x/?${new URLSearchParams(good)}`)).statusCode, 404);
  assert.equal(fake.rows('autopilot_leads')[0].status, 'open');
});

/* ---------------- the sequence and its stop conditions ---------------- */

test('sequence: day 2 then day 7, then it is finished; never a step twice', async () => {
  const lead = await newTestLead();
  const t0 = Date.parse(lead.created_at);
  let r = await autopilot.runDue({ now: new Date(t0 + 1 * DAY) });
  assert.equal(r.sent, 0, 'nothing due on day 1');
  r = await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  assert.equal(r.sent, 1);
  assert.match(leadEmails().at(-1).subject, /Following up/);
  r = await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  assert.equal(r.sent, 0, 'day 2 does not go twice');
  r = await autopilot.runDue({ now: new Date(t0 + 8 * DAY) });
  assert.equal(r.sent, 1);
  assert.match(leadEmails().at(-1).subject, /One last follow-up/);
  const row = fake.rows('autopilot_leads')[0];
  assert.equal(row.next_step, null);
  assert.equal(row.stop_reason, 'finished');
  r = await autopilot.runDue({ now: new Date(t0 + 30 * DAY) });
  assert.equal(r.checked, 0);
  assert.deepEqual(fake.rows('autopilot_sends').map((s) => s.kind).sort(), ['day2', 'day7', 'instant']);
});

for (const action of ['won', 'lost', 'done']) {
  test(`stop: tapping ${action.toUpperCase()} stops every later follow-up`, async () => {
    const lead = await newTestLead();
    const t0 = Date.parse(lead.created_at);
    const word = { won: 'WON', lost: 'LOST', done: 'JOB DONE' }[action];
    await tapPost(linksIn(sent.find((m) => /New quote request/.test(m.subject)).text)[word]);
    const before = leadEmails().filter((m) => !/Thanks for choosing/.test(m.subject)).length;
    for (const d of [3, 8, 20]) await autopilot.runDue({ now: new Date(t0 + d * DAY) });
    assert.equal(leadEmails().filter((m) => !/Thanks for choosing/.test(m.subject)).length, before, 'no follow-up after the tap');
  });
}

test('stop: a tap between day 2 and day 7 stops day 7', async () => {
  const lead = await newTestLead();
  const t0 = Date.parse(lead.created_at);
  await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  assert.equal(leadEmails().length, 2);
  await autopilot.applyTap(lead.id, 'lost', new Date(t0 + 4 * DAY));
  await autopilot.runDue({ now: new Date(t0 + 8 * DAY) });
  assert.equal(leadEmails().length, 2);
});

test('stop: any reply from the lead stops the sequence (signed inbound webhook)', async () => {
  process.env.AUTOPILOT_REPLY_DOMAIN = 'reply.sunsteadstudio.com';
  process.env.AUTOPILOT_INBOUND_SECRET = `whsec_${Buffer.from('inbound-secret-for-tests').toString('base64')}`;
  try {
    const lead = await newTestLead();
    const instant = leadEmails()[0];
    assert.deepEqual(instant.replyTo, ['hello@sunsteadstudio.com', `reply+${lead.id}@reply.sunsteadstudio.com`]);
    const body = JSON.stringify({ type: 'email.received', data: { from: 'Dana <dana@example.com>', to: ['hello@sunsteadstudio.com', `reply+${lead.id}@reply.sunsteadstudio.com`], subject: 'Re: We got your request' } });
    const unsigned = await reply.handler({ httpMethod: 'POST', headers: {}, body });
    assert.equal(unsigned.statusCode, 401, 'unsigned inbound post refused');
    assert.equal(fake.rows('autopilot_leads')[0].replied_at, null);
    const id = 'msg_1', ts = String(Math.floor(Date.now() / 1000));
    const key = Buffer.from('inbound-secret-for-tests');
    const sig = require('node:crypto').createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64');
    const ok = await reply.handler({ httpMethod: 'POST', headers: { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` }, body });
    assert.equal(ok.statusCode, 200);
    const row = fake.rows('autopilot_leads')[0];
    assert.ok(row.replied_at);
    assert.equal(row.stop_reason, 'reply');
    const t0 = Date.parse(lead.created_at);
    for (const d of [3, 8]) await autopilot.runDue({ now: new Date(t0 + d * DAY) });
    assert.equal(leadEmails().length, 1, 'only the instant reply ever went');
    assert.ok(fake.rows('autopilot_events').some((e) => e.kind === 'reply'));
  } finally {
    delete process.env.AUTOPILOT_REPLY_DOMAIN; delete process.env.AUTOPILOT_INBOUND_SECRET;
  }
});

test('stop: a lead whose business loses its flag gets nothing more', async () => {
  const lead = await newTestLead();
  process.env.AUTOPILOT_ENABLED = 'off';
  const r = await autopilot.runDue({ now: new Date(Date.parse(lead.created_at) + 3 * DAY) });
  assert.equal(r.off, true);
  assert.equal(leadEmails().length, 1);
});

test('Fleet Pause: follow-ups wait while paused and go out after resume', async () => {
  const lead = await newTestLead();
  const t0 = Date.parse(lead.created_at);
  fake.rows('fleet_controls').push({ id: 1, paused: true });
  fleet._reset();
  let r = await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  assert.equal(r.paused, true);
  assert.equal(leadEmails().length, 1);
  assert.equal(fake.rows('autopilot_leads')[0].next_step, 'day2', 'still due');
  fake.rows('fleet_controls')[0].paused = false;
  fleet._reset();
  r = await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  assert.equal(r.sent, 1);
});

test('Fleet Pause: Autopilot lead emails are never exempt, while lead alerts still are', () => {
  const opts = { owner: email.OWNER, alertFrom: email.ALERT_FROM };
  assert.equal(fleet.isExempt({ to: 'dana@example.com', from: '"Biz" <notifications@sunsteadstudio.com>', autopilot: true }, opts), false);
  assert.equal(fleet.isExempt({ to: 'ccarone103@gmail.com', from: email.ALERT_FROM }, opts), true);
});

/* ---------------- Job done -> review request ---------------- */

test('JOB DONE: one review request with the business review link, to whoever the customer is; never twice', async () => {
  const lead = await newTestLead({ name: 'Unhappy Customer' });
  const done = linksIn(sent.find((m) => /New quote request/.test(m.subject)).text)['JOB DONE'];
  const p = await tapPost(done);
  assert.match(p.body, /Marked as job done — follow-ups stopped\./);
  assert.match(p.body, /sent one review request/);
  const reviews = leadEmails().filter((m) => /Thanks for choosing/.test(m.subject));
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].to, 'dana@example.com');
  assert.match(reviews[0].text, /https:\/\/example\.com\/sunstead-test-review/);
  assert.ok(fake.rows('autopilot_leads')[0].review_requested_at);
  const again = await tapPost(done);
  assert.match(again.body, /already went to this customer/);
  assert.equal(leadEmails().filter((m) => /Thanks for choosing/.test(m.subject)).length, 1);
  await autopilot.applyTap(lead.id, 'won');
  await autopilot.applyTap(lead.id, 'done');
  assert.equal(leadEmails().filter((m) => /Thanks for choosing/.test(m.subject)).length, 1);
});

/* ---------------- the scheduled function ---------------- */

test('autopilot-run: flag off returns at once without reading the database', async () => {
  process.env.AUTOPILOT_ENABLED = '';
  const r = await run();
  assert.equal(r.statusCode, 200);
  assert.equal(JSON.parse(r.body).off, true);
  assert.equal(fake.calls.length, 0);
});

test('follow-ups land in business hours in the business time zone', () => {
  const tz = 'America/New_York';
  const lateNight = '2026-12-07T04:30:00.000Z'; // 11:30pm Dec 6 in New York
  const at = new Date(autopilot.dueAt(lateNight, 2, tz));
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(at));
  assert.equal(h, 9);
  const midday = '2026-12-07T17:00:00.000Z';
  assert.equal(autopilot.dueAt(midday, 2, tz), new Date(Date.parse(midday) + 2 * DAY).toISOString());
});

test('the monthly counts are logged: leads, sends, replies, won and lost all land in tables the view reads', async () => {
  const a = await newTestLead();
  await autopilot.applyTap(a.id, 'won');
  fake.rows('autopilot_leads').length; // second lead
  await forward(post(testLead({ email: 'sam@example.com', name: 'Sam' })));
  const b = fake.rows('autopilot_leads')[1];
  await autopilot.applyTap(b.id, 'lost');
  const kinds = fake.rows('autopilot_events').map((e) => e.kind).sort();
  assert.deepEqual(kinds, ['lead', 'lead', 'lost', 'won']);
  assert.equal(fake.rows('autopilot_sends').filter((s) => s.kind === 'instant').length, 2);
  const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'migration-autopilot-dec6.sql'), 'utf8');
  for (const col of ['leads', 'follow_ups_sent', 'replies', 'won', 'lost']) assert.match(sql, new RegExp(`as ${col}\\b`));
});

test('email only: no text-message code path anywhere in the Autopilot engine', () => {
  const files = ['netlify/lib/autopilot.js', 'netlify/functions/autopilot-tap.js', 'netlify/functions/autopilot-run.js', 'netlify/functions/autopilot-reply.js', 'supabase/migration-autopilot-dec6.sql'];
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(src, /\bsms\b|twilio|send_?text|textMessage|messaging_service/i, f);
  }
});

/* ======================= Phase 9: stop switch, late steps, the lead's stop link, exceptions ======================= */

const pods = require(lib('pods.js'));
const owner = () => businessByKey(TEST_BIZ);
const problems = () => sent.filter((m) => /^Autopilot/.test(m.subject) && m.to === email.OWNER);
const openFlags = () => fake.rows('risk_flags').filter((f) => !f.resolved_at);
const stopLinkIn = (text) => (text.match(/Stop them here:\n(\S+)/) || [])[1];
// A lead row put straight in the table: the sequence is at `step`, due `dueAgo` ms before `now`.
async function leadAt(step, dueAgo, now = Date.now(), over = {}) {
  const rows = await sb.db('POST', 'autopilot_leads', {
    body: { created_at: new Date(now - 8 * DAY).toISOString(), business_key: TEST_BIZ, business_name: 'Sunstead Test Plumbing', is_test: true, lead_name: 'Dana Reyes', lead_email: 'dana@customer.example', service: 'Water heater', next_step: step, next_due_at: new Date(now - dueAgo).toISOString(), ...over },
    prefer: 'return=representation',
  });
  return rows[0];
}
// Breaks one table for the length of a test, the way a missing table or an outage would.
async function withBroken(table, status, body) {
  const real = sb.db;
  sb.db = async (m, p, o) => {
    if (p.split('?')[0] === table) throw Object.assign(new Error(`${table} unavailable`), { status });
    return real(m, p, o);
  };
  try { return await body(); } finally { sb.db = real; }
}

test('stop switch: stopped for everyone, a new lead gets a plain alert and no sequence, and due follow-ups wait', async () => {
  const lead = await newTestLead();
  const t0 = Date.parse(lead.created_at);
  await pods.setSwitch(autopilot.POD, 'all', true, { by: 'owner' });
  sent = [];
  await forward(post(testLead({ name: 'Second Person', email: 'second@customer.example' })));
  assert.equal(fake.rows('autopilot_leads').length, 1, 'no new sequence while stopped');
  assert.doesNotMatch(sent[0].text, /WON|autopilot-tap/, 'the owner\'s alert is the plain one');
  assert.equal(leadEmails().length, 0);
  assert.equal(fake.rows('leads').length, 2, 'the lead itself is still stored');

  let r = await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  assert.equal(r.stopped, true);
  assert.equal(r.checked, 0);
  assert.equal(leadEmails().length, 0);
  assert.equal(fake.rows('autopilot_leads')[0].next_step, 'day2', 'still due');

  await pods.setSwitch(autopilot.POD, 'all', false, { by: 'owner' });
  r = await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  assert.equal(r.sent, 1, 'it goes out at the first run after the resume');
});

test('stop switch: stopped for one business, its steps wait and are counted as waiting', async () => {
  const lead = await newTestLead();
  const t0 = Date.parse(lead.created_at);
  await pods.setSwitch(autopilot.POD, TEST_BIZ, true, { by: 'owner' });
  const r = await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  assert.equal(r.stopped, false);
  assert.equal(r.waiting, 1);
  assert.equal(r.sent, 0);
  assert.equal(await autopilot.sendStep(fake.rows('autopilot_leads')[0], owner(), 'day2', new Date(t0 + 3 * DAY)), 'stopped');
  assert.equal(leadEmails().length, 1, 'only the instant reply from before the stop');
});

test('stop switch: when it can\'t be read, nothing is sent (it never guesses) and the owner is told at most four times a day', async () => {
  const lead = await newTestLead();
  const t0 = Date.parse(lead.created_at);
  sent = [];
  await withBroken('pod_switches', 500, async () => {
    const quiet = new Date(Date.UTC(2026, 11, 20, 13, 5));
    let r = await autopilot.runDue({ now: quiet });
    assert.equal(r.stopped, true);
    assert.equal(r.unreadable, true);
    assert.equal(r.sent, 0);
    assert.equal(sent.length, 0, 'outside the reporting window: silent');
    const loud = new Date(Date.UTC(2026, 11, 20, 12, 5));
    r = await autopilot.runDue({ now: loud });
    assert.equal(r.unreadable, true);
    assert.equal(problems().length, 1);
    assert.match(problems()[0].subject, /sending nothing: its stop switch can't be read/);
    assert.equal(openFlags()[0].source_id, 'autopilot:switch:2026-12-20');
    await autopilot.runDue({ now: new Date(Date.UTC(2026, 11, 20, 18, 5)) });
    assert.equal(problems().length, 1, 'the same day is one item and one email');
    assert.equal(await autopilot.sendStep(lead, owner(), 'day2', new Date(t0 + 3 * DAY)), 'stopped');
    await forward(post(testLead({ name: 'While Broken', email: 'broken@customer.example' })));
    assert.equal(fake.rows('autopilot_leads').length, 1, 'no sequence starts while the switch is unreadable');
  });
  assert.equal(leadEmails().length, 0);
});

test('late: a follow-up more than 3 days late is skipped and logged, never sent late; 2 days late still goes', async () => {
  const now = Date.now();
  const late = await leadAt('day2', 3 * DAY + 60000, now);
  const fine = await leadAt('day2', 2 * DAY, now, { lead_email: 'ontime@customer.example' });
  const r = await autopilot.runDue({ now: new Date(now) });
  assert.equal(r.late, 1);
  assert.equal(r.sent, 1);
  assert.deepEqual(leadEmails().map((m) => m.to), ['ontime@customer.example']);
  const row = fake.rows('autopilot_leads').find((l) => l.id === late.id);
  assert.equal(row.next_step, 'day7', 'the sequence moves on to day 7');
  assert.equal(row.sequence_stopped_at, null);
  assert.deepEqual(fake.rows('autopilot_events').filter((e) => e.lead_id === late.id).map((e) => `${e.kind}:${e.detail}`), ['skipped:day2']);
  assert.equal(fake.rows('autopilot_sends').filter((s) => s.lead_id === late.id).length, 0);
  assert.equal(fake.rows('autopilot_leads').find((l) => l.id === fine.id).next_step, 'day7');
});

test('late: the instant reply is dropped after 1 day, and a day 7 that runs out closes the sequence as expired', async () => {
  const now = Date.now();
  const a = await leadAt('instant', DAY + 60000, now, { created_at: new Date(now - DAY - 60000).toISOString() });
  const b = await leadAt('day7', 3 * DAY + 60000, now, { lead_email: 'old@customer.example' });
  const r = await autopilot.runDue({ now: new Date(now) });
  assert.equal(r.late, 2);
  assert.equal(leadEmails().length, 0);
  assert.equal(fake.rows('autopilot_leads').find((l) => l.id === a.id).next_step, 'day2');
  const done = fake.rows('autopilot_leads').find((l) => l.id === b.id);
  assert.equal(done.next_step, null);
  assert.equal(done.stop_reason, 'expired');
  assert.ok(done.sequence_stopped_at);
});

test('late beats stopped: a stopped business\'s overdue steps drain instead of filling the queue forever', async () => {
  const now = Date.now();
  await pods.setSwitch(autopilot.POD, TEST_BIZ, true, { by: 'owner' });
  await leadAt('day7', 4 * DAY, now);
  await leadAt('day2', DAY, now, { lead_email: 'recent@customer.example' });
  const r = await autopilot.runDue({ now: new Date(now) });
  assert.equal(r.late, 1, 'the one past its limit is dropped');
  assert.equal(r.waiting, 1, 'the recent one waits for the resume');
  assert.equal(leadEmails().length, 0);
});

test('the scheduled run writes a run-log row when it did something, and none when it did nothing', async () => {
  const lead = await newTestLead();
  const t0 = Date.parse(lead.created_at);
  await autopilot.runDue({ now: new Date(t0 + DAY) });
  assert.equal(fake.rows('pod_runs').length, 0, 'an idle run leaves no row');
  await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  const rows = fake.rows('pod_runs');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].pod, 'autopilot');
  assert.equal(rows[0].outcome, 'ok');
  assert.match(rows[0].summary, /^1 sent, 0 held, 0 failed, 0 skipped as too late$/);
});

test('lead stop link: in both follow-ups, GET changes nothing, POST stops day 7, and the owner\'s status is untouched', async () => {
  const lead = await newTestLead();
  const t0 = Date.parse(lead.created_at);
  assert.equal(stopLinkIn(leadEmails()[0].text), undefined, 'the instant reply carries no stop link');
  await autopilot.runDue({ now: new Date(t0 + 3 * DAY) });
  const link = stopLinkIn(leadEmails().at(-1).text);
  assert.match(link, /^https:\/\/sunsteadstudio\.com\/\.netlify\/functions\/autopilot-tap\?l=[0-9a-f-]{36}&a=stop&e=\d+&s=/);

  const g = await tapGet(link);
  assert.equal(g.statusCode, 200);
  assert.match(g.body, /Stop follow-up emails about your request\?/);
  assert.match(g.body, /<button type="submit">Stop follow-ups<\/button>/);
  assert.doesNotMatch(g.body, /Dana|Water heater|Sunstead Test Plumbing/, 'the page shows nothing about the request to whoever opens the link');
  assert.equal(fake.rows('autopilot_leads')[0].next_step, 'day7', 'opening the link changes nothing');

  const p = await tapPost(link);
  assert.equal(p.statusCode, 200);
  assert.match(p.body, /Follow-ups stopped\./);
  const row = fake.rows('autopilot_leads')[0];
  assert.equal(row.stop_reason, 'lead_stopped');
  assert.equal(row.next_step, null);
  assert.equal(row.status, 'open', 'the lead is not marked won or lost');
  assert.deepEqual(fake.rows('autopilot_events').map((e) => e.kind), ['lead', 'stop']);
  const count = leadEmails().length;
  await autopilot.runDue({ now: new Date(t0 + 8 * DAY) });
  assert.equal(leadEmails().length, count, 'day 7 never goes');
  assert.match((await tapPost(link)).body, /They had already stopped\./);
});

test('lead stop link: works while Autopilot is stopped or switched off, and its signature opens nothing else', async () => {
  const lead = await newTestLead();
  const link = autopilot.stopLink(lead.id);
  const q = query(link);
  for (const action of ['won', 'lost', 'done']) {
    const forged = `https://sunsteadstudio.com/.netlify/functions/autopilot-tap?${new URLSearchParams({ ...q, a: action })}`;
    assert.equal((await tapPost(forged)).statusCode, 403, `a stop link can't be turned into ${action}`);
  }
  const owned = linksIn(sent.find((m) => /New quote request/.test(m.subject)).text).WON;
  assert.equal((await tapPost(`https://sunsteadstudio.com/.netlify/functions/autopilot-tap?${new URLSearchParams({ ...query(owned), a: 'stop' })}`)).statusCode, 403, 'and an owner link can\'t be turned into a stop');
  assert.equal(fake.rows('autopilot_leads')[0].status, 'open');
  assert.equal(fake.rows('autopilot_leads')[0].next_step, 'day2');

  await pods.setSwitch(autopilot.POD, 'all', true, { by: 'owner' });
  process.env.AUTOPILOT_ENABLED = '';
  const p = await tapPost(link);
  assert.equal(p.statusCode, 200);
  assert.equal(fake.rows('autopilot_leads')[0].stop_reason, 'lead_stopped', 'stopping is never the thing that is switched off');
});

test('exceptions: three failed tries give up, with one item in the owner\'s queue and one email, never a fourth try', async () => {
  const now = Date.now();
  const lead = await leadAt('instant', 1000, now, { created_at: new Date(now - 1000).toISOString() });
  const boom = async () => { throw new Error('mail service said 500'); };
  const got = [];
  for (let i = 0; i < 4; i += 1) got.push(await autopilot.sendStep(fake.rows('autopilot_leads')[0], owner(), 'instant', new Date(now), { sender: boom }));
  assert.deepEqual(got, ['failed', 'failed', 'gave_up', 'skipped']);
  const send = fake.rows('autopilot_sends').find((s) => s.lead_id === lead.id && s.kind === 'instant');
  assert.equal(send.status, 'failed');
  assert.equal(send.attempts, 3);
  assert.match(send.error, /mail service said 500/);
  assert.equal(openFlags().length, 1);
  assert.equal(openFlags()[0].source_id, `autopilot:${lead.id}:instant:failed`);
  assert.equal(openFlags()[0].kind, 'other');
  assert.equal(problems().length, 1);
  assert.equal(problems()[0].from, email.ALERT_FROM);
  assert.match(problems()[0].subject, /the instant reply to Dana Reyes didn't send \(Sunstead Test Plumbing\)/);
  assert.match(problems()[0].text, /Tried 3 times and stopped\./);
  assert.match(problems()[0].text, /portal\/admin\.html#\/exceptions/);
  assert.match(problems()[0].text, /Owner view → Fleet → Autopilot → Stop\./);
  assert.equal(leadEmails().length, 0, 'nothing reached the lead');
  assert.equal(fake.rows('autopilot_leads')[0].next_step, 'day2', 'the rest of the sequence carries on');
  assert.equal(await autopilot.raise(`${lead.id}:instant:failed`, { title: 'again', detail: 'again' }), false, 'the same problem raised again adds nothing');
  assert.equal(problems().length, 1);
});

test('exceptions: when the queue itself can\'t be written, the email still goes and says so', async () => {
  await withBroken('risk_flags', 500, async () => {
    assert.equal(await autopilot.raise('queue-down', { title: 'Autopilot: something broke', detail: 'Detail.', business: 'Sunstead Test Plumbing' }), true);
  });
  assert.equal(problems().length, 1);
  assert.match(problems()[0].text, /could not be added to your exception queue, so this email is the only record/);
});

test('exceptions: a send cut off part-way is marked not confirmed, raised once, and never sent again', async () => {
  const t = Date.now();
  const lead = await leadAt('day2', 1000, t, { created_at: new Date(t - 2 * DAY - 1000).toISOString() });
  await sb.db('POST', 'autopilot_sends', { body: { lead_id: lead.id, business_key: TEST_BIZ, kind: 'day2', to_address: lead.lead_email, status: 'sending', claimed_at: new Date(Date.now() - 20 * 60000).toISOString() } });
  let r = await autopilot.runDue({ now: new Date() });
  assert.equal(r.cut, 1);
  assert.equal(r.sent, 0);
  assert.equal(fake.rows('autopilot_sends')[0].status, 'unknown');
  assert.equal(leadEmails().length, 0, 'not sent a second time');
  assert.equal(openFlags()[0].source_id, `autopilot:${lead.id}:day2:cut`);
  assert.match(problems()[0].subject, /the day 2 follow-up may not have been sent/);
  assert.equal(fake.rows('pod_runs').at(-1).outcome, 'problem');
  assert.equal(fake.rows('autopilot_leads')[0].next_step, 'day7', 'the sequence moves on; day 7 still goes on its day');
  r = await autopilot.runDue({ now: new Date() });
  assert.equal(r.cut, 0);
  assert.equal(problems().length, 1);
  assert.equal(leadEmails().length, 0);
});

test('exceptions: a send claimed a minute ago is left alone (it may still be on its way)', async () => {
  const lead = await leadAt('day2', 1000);
  await sb.db('POST', 'autopilot_sends', { body: { lead_id: lead.id, business_key: TEST_BIZ, kind: 'day2', to_address: lead.lead_email, status: 'sending', claimed_at: new Date(Date.now() - 60000).toISOString() } });
  const r = await autopilot.runDue({ now: new Date() });
  assert.equal(r.cut, 0);
  assert.equal(fake.rows('autopilot_sends')[0].status, 'sending');
  assert.equal(openFlags().length, 0);
});

test('JOB DONE with no review link on file: no email to the customer, one item for the owner', async () => {
  const lead = await newTestLead();
  const { forms } = require(lib('form-owners.js'));
  const keep = forms[TEST_BIZ].reviewUrl;
  delete forms[TEST_BIZ].reviewUrl;
  try {
    sent = [];
    const r = await autopilot.applyTap(lead.id, 'done');
    assert.equal(r.review, 'no-link');
    await autopilot.applyTap(lead.id, 'done');
  } finally { forms[TEST_BIZ].reviewUrl = keep; }
  assert.equal(leadEmails().length, 0);
  assert.equal(openFlags().length, 1);
  assert.equal(openFlags()[0].source_id, `autopilot:nolink:${TEST_BIZ}`);
  assert.equal(problems().length, 1, 'pressing it twice is still one email');
});

test('JOB DONE while Autopilot is stopped: the status is recorded, no review request goes, and the page says why', async () => {
  await newTestLead();
  const done = linksIn(sent.find((m) => /New quote request/.test(m.subject)).text)['JOB DONE'];
  await pods.setSwitch(autopilot.POD, 'all', true, { by: 'owner' });
  const p = await tapPost(done);
  assert.match(p.body, /Marked as job done — follow-ups stopped\./);
  assert.match(p.body, /paused by Sunstead right now, so no review request went out/);
  assert.equal(fake.rows('autopilot_leads')[0].status, 'done');
  assert.equal(fake.rows('autopilot_leads')[0].review_requested_at, null);
  assert.equal(leadEmails().filter((m) => /Thanks for choosing/.test(m.subject)).length, 0);
  await pods.setSwitch(autopilot.POD, 'all', false, { by: 'owner' });
  assert.match((await tapPost(done)).body, /sent one review request/, 'pressing it again after the resume sends it');
});

test('pods: a switch that was never set reads as running; a missing table reads as unreadable, never as running', async () => {
  let s = await pods.switches('autopilot');
  assert.equal(s.ok, true);
  assert.equal(pods.stoppedFor(s, TEST_BIZ), null);
  await pods.setSwitch('autopilot', TEST_BIZ, true, { by: 'owner', reason: 'r' });
  await pods.setSwitch('site.health', 'all', true, { by: 'owner' });
  s = await pods.switches('autopilot');
  assert.equal(pods.stoppedFor(s, TEST_BIZ), 'scope');
  assert.equal(pods.stoppedFor(s, 'someone-else'), null, 'another pod\'s stop and another business\'s stop don\'t leak');
  await pods.setSwitch('autopilot', 'all', true, { by: 'owner' });
  assert.equal(pods.stoppedFor(await pods.switches('autopilot'), 'someone-else'), 'all');
  await withBroken('pod_switches', 404, async () => {
    const broken = await pods.switches('autopilot');
    assert.equal(broken.ok, false);
    assert.equal(broken.missing, true);
    assert.equal(pods.stoppedFor(broken, TEST_BIZ), 'unreadable');
  });
  assert.equal(pods.stoppedFor(null, TEST_BIZ), 'unreadable');
});
