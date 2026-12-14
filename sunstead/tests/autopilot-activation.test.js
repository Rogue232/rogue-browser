// Autopilot activation test (Phase 9): the whole routine on the test business, the gate it sets for
// every other business, what stops it from running, the stage-by-stage protocol the owner's page uses,
// the owner's Stop / Resume function, and that the four lead-facing emails match the approval doc.
// The real engine, form handler, tap function and mail code run. The database is an in-memory stand-in
// and the mail service is answered here: nothing leaves this machine. Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const fn = (f) => path.join(ROOT, 'netlify', 'functions', f);
const DAY = 86400000;

// Sets the local environment (Autopilot on, a throwaway link secret, a throwaway mail key).
const local = require(path.join(ROOT, 'scripts', 'autopilot-activation.cjs'));
const sb = require(lib('supabase.js'));
const email = require(lib('email.js'));
const fleet = require(lib('fleet.js'));
const pods = require(lib('pods.js'));
const autopilot = require(lib('autopilot.js'));
const activation = require(lib('autopilot-activation.js'));
const { forms, businessByKey } = require(lib('form-owners.js'));
const { OWNER } = email;
const TEST_BIZ = activation.TEST_KEY;
const GATE_BIZ = 'gate-roofing';

let users = {};
sb.userFromToken = async (t) => users[t] || null;
sb.getProfile = async (id) => Object.values(users).map((u) => u.profile).find((p) => p && p.id === id) || null;
const admin = require(fn('autopilot-admin.js')).handler;
const forward = require(fn('form-forward.js')).handler;

let fake, outbox;
const realLog = console.log, realErr = console.error;
const ENV = { AUTOPILOT_ENABLED: 'on', AUTOPILOT_LINK_SECRET: 'local-run-not-a-real-secret', RESEND_API_KEY: 'local-run' };
beforeEach(() => {
  ({ fake, outbox } = local.setup());
  fleet._reset();
  Object.assign(process.env, ENV);
  delete forms[GATE_BIZ];
  users = {
    owner: { id: 'u-owner', aal: 'aal2', profile: { id: 'u-owner', is_admin: true, email: OWNER } },
    helper: { id: 'u-helper', aal: 'aal2', profile: { id: 'u-helper', is_admin: true, email: 'helper@example.com' } },
    client: { id: 'u-client', aal: 'aal2', profile: { id: 'u-client', is_admin: false, email: 'client@example.com' } },
  };
  console.log = () => {}; console.error = () => {};
});
process.on('exit', () => { console.log = realLog; console.error = realErr; });

const open = (rows) => rows.filter((f) => !f.resolved_at);
const call = (token, body) => admin({ httpMethod: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }).then((r) => ({ status: r.statusCode, data: JSON.parse(r.body) }));
const blockers = (pre) => pre.checks.filter((c) => !c.ok && c.blocking !== false).map((c) => c.name);
const gateBusiness = () => { forms[GATE_BIZ] = { business: 'Gate Roofing Co', ownerEmail: 'owner@gate-roofing.example', domains: [], autopilot: true, ownerFirstName: 'Sam', reviewUrl: 'https://example.com/gate-review', timezone: 'America/New_York' }; };
async function dueLead(key, { step = 'day2', dueMsAgo = 60000, now = Date.now() } = {}) {
  const b = businessByKey(key);
  const rows = await sb.db('POST', 'autopilot_leads', {
    body: { created_at: new Date(now - 2 * DAY).toISOString(), business_key: key, business_name: b.business, is_test: !!b.test, lead_name: 'Pat Lee', lead_email: 'pat.lee@customer.example', service: 'Roof repair', next_step: step, next_due_at: new Date(now - dueMsAgo).toISOString() },
    prefer: 'return=representation',
  });
  return rows[0];
}

/* ---------------- the whole routine ---------------- */

test('activation: the full run passes, and every email it sends goes to the studio inbox', async () => {
  const r = await activation.runAll({ by: 'test' });
  assert.equal(r.ran, true);
  assert.equal(r.finished, true);
  assert.deepEqual(r.steps.filter((s) => !s.ok).map((s) => `${s.name} [${s.got}]`), [], 'no check failed');
  assert.equal(r.ok, true);
  assert.equal(r.total, 31);
  assert.equal(r.passed, 31);
  assert.deepEqual([...new Set(r.steps.map((s) => s.stage))], activation.STAGES.map((s) => s.name), 'all five stages ran, in order');

  assert.equal(outbox.length, 8, 'eight emails left');
  assert.equal(r.mail.length, 8);
  for (const m of outbox) assert.deepEqual(m.to, [OWNER], `"${m.subject}" went to the studio inbox only`);
  const subjects = outbox.map((m) => m.subject);
  for (const want of [/New quote request/, /We got your request/, /Following up on your request/, /One last follow-up/, /Thanks for choosing Sunstead Test Plumbing/, /Autopilot/]) {
    assert.ok(subjects.some((s) => want.test(s)), `an email matching ${want} was sent`);
  }
  assert.deepEqual(r.hosts.map((h) => h.what), ['the mail service'], 'the only outside service called was the mail service');

  const run = fake.rows('pod_runs').filter((x) => x.pod === autopilot.ACTIVATION_POD);
  assert.equal(run.length, 1);
  assert.equal(run[0].outcome, 'ok');
  assert.ok(run[0].finished_at);
  assert.match(run[0].summary, /^Passed: 31 of 31 checks, 8 emails, all to the studio inbox/);
  const logged = fake.rows('audit_log').filter((a) => a.kind === 'autopilot.activation');
  assert.equal(logged.length, 1);
  assert.equal(logged[0].outcome, 'done');
  assert.equal(await autopilot.activationPassed(), true);
});

test('activation: it cleans up after itself, except the one made-up failure left in the queue on purpose', async () => {
  await activation.runAll({ by: 'test' });
  const leads = fake.rows('autopilot_leads');
  assert.ok(leads.length >= 6, 'the test leads were made');
  for (const l of leads) {
    assert.equal(l.business_key, TEST_BIZ);
    assert.equal(l.is_test, true);
    assert.equal(l.lead_email, OWNER, 'every test lead\'s address is the studio inbox');
    assert.ok(l.sequence_stopped_at, 'no test lead is left with follow-ups due');
    assert.equal(l.next_step, null);
  }
  assert.deepEqual(fake.rows('pod_switches').filter((s) => s.stopped), [], 'the stop switch is released');
  const flags = open(fake.rows('risk_flags'));
  assert.equal(flags.length, 1);
  assert.match(flags[0].source_id, /^autopilot:.+:instant:failed$/);
  assert.match(flags[0].title, /didn't send \(Sunstead Test Plumbing\)/);
  const due = await autopilot.runDue({ now: new Date(Date.now() + 30 * DAY) });
  assert.equal(due.checked, 0, 'nothing is left for the scheduled run to send');
});

test('activation: email only, in every file this phase added', () => {
  for (const f of [lib('autopilot-activation.js'), lib('pods.js'), fn('autopilot-admin.js'), path.join(ROOT, 'portal', 'admin-autopilot.js'), path.join(ROOT, 'scripts', 'autopilot-activation.cjs')]) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /twilio|\bsms\b|text message|texting|messaging_service|sendText/i, `${path.basename(f)} has no text-message path`);
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'portal', 'admin-autopilot.js'), 'utf8'), /Email only\./);
});

/* ---------------- what stops it from running ---------------- */

const notReady = async (name) => {
  const r = await activation.start({ by: 'test' });
  assert.equal(r.ran, false);
  assert.equal(r.ok, false);
  assert.ok(blockers(r.preflight).some((b) => name.test(b)), `blocked by ${name}: ${blockers(r.preflight).join(' | ')}`);
  assert.equal(outbox.length, 0, 'nothing was sent');
  assert.equal(fake.rows('pod_runs').length, 0, 'no run was logged');
  assert.equal(fake.rows('autopilot_leads').length, 0, 'no lead was made');
};

test('not ready: Autopilot switched off in the environment', async () => {
  process.env.AUTOPILOT_ENABLED = '';
  await notReady(/switched on in the environment/);
});
test('not ready: no link secret, or no mail key', async () => {
  delete process.env.AUTOPILOT_LINK_SECRET;
  await notReady(/switched on in the environment/);
  process.env.AUTOPILOT_LINK_SECRET = ENV.AUTOPILOT_LINK_SECRET;
  delete process.env.RESEND_API_KEY;
  await notReady(/mail service key/);
});
test('not ready: stopped for everyone, or for the test business', async () => {
  await pods.setSwitch(autopilot.POD, 'all', true, { by: 'test' });
  await notReady(/not stopped/);
  await pods.setSwitch(autopilot.POD, 'all', false, { by: 'test' });
  await pods.setSwitch(autopilot.POD, TEST_BIZ, true, { by: 'test' });
  await notReady(/not stopped/);
});
test('not ready: Fleet Pause is on', async () => {
  fake.rows('fleet_controls').push({ id: 1, paused: true });
  fleet._reset();
  await notReady(/Fleet Pause is off/);
});
test('not ready: a table is missing, and the answer names the file to run', async () => {
  const db = sb.db;
  sb.db = async (m, p, o) => {
    if (/^pod_runs\b/.test(p)) throw Object.assign(new Error('Could not find the table'), { status: 404 });
    return db(m, p, o);
  };
  const r = await activation.start({ by: 'test' });
  assert.equal(r.ran, false);
  const tables = r.preflight.checks.find((c) => /database tables/.test(c.name));
  assert.equal(tables.ok, false);
  assert.match(tables.detail, /pod_runs \(supabase\/migration-finish-dec13\.sql\)/);
  assert.equal(outbox.length, 0);
});
test('not ready: the test business row no longer points at the studio inbox', async () => {
  const keep = forms[TEST_BIZ].ownerEmail;
  forms[TEST_BIZ].ownerEmail = 'someone@else.example';
  try { await notReady(/test business is on file/); } finally { forms[TEST_BIZ].ownerEmail = keep; }
  const flag = forms[TEST_BIZ].test;
  forms[TEST_BIZ].test = false;
  try { await notReady(/test business is on file/); } finally { forms[TEST_BIZ].test = flag; }
});
test('ready, with notes: no Fleet tables and a real client with Autopilot are said, and block nothing', async () => {
  gateBusiness();
  const db = sb.db;
  sb.db = async (m, p, o) => {
    if (/^fleet_controls\b/.test(p)) throw Object.assign(new Error('Could not find the table'), { status: 404 });
    return db(m, p, o);
  };
  fleet._reset();
  const pre = await activation.preflight();
  assert.equal(pre.ok, true);
  assert.deepEqual(blockers(pre), []);
  const notes = pre.checks.filter((c) => !c.ok && c.blocking === false).map((c) => `${c.name} ${c.detail}`).join(' | ');
  assert.match(notes, /Fleet Pause can hold Autopilot's emails/);
  assert.match(notes, /migration-fleet-dec6\.sql/);
  assert.equal(pre.checks.find((c) => /Real clients with Autopilot/.test(c.name)).detail, 'Gate Roofing Co');
});

/* ---------------- a broken engine must fail the test ---------------- */

test('a broken engine fails: a stop switch that is ignored', async () => {
  const real = pods.stoppedFor;
  pods.stoppedFor = () => null;
  let r;
  try { r = await activation.runAll({ by: 'test' }); } finally { pods.stoppedFor = real; }
  assert.equal(r.finished, true);
  assert.equal(r.ok, false);
  const failed = r.steps.filter((s) => !s.ok);
  assert.ok(failed.length >= 1);
  assert.ok(failed.every((s) => s.stage === 'guards'), 'the failure is in the stop-switch stage');
  assert.equal(fake.rows('pod_runs')[0].outcome, 'failed');
  assert.equal(await autopilot.activationPassed(), false);
  assert.deepEqual(fake.rows('pod_switches').filter((s) => s.stopped), [], 'the switch is released even when the stage fails');
  assert.deepEqual(fake.rows('autopilot_leads').filter((l) => !l.sequence_stopped_at).map((l) => l.lead_name), [], 'and every lead it made is closed, the one that should never have existed included');
  assert.equal((await autopilot.runDue({ now: new Date(Date.now() + 30 * DAY) })).checked, 0);
});

test('a broken engine fails: the mail service refuses the day 2 follow-up', async () => {
  const good = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (/Following up on your request/.test(JSON.parse(init.body).subject)) return { ok: false, status: 500, json: async () => ({ message: 'boom' }), text: async () => 'boom' };
    return good(url, init);
  };
  let r;
  try { r = await activation.runAll({ by: 'test' }); } finally { globalThis.fetch = good; }
  assert.equal(r.finished, true);
  assert.equal(r.ok, false);
  assert.ok(r.steps.some((s) => !s.ok && s.stage === 'sequence'));
  assert.match(r.summary, /^Did not pass/);
  assert.equal(await autopilot.activationPassed(), false);
  assert.equal(fake.rows('audit_log').find((a) => a.kind === 'autopilot.activation').outcome, 'failed');
});

/* ---------------- the gate: no pass, no emails for anyone but the test business ---------------- */

test('gate: a client with Autopilot sends nothing until the activation test has passed on this site', async () => {
  gateBusiness();
  const r = await forward({ httpMethod: 'POST', headers: {}, queryStringParameters: null, body: JSON.stringify({ form_name: GATE_BIZ, data: { name: 'Pat Lee', email: 'pat.lee@customer.example', service: 'Roof repair' } }) });
  assert.equal(r.statusCode, 200);
  assert.equal(fake.rows('autopilot_leads').length, 0, 'no sequence starts');
  const alert = outbox.find((m) => /New quote request/.test(m.subject));
  assert.ok(alert, 'the owner still gets the lead alert');
  assert.deepEqual(alert.to, ['owner@gate-roofing.example']);
  assert.doesNotMatch(alert.text, /WON|autopilot-tap/, 'a plain alert, no WON / LOST / JOB DONE links');
  assert.equal(outbox.filter((m) => m.to.includes('pat.lee@customer.example')).length, 0, 'the lead gets nothing');
});

test('gate: held follow-ups are said once a day in the owner\'s queue, then go out after a pass, and stop again after a later fail', async () => {
  gateBusiness();
  const now = new Date();
  const lead = await dueLead(GATE_BIZ, { now: now.getTime() });
  let r = await autopilot.runDue({ now });
  assert.equal(r.notActivated, 1);
  assert.equal(r.sent, 0);
  assert.equal(outbox.filter((m) => m.to.includes('pat.lee@customer.example')).length, 0);
  let flags = open(fake.rows('risk_flags'));
  assert.equal(flags.length, 1);
  assert.equal(flags[0].source_id, `autopilot:gate:${now.toISOString().slice(0, 10)}`);
  assert.match(flags[0].title, /holding 1 follow-up: the last activation test didn't pass/);
  assert.equal(outbox.length, 1, 'one email to the studio about it');
  assert.deepEqual(outbox[0].to, [OWNER]);
  r = await autopilot.runDue({ now });
  assert.equal(r.notActivated, 1);
  assert.equal(outbox.length, 1, 'the same day adds no second email');
  assert.equal(open(fake.rows('risk_flags')).length, 1);
  assert.equal(fake.rows('autopilot_leads').find((l) => l.id === lead.id).next_step, 'day2', 'the step stays due');

  const pass = await activation.runAll({ by: 'test' });
  assert.equal(pass.ok, true);
  const before = outbox.length;
  r = await autopilot.runDue({ now });
  assert.equal(r.sent, 1);
  assert.equal(outbox.length, before + 1);
  assert.deepEqual(outbox.at(-1).to, ['pat.lee@customer.example']);
  assert.match(outbox.at(-1).from, /^"Gate Roofing Co" </);

  // A later run that fails closes the gate again: it is always the latest run that counts.
  await pods.logRun({ pod: autopilot.ACTIVATION_POD, scope: TEST_BIZ, outcome: 'failed', summary: 'Did not pass', startedAt: new Date(Date.now() + 60000).toISOString() });
  assert.equal(await autopilot.activationPassed(), false);
  const second = await dueLead(GATE_BIZ, { now: now.getTime() });
  assert.equal(await autopilot.sendStep(second, businessByKey(GATE_BIZ), 'day2', now), 'not_activated');
  assert.equal(await autopilot.sendStep(await dueLead(TEST_BIZ, { now: now.getTime() }), businessByKey(TEST_BIZ), 'day2', now), 'sent', 'the test business is never gated');
});

test('gate: a test that was started and never finished counts as not passed', async () => {
  const first = await activation.start({ by: 'test' });
  assert.equal(first.finished, false);
  assert.equal(fake.rows('pod_runs')[0].outcome, 'running');
  assert.equal(await autopilot.activationPassed(), false);
  const last = await activation.latest();
  assert.equal(last.finished, false);
  assert.equal(last.ok, false);
});

/* ---------------- one stage a request (what the owner's page does) ---------------- */

test('stages: start runs the first, next runs one more each time, and a finished run can\'t be run again', async () => {
  let r = await activation.start({ by: 'test' });
  assert.equal(r.ran, true);
  assert.equal(r.finished, false);
  assert.equal(r.stage, 1);
  assert.deepEqual(r.stages.map((s) => s.done), [true, false, false, false, false]);
  const seen = [r.stage];
  while (!r.finished) { r = await activation.next(r.run, { by: 'test' }); seen.push(r.stage); }
  assert.deepEqual(seen, [1, 2, 3, 4, 5]);
  assert.equal(r.ok, true);
  assert.equal(r.preflight.checks.length > 5, true, 'the readiness list is kept with the report');
  const mail = outbox.length, runs = fake.rows('pod_runs').length;
  const again = await activation.next(r.run, { by: 'test' });
  assert.equal(again.finished, true);
  assert.equal(again.ok, true);
  assert.equal(outbox.length, mail, 'asking again sends nothing');
  assert.equal(fake.rows('pod_runs').length, runs);
  const none = await activation.next('00000000-0000-4000-8000-000000000000', { by: 'test' });
  assert.equal(none.ran, false);
  assert.match(none.error, /No such run/);
});

test('stages: next refuses a run row that belongs to another pod', async () => {
  const other = await pods.logRun({ pod: autopilot.POD, outcome: 'ok', summary: '1 sent' });
  const r = await activation.next(other.id, { by: 'test' });
  assert.match(r.error, /No such run/);
  assert.equal(outbox.length, 0);
});

/* ---------------- Owner view → Fleet → Autopilot ---------------- */

test('autopilot-admin: admins only', async () => {
  for (const token of ['nobody', 'client']) {
    for (const action of ['status', 'stop', 'resume', 'test_start', 'test_next', 'test_check']) {
      const r = await call(token, { action, run: '1' });
      assert.equal(r.status, 403, `${token} ${action}`);
    }
  }
  assert.equal(fake.rows('pod_switches').length, 0);
  assert.equal(fake.rows('pod_runs').length, 0);
  assert.equal(outbox.length, 0);
  const get = await admin({ httpMethod: 'GET', headers: { authorization: 'Bearer owner' } });
  assert.equal(get.statusCode, 405);
});

test('autopilot-admin status: who has it, the switch, and "not sellable" until a run has passed', async () => {
  let r = await call('owner', { action: 'status' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.environment, { on: true, flag: true, linkSecret: true, inbound: false });
  assert.deepEqual(r.data.tables, { autopilot: true, switches: true, runs: true });
  assert.deepEqual(r.data.businesses, [{ key: TEST_BIZ, business: 'Sunstead Test Plumbing', test: true, reviewLink: true, stopped: false }]);
  assert.equal(r.data.stop.readable, true);
  assert.equal(r.data.stop.all, null);
  assert.equal(r.data.canResume, true);
  assert.equal(r.data.activation, null);
  assert.equal(r.data.sellable, false);
  assert.deepEqual(r.data.stages.map((s) => s.name), ['request', 'sequence', 'taps', 'guards', 'finish']);
  assert.equal((await call('helper', { action: 'status' })).data.canResume, false);

  await activation.runAll({ by: 'test' });
  r = await call('owner', { action: 'status' });
  assert.equal(r.data.sellable, true);
  assert.equal(r.data.activation.ok, true);
  assert.equal(r.data.last30.sent, 5, 'the five emails to leads: instant, day 2, day 7, review, and the one after resume');
  assert.equal(r.data.last30.failed, 1, 'the made-up failure');
  assert.equal(r.data.problems.length, 1);
  assert.equal(r.data.waiting, 0);
  assert.ok(r.data.recent.length >= 5);
  assert.ok(r.data.recent.every((s) => s.business === 'Sunstead Test Plumbing'));
});

test('autopilot-admin stop and resume: any admin stops, only the owner resumes, and each is in the audit log', async () => {
  const lead = await dueLead(TEST_BIZ);
  let r = await call('helper', { action: 'stop', scope: 'all', reason: 'Checking a complaint' });
  assert.equal(r.status, 200);
  assert.equal(r.data.did, 'stop');
  assert.equal(r.data.stop.all.by, 'helper@example.com');
  assert.equal(r.data.stop.all.reason, 'Checking a complaint');
  let run = await autopilot.runDue({ now: new Date() });
  assert.equal(run.stopped, true);
  assert.equal(outbox.length, 0, 'stopped: nothing goes out');

  r = await call('helper', { action: 'resume', scope: 'all' });
  assert.equal(r.status, 403);
  assert.match(r.data.error, /Only the owner can resume/);
  assert.equal(fake.rows('pod_switches')[0].stopped, true, 'still stopped');

  r = await call('owner', { action: 'resume', scope: 'all' });
  assert.equal(r.status, 200);
  assert.equal(r.data.stop.all, null);
  run = await autopilot.runDue({ now: new Date() });
  assert.equal(run.sent, 1, 'the follow-up that waited goes out after the resume');
  assert.equal(fake.rows('autopilot_leads').find((l) => l.id === lead.id).next_step, 'day7');

  const log = fake.rows('audit_log').filter((a) => /^autopilot\.(stop|resume)$/.test(a.kind)).map((a) => `${a.kind} ${a.outcome} ${a.actor}`);
  assert.deepEqual(log, ['autopilot.stop done helper@example.com', 'autopilot.resume refused helper@example.com', `autopilot.resume done ${OWNER}`]);
});

test('autopilot-admin stop: one business only, and never a business without Autopilot', async () => {
  gateBusiness();
  await activation.runAll({ by: 'test' });
  const sentBefore = outbox.length;
  let r = await call('helper', { action: 'stop', scope: GATE_BIZ });
  assert.equal(r.status, 200);
  assert.equal(r.data.businesses.find((b) => b.key === GATE_BIZ).stopped, true);
  assert.equal(r.data.businesses.find((b) => b.key === TEST_BIZ).stopped, false);
  await dueLead(GATE_BIZ); await dueLead(TEST_BIZ);
  const run = await autopilot.runDue({ now: new Date() });
  assert.equal(run.waiting, 1, 'the stopped business waits');
  assert.equal(run.sent, 1, 'the other one sends');
  assert.equal(outbox.length, sentBefore + 1);
  for (const scope of ['carone-quote', 'sunstead-inquiry', 'no-such-business']) {
    r = await call('owner', { action: 'stop', scope });
    assert.equal(r.status, 422, scope);
  }
  assert.equal(fake.rows('pod_switches').filter((s) => s.stopped).length, 1);
});

test('autopilot-admin test: refused with the reasons when it isn\'t ready, otherwise one stage a request', async () => {
  await call('owner', { action: 'stop', scope: TEST_BIZ });
  let r = await call('owner', { action: 'test_start' });
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'not_ready');
  assert.ok(blockers(r.data.preflight).some((b) => /not stopped/.test(b)));
  assert.equal(outbox.length, 0);
  await call('owner', { action: 'resume', scope: TEST_BIZ });

  r = await call('owner', { action: 'test_check' });
  assert.equal(r.data.preflight.ok, true);
  r = await call('owner', { action: 'test_start' });
  assert.equal(r.status, 200);
  assert.equal(r.data.test.finished, false);
  let guard = 0;
  while (!r.data.test.finished && guard++ < 10) r = await call('owner', { action: 'test_next', run: r.data.test.run });
  assert.equal(r.data.test.ok, true);
  assert.equal(r.data.test.by, OWNER);
  for (const bad of ['', 'drop table', '../x', null]) assert.equal((await call('owner', { action: 'test_next', run: bad })).status, 400);
  assert.equal((await call('owner', { action: 'nope' })).status, 400);
});

/* ---------------- the four emails are the ones in the approval doc ---------------- */

test('the four lead-facing emails match docs/autopilot-emails.md word for word', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'autopilot-emails.md'), 'utf8');
  const blocks = [...doc.matchAll(/^Subject: `([^`]+)`\n\n```\n([\s\S]*?)\n```/gm)].map((m) => ({ subject: m[1], text: m[2] }));
  assert.equal(blocks.length, 4, 'the doc holds four emails');
  const lead = { id: '11111111-2222-4333-8444-555555555555', lead_name: 'FIRSTNAME', service: 'SERVICE' };
  const owner = { business: 'BUSINESS', ownerFirstName: 'OWNERNAME', reviewUrl: 'REVIEWLINK' };
  const fill = (s) => s.replaceAll('{first name}', 'FIRSTNAME').replaceAll('{business}', 'BUSINESS').replaceAll('{service}', 'SERVICE')
    .replaceAll('{owner first name}', 'OWNERNAME').replaceAll('{review link}', 'REVIEWLINK');
  ['instant', 'day2', 'day7', 'review'].forEach((kind, i) => {
    const made = autopilot.leadTemplates[kind](lead, owner);
    const text = made.text.replace(/https:\/\/\S*autopilot-tap\S*/g, '{stop link}');
    assert.equal(made.subject, fill(blocks[i].subject), `${kind} subject`);
    assert.equal(text, fill(blocks[i].text), `${kind} text`);
    assert.doesNotMatch(fill(blocks[i].text), /\{(?!stop link\})[a-z ]+\}/, `${kind}: no placeholder the code doesn't fill`);
  });
  assert.match(doc, /waiting for the owner's approval/);
});

test('the lead\'s stop link is under the two follow-ups only, and the footer is under all four', () => {
  const lead = { id: '11111111-2222-4333-8444-555555555555', lead_name: 'Dana Reyes', service: 'Water heater' };
  const owner = businessByKey(TEST_BIZ);
  const address = require(lib('email-pack.js')).ADDRESS;
  for (const kind of ['instant', 'day2', 'day7', 'review']) {
    const { text } = autopilot.leadTemplates[kind](lead, owner);
    assert.ok(text.endsWith(`--\nSent for Sunstead Test Plumbing by Sunstead Studio, ${address}`), `${kind} footer`);
    assert.equal(/Stop them here:\nhttps:\/\/sunsteadstudio\.com\/\.netlify\/functions\/autopilot-tap\?/.test(text), kind === 'day2' || kind === 'day7', `${kind} stop link`);
  }
});
