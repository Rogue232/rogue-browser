// Fleet: HQ sync signatures and payloads, the Fleet Pause gate on outbound email, owner-only resume,
// and the outbox flush. Supabase and Resend are mocked (no network, no database). Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const lib = (f) => path.join(__dirname, '..', 'netlify', 'lib', f);
const fn = (f) => path.join(__dirname, '..', 'netlify', 'functions', f);
const sb = require(lib('supabase.js'));
const fleet = require(lib('fleet.js'));
const email = require(lib('email.js'));

let tables, calls, sentMail, users, profiles;
const realDb = sb.db, realUser = sb.userFromToken, realProfile = sb.getProfile, realFetch = global.fetch;
beforeEach(() => {
  fleet._reset();
  process.env.RESEND_API_KEY = 'test-key';
  process.env.FLEET_SYNC_SECRET = 'test-secret';
  delete process.env.FLEET_OWNER_EMAIL;
  tables = { fleet_controls: [{ id: 1, paused: false }], outbox: [], fleet_sync_runs: [] };
  calls = []; sentMail = [];
  users = { tok_owner: { id: 'own' }, tok_partner: { id: 'par' }, tok_client: { id: 'cli' } };
  profiles = {
    own: { id: 'own', email: 'hello@sunsteadstudio.com', is_admin: true },
    par: { id: 'par', email: 'partner@example.com', is_admin: true },
    cli: { id: 'cli', email: 'client@example.com', is_admin: false },
  };
  sb.userFromToken = async (t) => users[t] || null;
  sb.getProfile = async (id) => profiles[id] || null;
  sb.db = async (method, p, opts = {}) => {
    calls.push([method, p, opts.body, opts.prefer]);
    const [table, query = ''] = p.split('?');
    const q = new URLSearchParams(query);
    const rows = tables[table] || (tables[table] = []);
    const match = (r) => [...q.entries()].every(([k, v]) => {
      if (['select', 'order', 'limit', 'on_conflict'].includes(k)) return true;
      if (v.startsWith('eq.')) return String(r[k]) === decodeURIComponent(v.slice(3));
      if (v.startsWith('lt.')) return String(r[k]) < decodeURIComponent(v.slice(3));
      return true;
    });
    if (method === 'GET') return rows.filter(match);
    if (method === 'POST') {
      const list = Array.isArray(opts.body) ? opts.body : [opts.body];
      const key = q.get('on_conflict');
      const out = list.map((b, i) => {
        const hit = key && rows.find((r) => r[key] === b[key]);
        if (hit) return Object.assign(hit, b);
        const row = Object.assign({ id: 'row-' + rows.length + '-' + i, created_at: new Date(Date.now() + rows.length).toISOString(), attempts: 0 }, b);
        rows.push(row); return row;
      });
      return out;
    }
    if (method === 'PATCH') { const hit = rows.filter(match); hit.forEach((r) => Object.assign(r, opts.body)); return hit; }
    if (method === 'DELETE') { const keep = rows.filter((r) => !match(r)); const gone = rows.length - keep.length; tables[table] = keep; return gone; }
    return [];
  };
  global.fetch = async (url, init) => {
    if (String(url).includes('api.resend.com')) { sentMail.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ id: 'mail' }) }; }
    throw new Error('unexpected fetch ' + url);
  };
});
process.on('exit', () => { sb.db = realDb; sb.userFromToken = realUser; sb.getProfile = realProfile; global.fetch = realFetch; });

const ALERT = email.ALERT_FROM;

/* ---------------- signatures ---------------- */
test('fleet signature: good one passes; wrong secret, edited body and old timestamps fail', () => {
  const body = '{"clients":[]}';
  const header = fleet.sign(body, 's3cret', 1000);
  assert.equal(fleet.verify(body, header, 's3cret', 300, 1100), true);
  assert.equal(fleet.verify(body, header, 'other', 300, 1100), false);
  assert.equal(fleet.verify(body + ' ', header, 's3cret', 300, 1100), false);
  assert.equal(fleet.verify(body, header, 's3cret', 300, 2000), false, 'outside the 5-minute window');
  assert.equal(fleet.verify(body, '', 's3cret'), false);
  assert.equal(fleet.verify(body, 'garbage', 's3cret'), false);
  assert.equal(fleet.verify('', fleet.sign('', 'k', 50), 'k', 300, 60), true, 'empty-body GET can be signed');
});

/* ---------------- payloads ---------------- */
test('HQ payload: fields are typed, unknown fields kept in raw, keyless rows skipped, duplicates collapse', () => {
  const r = fleet.readPayload({
    source: 'hq-mac',
    full: ['clients', 'nope'],
    clients: [
      { id: 'carone', business_name: 'Carone Care Maintenance', plan: 'core', leads_30d: '4', phone_leads_30d: 0, last_check_at: '2026-12-06T10:00:00Z', profile_id: 'not-a-uuid', extra: 'kept' },
      { business_name: 'no id' },
      { id: 'carone', business_name: 'Carone Care Maintenance', plan: 'core', leads_30d: 5 },
    ],
    money: [{ day: '2026-12-06T00:00:00Z', mrr_cents: 15000.4 }, { day: 'bad' }],
    risks: 'not a list',
  }, '2026-12-06T12:00:00.000Z');
  assert.equal(r.source, 'hq-mac');
  assert.equal(r.rows.clients.length, 1);
  assert.equal(r.rows.clients[0].leads_30d, 5, 'the last copy of a duplicate wins');
  assert.equal(r.rows.clients[0].profile_id, null, 'bad uuids are dropped, not sent to the database');
  assert.equal(r.rows.clients[0].synced_at, '2026-12-06T12:00:00.000Z');
  assert.deepEqual(r.rows.money.map((m) => [m.day, m.mrr_cents]), [['2026-12-06', 15000]]);
  assert.deepEqual([...r.full], ['clients']);
  assert.ok(r.problems.some((p) => p.includes('clients[1]')));
  assert.ok(r.problems.some((p) => p.includes('risks must be a list')));
  assert.equal(fleet.readPayload([]).problems.length, 1);
  const first = fleet.readPayload({ clients: [{ id: 'a', extra: 1 }] }).rows.clients[0];
  assert.deepEqual(first.raw, { id: 'a', extra: 1 });
});

/* ---------------- the pause gate on email ---------------- */
test('Fleet Pause: client emails are held, not sent, while paused', async () => {
  tables.fleet_controls[0].paused = true;
  const r = await email.sendEmail({ to: 'client@example.com', subject: 'Got it', text: 'hi' });
  assert.equal(r.held, true);
  assert.equal(sentMail.length, 0);
  assert.equal(tables.outbox.length, 1);
  assert.deepEqual(tables.outbox[0].to_addresses, ['client@example.com']);
  assert.equal(tables.outbox[0].status, 'held');
});

test('Fleet Pause never holds lead alerts or owner alerts (lead alerts work exactly as before)', async () => {
  tables.fleet_controls[0].paused = true;
  await email.sendEmail({ to: 'owner@caronecare.example', from: ALERT, subject: 'New lead', text: 'x' });
  await email.sendEmail({ to: 'hello@sunsteadstudio.com', subject: 'New signup', text: 'x' });
  await email.sendEmail({ to: ['Hello@SunsteadStudio.com'], from: ALERT, subject: 'Lead copy', text: 'x' });
  assert.equal(sentMail.length, 3);
  assert.equal(tables.outbox.length, 0);
  assert.equal(sentMail[0].from, ALERT, 'the alert still sends from the alerts address');
  assert.ok(!calls.some(([m, p]) => p.startsWith('fleet_controls')), 'exempt sends do not even read the pause state');
});

test('Fleet Pause: not paused, or pause state unreadable, sends as before', async () => {
  await email.sendEmail({ to: 'client@example.com', subject: 'a', text: 'b' });
  assert.equal(sentMail.length, 1);
  fleet._reset();
  sb.db = async () => { throw new Error('db down'); };
  await email.sendEmail({ to: 'client@example.com', subject: 'a', text: 'b' });
  assert.equal(sentMail.length, 2);
});

test('mixed recipients (owner plus a client) are held while paused', () => {
  assert.equal(fleet.isExempt({ to: ['hello@sunsteadstudio.com', 'c@x.com'] }, { owner: email.OWNER, alertFrom: ALERT }), false);
  assert.equal(fleet.isExempt({ to: 'c@x.com', from: 'Sunstead Studio <hello@sunsteadstudio.com>' }, { owner: email.OWNER, alertFrom: ALERT }), false);
});

/* ---------------- control: pause and owner-only resume ---------------- */
const control = () => require(fn('fleet-control.js')).handler;
const post = (tok, body) => ({ httpMethod: 'POST', headers: tok ? { authorization: 'Bearer ' + tok } : {}, body: JSON.stringify(body) });

test('fleet-control: any admin can pause; clients and signed-out visitors cannot', async () => {
  assert.equal((await control()(post(null, { action: 'pause' }))).statusCode, 403);
  assert.equal((await control()(post('tok_client', { action: 'pause' }))).statusCode, 403);
  const r = await control()(post('tok_partner', { action: 'pause', reason: 'checking a bad template' }));
  assert.equal(r.statusCode, 200);
  assert.equal(tables.fleet_controls[0].paused, true);
  assert.equal(tables.fleet_controls[0].paused_by, 'partner@example.com');
});

test('fleet-control: only the owner can resume, and resuming sends what was held, in order', async () => {
  tables.fleet_controls[0].paused = true;
  await email.sendEmail({ to: 'a@x.com', subject: 'first', text: '1' });
  await email.sendEmail({ to: 'b@x.com', subject: 'second', text: '2' });
  assert.equal(sentMail.length, 0);
  const denied = await control()(post('tok_partner', { action: 'resume' }));
  assert.equal(denied.statusCode, 403);
  assert.equal(tables.fleet_controls[0].paused, true, 'still paused');
  // Resuming sends mail to clients, so the first press only says what will happen.
  const first = await control()(post('tok_owner', { action: 'resume' }));
  assert.equal(first.statusCode, 409);
  const asked = JSON.parse(first.body);
  assert.equal(asked.needs_confirm, true);
  assert.match(asked.restate, /sends the 2 held emails to clients and leads now/);
  assert.equal(tables.fleet_controls[0].paused, true, 'nothing happened on the first press');
  assert.equal(sentMail.length, 0);
  assert.equal((await control()(post('tok_owner', { action: 'resume', confirm: 'not-the-token' }))).statusCode, 409);
  const ok = await control()(post('tok_owner', { action: 'resume', confirm: asked.token }));
  assert.equal(ok.statusCode, 200);
  assert.equal(tables.fleet_controls[0].paused, false);
  assert.deepEqual(sentMail.map((m) => m.subject), ['first', 'second']);
  assert.ok(tables.outbox.every((r) => r.status === 'sent'));
  assert.equal(JSON.parse(ok.body).flushed.sent, 2);
});

test('fleet-control: the owner can be set by FLEET_OWNER_EMAIL', async () => {
  process.env.FLEET_OWNER_EMAIL = 'partner@example.com';
  tables.fleet_controls[0].paused = true;
  const first = JSON.parse((await control()(post('tok_partner', { action: 'resume' }))).body);
  assert.equal(first.needs_confirm, true, 'the named owner gets the question, not a refusal');
  assert.equal((await control()(post('tok_partner', { action: 'resume', confirm: first.token }))).statusCode, 200);
});

test('outbox flush does nothing while paused and never sends one email twice', async () => {
  tables.fleet_controls[0].paused = true;
  await email.sendEmail({ to: 'a@x.com', subject: 'one', text: '1' });
  const skipped = await fleet.flushOutbox({ deliver: email.deliver });
  assert.equal(skipped.skipped, true);
  assert.equal(sentMail.length, 0);
  tables.fleet_controls[0].paused = false; fleet._reset();
  const [a, b] = await Promise.all([fleet.flushOutbox({ deliver: email.deliver }), fleet.flushOutbox({ deliver: email.deliver })]);
  assert.equal(a.sent + b.sent, 1);
  assert.equal(sentMail.length, 1);
});

/* ---------------- sync endpoint ---------------- */
const sync = () => require(fn('fleet-sync.js')).handler;
const signed = (method, body) => ({ httpMethod: method, headers: { 'x-fleet-signature': fleet.sign(body, 'test-secret') }, body: body || null });

test('fleet-sync: refuses unsigned pushes and is closed until the secret is set', async () => {
  assert.equal((await sync()({ httpMethod: 'POST', headers: {}, body: '{}' })).statusCode, 401);
  assert.equal((await sync()({ httpMethod: 'POST', headers: { 'x-fleet-signature': fleet.sign('{}', 'wrong') }, body: '{}' })).statusCode, 401);
  delete process.env.FLEET_SYNC_SECRET;
  assert.equal((await sync()(signed('POST', '{}'))).statusCode, 503);
});

test('fleet-sync: a signed push upserts each list, a full push removes what HQ no longer sends, and the run is logged', async () => {
  tables.fleet_pods = [{ id: 'old-pod', synced_at: '2020-01-01T00:00:00.000Z' }];
  const body = JSON.stringify({ full: ['pods'], clients: [{ id: 'carone', business_name: 'Carone Care Maintenance', leads_30d: 3 }], pods: [{ id: 'pod-1', status: 'ok' }] });
  const r = await sync()(signed('POST', body));
  assert.equal(r.statusCode, 200);
  const out = JSON.parse(r.body);
  assert.deepEqual(out.counts, { clients: 1, pods: 1 });
  assert.equal(out.paused, false);
  assert.deepEqual(tables.fleet_pods.map((p) => p.id), ['pod-1']);
  assert.equal(tables.fleet_clients[0].business_name, 'Carone Care Maintenance');
  assert.ok(calls.some(([m, p, , prefer]) => m === 'POST' && p === 'fleet_clients?on_conflict=id' && prefer.includes('merge-duplicates')));
  assert.equal(tables.fleet_sync_runs.length, 1);
  assert.equal(tables.fleet_sync_runs[0].ok, true);
  // a second push with the same id updates the row instead of adding one
  await sync()(signed('POST', JSON.stringify({ clients: [{ id: 'carone', leads_30d: 4 }] })));
  assert.equal(tables.fleet_clients.length, 1);
  assert.equal(tables.fleet_clients[0].leads_30d, 4);
});

test('fleet-sync: a signed GET tells pods whether the fleet is paused', async () => {
  tables.fleet_controls[0] = { id: 1, paused: true, paused_at: '2026-12-06T12:00:00Z', paused_reason: 'checking' };
  const r = await sync()(signed('GET', ''));
  assert.equal(r.statusCode, 200);
  assert.equal(JSON.parse(r.body).paused, true);
  assert.equal((await sync()({ httpMethod: 'GET', headers: {}, body: null })).statusCode, 401);
});
