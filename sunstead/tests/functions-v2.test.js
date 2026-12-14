// Portal v2, Phase 1 — the new Netlify functions, with Supabase mocked (no network, no database).
// Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fn = (f) => path.join(__dirname, '..', 'netlify', 'functions', f);
const sb = require(path.join(__dirname, '..', 'netlify', 'lib', 'supabase.js'));

// One fake database for every test. Each test sets the users, profiles and rows it needs.
let users, profiles, tables, calls;
const realDb = sb.db, realUser = sb.userFromToken, realProfile = sb.getProfile;
beforeEach(() => {
  users = { tok_owner: { id: 'own' }, tok_staff: { id: 'stf' }, tok_admin: { id: 'adm' }, tok_other: { id: 'oth' } };
  profiles = {
    own: { id: 'own', email: 'own@x.com', plan: 'upkeep', plan_status: 'active', domain: 'https://www.owner.com/', is_admin: false },
    stf: { id: 'stf', email: 'staff@x.com', plan: null, plan_status: 'none', domain: null, is_admin: false },
    adm: { id: 'adm', email: 'admin@x.com', plan: null, plan_status: 'none', domain: null, is_admin: true },
    oth: { id: 'oth', email: 'oth@x.com', plan: null, plan_status: 'none', domain: 'other.com', is_admin: false },
  };
  tables = { team_members: [{ business_id: 'own', user_id: 'stf', role: 'staff' }], analytics_sites: [], activity_log: [], health_checks: [] };
  calls = [];
  sb.userFromToken = async (t) => users[t] || null;
  sb.getProfile = async (id) => profiles[id] || null;
  sb.db = async (method, p, opts = {}) => {
    calls.push([method, p, opts.body]);
    const [table, query = ''] = p.split('?');
    const q = new URLSearchParams(query);
    if (table === 'rpc/analytics_salt') return 'daily-salt';
    if (table === 'rpc/analytics_ingest') return tables.ingestResult || 'ok';
    if (table === 'rpc/analytics_rollup') return 4;
    const rows = tables[table] || (tables[table] = []);
    const match = (r) => [...q.entries()].every(([k, v]) => ['select', 'order', 'limit'].includes(k) || !v.startsWith('eq.') || String(r[k]) === decodeURIComponent(v.slice(3)));
    if (method === 'GET') return rows.filter(match);
    if (method === 'POST') { const row = Object.assign({ id: 'new-' + rows.length, created_at: new Date().toISOString() }, opts.body); rows.push(row); return [row]; }
    if (method === 'PATCH') { const hit = rows.filter(match); hit.forEach((r) => Object.assign(r, opts.body)); return hit; }
    return [];
  };
});
process.on('exit', () => { sb.db = realDb; sb.userFromToken = realUser; sb.getProfile = realProfile; });

const post = (token, body, extra = {}) => Object.assign({ httpMethod: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body: JSON.stringify(body || {}) }, extra);
const out = (r) => (r.body ? JSON.parse(r.body) : null);

/* ---------------- analytics-site ---------------- */
test('analytics-site: owner turns analytics on; key, allowlist and snippet are created once', async () => {
  const { handler } = require(fn('analytics-site.js'));
  const r = await handler(post('tok_owner', { action: 'create' }));
  assert.equal(r.statusCode, 200);
  const site = out(r).site;
  assert.match(site.site_key, /^ss_[a-z0-9]{20}$/);
  assert.equal(site.domain, 'owner.com');
  assert.deepEqual(site.allowed_origins, ['https://owner.com', 'https://www.owner.com']);
  assert.match(site.snippet, /^<script async src="https:\/\/sunsteadstudio\.com\/ss\.js" data-site="ss_[a-z0-9]{20}"><\/script>$/);
  assert.equal(tables.activity_log.length, 1);
  const again = await handler(post('tok_owner', { action: 'create' }));
  assert.equal(out(again).created, false);
  assert.equal(tables.analytics_sites.length, 1);
});

test('analytics-site: staff can read but not change; strangers are refused; plan and domain are required', async () => {
  const { handler } = require(fn('analytics-site.js'));
  await handler(post('tok_owner', { action: 'create' }));
  const read = await handler(post('tok_staff', { action: 'get', business_id: 'own' }));
  assert.equal(read.statusCode, 200);
  assert.equal(out(read).role, 'staff');
  assert.ok(out(read).site.site_key);
  assert.equal((await handler(post('tok_staff', { action: 'update', business_id: 'own', timezone: 'America/Chicago' }))).statusCode, 403);
  assert.equal((await handler(post('tok_other', { action: 'get', business_id: 'own' }))).statusCode, 403);
  assert.equal((await handler(post(null, { action: 'get' }))).statusCode, 401);
  const noPlan = await handler(post('tok_other', { action: 'create' }));
  assert.equal(noPlan.statusCode, 403);
  assert.equal(out(noPlan).code, 'plan_required');
  profiles.oth.plan = 'upkeep'; profiles.oth.plan_status = 'active'; profiles.oth.domain = 'none yet';
  assert.equal((await handler(post('tok_other', { action: 'create' }))).statusCode, 422);
});

test('analytics-site: admin can create for any business and update settings; bad input is rejected', async () => {
  const { handler } = require(fn('analytics-site.js'));
  const made = await handler(post('tok_admin', { action: 'create', business_id: 'oth' }));
  assert.equal(made.statusCode, 200, 'admin is not blocked by the client’s plan');
  const bad = await handler(post('tok_admin', { action: 'update', business_id: 'oth', allowed_origins: ['not a url'] }));
  assert.equal(bad.statusCode, 422);
  assert.equal((await handler(post('tok_admin', { action: 'update', business_id: 'oth', timezone: 'Mars/Base' }))).statusCode, 422);
  const ok = await handler(post('tok_admin', { action: 'update', business_id: 'oth', allowed_origins: ['https://Other.com/', 'https://shop.other.com'], timezone: 'America/Chicago', service_patterns: ['/services/', 'menu'] }));
  assert.equal(ok.statusCode, 200);
  const s = out(ok).site;
  assert.deepEqual(s.allowed_origins, ['https://other.com', 'https://shop.other.com']);
  assert.equal(s.timezone, 'America/Chicago');
  assert.deepEqual(s.service_patterns, ['/services', '/menu']);
});

/* ---------------- collect ---------------- */
const KEY = 'ss_abcdefghij0123456789';
const beacon = (body, headers = {}) => ({ httpMethod: 'POST', headers: Object.assign({ origin: 'https://owner.com', 'user-agent': 'Mozilla/5.0 (iPhone) Safari', 'x-nf-client-connection-ip': '9.9.9.9' }, headers), body: JSON.stringify(body) });

test('collect: records a page view with no IP, no query string and a hashed visitor id', async () => {
  tables.analytics_sites.push({ id: 'site1', site_key: KEY, allowed_origins: ['https://owner.com'], timezone: 'America/New_York', daily_cap: 100 });
  const { handler } = require(fn('collect.js'));
  const r = await handler(beacon({ k: KEY, t: 'pv', p: '/menu?promo=x', r: 'https://www.google.com/search?q=private', w: 390 }));
  assert.equal(r.statusCode, 204);
  assert.equal(r.headers['Access-Control-Allow-Origin'], 'https://owner.com');
  const ingest = calls.find((c) => c[1] === 'rpc/analytics_ingest')[2];
  assert.deepEqual([ingest.p_site, ingest.p_kind, ingest.p_path, ingest.p_ref, ingest.p_device, ingest.p_vp, ingest.p_cap], ['site1', 'pageview', '/menu', 'google.com', 'mobile', 'xs', 100]);
  assert.match(ingest.p_visitor, /^[0-9a-f]{24}$/);
  assert.ok(!JSON.stringify(ingest).includes('9.9.9.9'), 'the IP is never sent to the database');
});

test('collect: drops bots, Do Not Track and Global Privacy Control; rejects bad origins, keys and payloads', async () => {
  tables.analytics_sites.push({ id: 'site1', site_key: KEY, allowed_origins: ['https://owner.com'], timezone: 'America/New_York', daily_cap: 100 });
  const { handler } = require(fn('collect.js'));
  const pv = { k: KEY, t: 'pv', p: '/' };
  assert.equal((await handler(beacon(pv, { 'user-agent': 'Googlebot/2.1' }))).statusCode, 204);
  assert.equal((await handler(beacon(pv, { dnt: '1' }))).statusCode, 204);
  assert.equal((await handler(beacon(pv, { 'sec-gpc': '1' }))).statusCode, 204);
  assert.ok(!calls.some((c) => c[1] === 'rpc/analytics_ingest'), 'nothing recorded for bots, DNT or GPC');
  assert.equal((await handler(beacon(pv, { origin: 'https://evil.com' }))).statusCode, 403);
  assert.equal((await handler(beacon({ k: 'ss_zzzzzzzzzzzzzzzzzzzz', t: 'pv' }))).statusCode, 404);
  assert.equal((await handler(beacon({ k: KEY, t: 'ev', n: '<b>' }))).statusCode, 400);
  assert.equal((await handler({ httpMethod: 'POST', headers: {}, body: 'not json' })).statusCode, 400);
  assert.equal((await handler({ httpMethod: 'POST', headers: {}, body: 'x'.repeat(3000) })).statusCode, 413);
  assert.equal((await handler({ httpMethod: 'GET', headers: {} })).statusCode, 405);
});

test('collect: rate limit and cap answer 429; a database failure answers 202, never 500', async () => {
  tables.analytics_sites.push({ id: 'site1', site_key: KEY, allowed_origins: ['https://owner.com'], timezone: 'America/New_York', daily_cap: 100 });
  const { handler } = require(fn('collect.js'));
  tables.ingestResult = 'rate_limited';
  assert.equal((await handler(beacon({ k: KEY, t: 'ev', n: 'call', p: '/' }))).statusCode, 429);
  const db = sb.db;
  sb.db = async (m, p) => { if (p === 'rpc/analytics_ingest') throw new Error('db down'); return db(m, p); };
  const r = await handler(beacon({ k: KEY, t: 'pv', p: '/' }));
  assert.equal(r.statusCode, 202);
  assert.equal(out(r).ok, false);
});

/* ---------------- health ---------------- */
test('health-check: reuses a check from the last 5 minutes; strangers are refused', async () => {
  tables.health_checks.push({ business_id: 'own', checked_at: new Date().toISOString(), ok: true });
  const { handler } = require(fn('health-check.js'));
  const r = await handler(post('tok_staff', { business_id: 'own' }));
  assert.equal(r.statusCode, 200);
  assert.equal(out(r).cached, true);
  assert.equal((await handler(post('tok_other', { business_id: 'own' }))).statusCode, 403);
});

test('analytics-rollup and health-check-run never fail the schedule', async () => {
  const roll = require(fn('analytics-rollup.js'));
  assert.deepEqual(out(await roll.handler({})), { ok: true, siteDays: 4 });
  sb.db = async () => { throw new Error('db down'); };
  assert.equal(out(await roll.handler({})).ok, false);
  // The site check runs through the Fleet runner (tests/fleet-pods.test.js covers the runner itself,
  // including a database that is down). Here: whatever the runner does, the schedule gets a 200.
  const fleetPods = require(path.join(__dirname, '..', 'netlify', 'lib', 'fleet-pods.js'));
  const realRun = fleetPods.runScheduled;
  fleetPods.runScheduled = async () => { throw new Error('runner down'); };
  try {
    const run = require(fn('health-check-run.js'));
    const r = await run.handler({});
    assert.equal(r.statusCode, 200);
    assert.equal(out(r).ok, false);
  } finally { fleetPods.runScheduled = realRun; }
});

/* ---------------- activity log on existing functions ---------------- */
test('submit-request and admin-update-request add a timeline entry; submit also says which month the request counts toward', async () => {
  const email = require(path.join(__dirname, '..', 'netlify', 'lib', 'email.js'));
  const realSend = email.sendEmail;
  email.sendEmail = async () => ({});
  try {
    const submit = require(fn('submit-request.js'));
    const r = await submit.handler(post('tok_owner', { type: 'other', details: { description: 'Please add our new hours' } }));
    assert.equal(r.statusCode, 200);
    assert.deepEqual(Object.keys(out(r)).sort(), ['allowance_month', 'counts', 'id', 'queued', 'queued_for', 'status', 'title']);
    assert.equal(out(r).counts, true, '"Something else" is a small update and counts toward the 2 a month');
    assert.equal(out(r).queued, false);
    assert.equal(tables.activity_log[0].kind, 'request_submitted');
    tables.requests[0].status = 'submitted';
    const move = require(fn('admin-update-request.js'));
    const m = await move.handler(post('tok_admin', { id: tables.requests[0].id, status: 'in_progress' }));
    assert.equal(m.statusCode, 200);
    assert.equal(tables.activity_log[1].kind, 'request_status');
    assert.match(tables.activity_log[1].title, /— In progress$/);
  } finally {
    email.sendEmail = realSend;
  }
});
