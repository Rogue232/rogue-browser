// Phase 6 (Dec 14, 2026): Google numbers in the portal and Google tags on the sites.
//   - one GA4 tag per site, never shared; every built page carries its own; the private-link page has none
//   - the daily pull stores what Google says (a zero is a zero), calls nothing without credentials, and
//     when access stops it tells the owner once and the portal says so
//   - the owner's ID form knows a tag ID from a property ID
// No network: Supabase is an in-memory stand-in and Google is a stub. Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeFakeDb } = require('./helpers/fake-db');

const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const fn = (f) => path.join(ROOT, 'netlify', 'functions', f);
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

delete process.env.GOOGLE_OAUTH_CLIENT_ID;
const fake = makeFakeDb({ unique: { risk_flags: [['kind', 'source_id']] } });
const sb = require(lib('supabase.js'));
sb.db = fake.db;
let users = {}, profiles = {};
sb.userFromToken = async (t) => users[t] || null;
sb.getProfile = async (id) => profiles[id] || null;
const email = require(lib('email.js'));
email.sendEmail = async () => ({ id: 're_test' });

const { sites, tagsIn, siteByHost, TAG } = require(lib('client-sites.js'));
const owners = require(lib('form-owners.js'));
const pull = require(lib('stations/product/google-pull.js'));
const portalData = require(fn('portal-data.js')).handler;
const adminClient = require(fn('admin-client.js'));
const consoleLib = require(lib('admin-console.js'));
const P = require(path.join(ROOT, 'portal', 'lib', 'plan-core.js'));

const BIZ = '11111111-1111-4111-8111-111111111111';
const ADM = '22222222-2222-4222-8222-222222222222';
const ENV = { GOOGLE_OAUTH_CLIENT_ID: 'id', GOOGLE_OAUTH_CLIENT_SECRET: 'x', GOOGLE_OAUTH_REFRESH_TOKEN: 'y' };
const NOW = new Date('2026-12-14T15:00:00Z');

beforeEach(() => {
  fake.reset();
  users = { tok_own: { id: BIZ }, tok_adm: { id: ADM } };
  profiles = {
    [BIZ]: { id: BIZ, email: 'owner@example.com', business_name: 'Bayside Barber', plan: 'core', plan_status: 'active', is_admin: false, created_at: '2026-09-01T00:00:00Z' },
    [ADM]: { id: ADM, email: 'admin@example.com', plan: null, plan_status: 'none', is_admin: true },
  };
  fake.tables.profiles = Object.values(profiles);
});

// Google, as a stub: `ga4` is what the Data API answers for a month's active users ({ users } or { status }).
function google(ga4) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push(url);
    const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
    if (url.includes('oauth2.googleapis.com')) return reply(200, { access_token: 'tok' });
    if (url.includes('analyticsdata.googleapis.com')) {
      const body = JSON.parse(init.body);
      const answer = typeof ga4 === 'function' ? ga4(body) : ga4;
      if (answer.status) return reply(answer.status, { error: { message: answer.message || 'User does not have sufficient permissions for this property.' } });
      if (body.dimensions) return reply(200, { rows: [] });
      return reply(200, answer.users == null ? {} : { rows: [{ metricValues: [{ value: String(answer.users) }] }] });
    }
    return reply(404, { error: { message: 'not stubbed' } });
  };
  return { fetchImpl, calls };
}
const get = (token, params) => ({ httpMethod: 'GET', headers: { authorization: `Bearer ${token}` }, queryStringParameters: params });
const post = (token, body) => ({ httpMethod: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const out = (r) => JSON.parse(r.body);
const flags = () => fake.rows('risk_flags').filter((f) => String(f.source_id).startsWith('google:'));

/* ------------------------------------------------------------------ the tags */
test('one Google tag per site, never shared, and each site\'s forms are known to the alert router', () => {
  const tags = Object.values(sites).map((s) => s.ga4);
  for (const t of tags) assert.match(t, TAG);
  assert.equal(new Set(tags).size, tags.length, 'no two sites share a property');
  assert.equal(sites.carone.ga4, 'G-FG87ZVBRTR');
  assert.equal(sites.lincoln.ga4, 'G-F8J51JHYLX');
  for (const [key, s] of Object.entries(sites)) {
    assert.match(s.origin, /^https:\/\/[a-z0-9.-]+$/);
    for (const f of s.forms) {
      assert.ok(owners.forms[f], `${key}: form ${f} has a row in form-owners`);
      assert.equal(owners.forms[f].business, s.business);
    }
    assert.equal(siteByHost(`www.${new URL(s.origin).host}`).key, key);
  }
  assert.equal(siteByHost('example.com'), null);
});

test('the client-site patches write the tag this file names, so the two can\'t drift apart', () => {
  assert.match(read('client-site-kit/carone/patch.py'), new RegExp(`GA_ID = "${sites.carone.ga4}"`));
  assert.match(read('client-site-kit/lincoln/patch.py'), new RegExp(`GA_ID = "${sites.lincoln.ga4}"`));
  assert.match(read('site-src/lib.mjs'), new RegExp(`GA_ID = '${sites.sunstead.ga4}'`));
});

test('every built Sunstead page carries Sunstead\'s tag in its head and no other; the private-link page carries none', () => {
  for (const p of sites.sunstead.pages) {
    const file = p.endsWith('/') ? `${p.slice(1)}index.html` : p.slice(1);
    const html = read(file);
    assert.deepEqual(tagsIn(html), [sites.sunstead.ga4], `${p} names only Sunstead's tag`);
    assert.match(html.split('</head>')[0], /googletagmanager\.com\/gtag\/js\?id=G-FQL6ZLLMZ0/, `${p}: the tag is in the head`);
  }
  for (const p of sites.sunstead.untagged) {
    const html = read(`${p.slice(1)}index.html`);
    assert.deepEqual(tagsIn(html), [], `${p} has no tag`);
    assert.doesNotMatch(html, /googletagmanager|google-analytics/);
  }
  // Every page in the sitemap is on the list, so a new page can't be left unchecked.
  const inMap = [...read('sitemap.xml').matchAll(/<loc>https:\/\/sunsteadstudio\.com([^<]*)<\/loc>/g)].map((m) => m[1]);
  for (const p of inMap) assert.ok(sites.sunstead.pages.includes(p), `${p} is in the sitemap but not in client-sites.js`);
  // A client's tag never appears on Sunstead's own pages or portal.
  for (const f of ['index.html', 'portal/dashboard.html', 'portal/admin.html', 'portal/index.html']) {
    for (const other of [sites.carone.ga4, sites.lincoln.ga4]) assert.ok(!read(f).includes(other), `${f} has no client tag`);
  }
});

/* ------------------------------------------------------------------ the daily pull */
test('no Google credentials: nothing is called, and the log says the pull is gated', async () => {
  fake.tables.google_connections = [{ business_id: BIZ, ga4_property_id: '412345678', ga4_status: 'pending', gbp_status: 'not_connected' }];
  const g = google({ users: 5 });
  const r = await pull.runAll({ env: {}, fetchImpl: g.fetchImpl, now: NOW });
  assert.deepEqual(r, { ran: false, reason: 'not configured' });
  assert.equal(g.calls.length, 0);
  assert.equal(fake.rows('google_metrics').length, 0);
  assert.equal(fake.rows('audit_log').at(-1).outcome, 'gated');
});

test('a pull stores what Google says for this month and last; no visitors is stored as 0, never left out', async () => {
  fake.tables.google_connections = [{ business_id: BIZ, ga4_property_id: '412345678', ga4_status: 'pending', gbp_status: 'not_connected' }];
  // December so far: 37 people. November: Google returns no rows at all, which means none.
  const g = google((body) => (body.dateRanges[0].startDate === '2026-12-01' ? { users: 37 } : { users: null }));
  const r = await pull.runAll({ env: ENV, fetchImpl: g.fetchImpl, now: NOW });
  assert.deepEqual(r, { ran: true, pulled: 1, failed: 0 });
  const by = Object.fromEntries(fake.rows('google_metrics').map((m) => [m.month, m]));
  assert.equal(by['2026-12-01'].visitors, 37);
  assert.equal(by['2026-11-01'].visitors, 0, 'an honest zero');
  assert.equal(by['2026-12-01'].gbp_calls, undefined, 'the Business Profile was never asked, so nothing is written for it');
  const conn = fake.rows('google_connections')[0];
  assert.equal(conn.ga4_status, 'connected'); assert.ok(conn.ga4_connected_at);
  assert.equal(flags().length, 0);
  // The portal: this month 37 next to last month's 0, and the Business Profile says not connected.
  const d = out(await portalData(get('tok_own', { view: 'analytics' })));
  if (d.numbers.month === '2026-12-01') {
    assert.deepEqual(d.numbers.google.visitors, { now: 37, prev: 0 });
  }
  assert.deepEqual(d.numbers.google.connected, { ga4: true, gbp: false });
  assert.deepEqual(d.numbers.google.status, { ga4: 'connected', gbp: 'not_connected' });
  assert.equal(d.numbers.google.gbpCalls.now, null, 'never estimated');
});

test('access stops: the owner gets one flag, the portal says "stopped" with no number; access back closes the flag', async () => {
  fake.tables.google_connections = [{ business_id: BIZ, ga4_property_id: '412345678', ga4_status: 'connected', ga4_connected_at: '2026-11-01T00:00:00Z', gbp_status: 'not_connected' }];
  fake.tables.google_metrics = [{ business_id: BIZ, month: '2026-11-01', visitors: 120 }];
  const denied = google({ status: 403 });
  let r = await pull.runAll({ env: ENV, fetchImpl: denied.fetchImpl, now: NOW });
  assert.deepEqual(r, { ran: true, pulled: 0, failed: 1 });
  assert.equal(fake.rows('google_connections')[0].ga4_status, 'error');
  assert.equal(flags().length, 1);
  const f = flags()[0];
  assert.equal(f.source_id, `google:${BIZ}:ga4`); assert.equal(f.business_id, BIZ); assert.equal(f.resolved_at, null);
  assert.match(f.title, /Google Analytics access stopped working/);
  assert.match(f.detail, /sufficient permissions/);
  // The next day's pull fails again: still one flag, not two.
  await pull.runAll({ env: ENV, fetchImpl: denied.fetchImpl, now: new Date(NOW.getTime() + 86400000) });
  assert.equal(flags().length, 1);
  // The owner's queue shows it once: as the flag, and not also as "not connected".
  const queue = (await consoleLib.overview(NOW)).exceptions.filter((e) => e.businessId === BIZ);
  assert.equal(queue.filter((e) => /stopped working/.test(e.title)).length, 1);
  assert.ok(!queue.some((e) => e.kind === 'google_missing' && /Google Analytics/.test(e.title)), 'not listed a second time as missing');
  // The client: no visitor number, and the reason is "stopped", not "not connected yet".
  const d = out(await portalData(get('tok_own', { view: 'home' })));
  assert.equal(d.numbers.google.connected.ga4, false);
  assert.equal(d.numbers.google.status.ga4, 'error');
  // Access is granted again: connected, and the flag closes by itself.
  const back = google({ users: 12 });
  r = await pull.runAll({ env: ENV, fetchImpl: back.fetchImpl, now: new Date(NOW.getTime() + 2 * 86400000) });
  assert.deepEqual(r, { ran: true, pulled: 1, failed: 0 });
  assert.equal(fake.rows('google_connections')[0].ga4_status, 'connected');
  assert.equal(flags().length, 1); assert.ok(flags()[0].resolved_at); assert.match(flags()[0].resolved_by, /worked again/);
  // And if it ever stops again, the same flag reopens.
  await pull.runAll({ env: ENV, fetchImpl: denied.fetchImpl, now: new Date(NOW.getTime() + 3 * 86400000) });
  assert.equal(flags().length, 1); assert.equal(flags()[0].resolved_at, null);
});

test('a passing error from Google (500) changes nothing the client sees and raises no flag', async () => {
  fake.tables.google_connections = [{ business_id: BIZ, ga4_property_id: '412345678', ga4_status: 'connected', gbp_status: 'not_connected' }];
  const r = await pull.runAll({ env: ENV, fetchImpl: google({ status: 500, message: 'Internal error' }).fetchImpl, now: NOW });
  assert.equal(r.failed, 1);
  const conn = fake.rows('google_connections')[0];
  assert.equal(conn.ga4_status, 'connected'); assert.match(conn.last_error, /Internal error/);
  assert.equal(flags().length, 0);
  assert.equal(fake.rows('google_metrics').length, 0, 'no number is written for a month Google didn\'t answer for');
});

/* ------------------------------------------------------------------ the portal and the owner's form */
test('portal: never connected reads "not connected", every Google number is null, and leads still count from rows', async () => {
  fake.tables.leads = [
    { id: 'l1', business_id: BIZ, received_at: new Date().toISOString(), classification: 'real', contact_name: 'A' },
    { id: 'l2', business_id: BIZ, received_at: new Date().toISOString(), classification: 'spam', contact_name: 'B' },
    { id: 'l3', business_id: BIZ, received_at: new Date().toISOString(), classification: 'test', contact_name: 'C' },
  ];
  const d = out(await portalData(get('tok_own', { view: 'home' })));
  assert.equal(d.numbers.leads.now, 1, 'only the real one');
  assert.deepEqual(d.numbers.leads.excluded, { test: 1, spam: 1, duplicate: 0 });
  assert.equal(d.numbers.leads.prev, 0, 'a month with nothing is 0');
  assert.deepEqual(d.numbers.google.status, { ga4: 'not_connected', gbp: 'not_connected' });
  for (const k of ['visitors', 'gbpCalls', 'directions', 'searches', 'newReviews']) assert.deepEqual(d.numbers.google[k], { now: null, prev: null }, k);
  assert.equal(d.numbers.google.reviewsTotal, null);
});

test('the portal views say which it is: not connected yet, or stopped working', () => {
  for (const f of ['portal/views/home.js', 'portal/views/analytics.js']) {
    const src = read(f);
    assert.match(src, /Google access not connected yet/);
    assert.match(src, /Google access stopped working/);
    assert.match(src, /status\[which\] === 'error'/);
  }
  assert.match(read('portal/dashboard.html'), /Google access stopped working/, 'the built page carries it (npm run build)');
});

test('owner\'s Google form: a tag ID typed as the property ID is named for what it is; nothing is saved', async () => {
  const deps = {};
  for (const tag of ['G-FG87ZVBRTR', 'g-f8j51jhylx']) {
    const r = await adminClient.run(post('tok_adm', { action: 'google', business_id: BIZ, ga4_property_id: tag }), deps);
    assert.equal(r.statusCode, 422);
    assert.match(out(r).error, /tag ID.*starts with G-.*property ID is a number/);
    assert.match(out(r).fields.ga4_property_id, /tag ID/);
  }
  assert.equal(fake.rows('google_connections').length, 0);
  const ok = await adminClient.run(post('tok_adm', { action: 'google', business_id: BIZ, ga4_property_id: '412345678' }), deps);
  assert.equal(ok.statusCode, 200);
  assert.equal(fake.rows('google_connections')[0].ga4_status, 'pending', 'connected only after a pull works');
});

test('plan-core is the same month the tests assume', () => {
  assert.equal(P.monthOf(new Date('2026-12-14T15:00:00Z')), '2026-12-01');
});
