// The Fleet's checks (Phase 10): the runner (schedule, run log, stop switch, alerts, drills), the
// light way a check reads a site, each rule that keeps a finding honest, the vulnerability board,
// Money, the activity river, the second-press confirmations, and the proof script on recorded answers.
// Nothing here asks anything of a real website, database, mail service, Stripe or Google.
// Run with: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const fn = (f) => path.join(ROOT, 'netlify', 'functions', f);
const proof = require(path.join(ROOT, 'scripts', 'fleet-proof.cjs'));
const sb = require(lib('supabase.js'));
const fleet = require(lib('fleet.js'));
const fleetPods = require(lib('fleet-pods.js'));
const podsLib = require(lib('pods.js'));
const util = require(lib('pods/_util.js'));
const health = require(lib('health.js'));
const tiers = require(lib('tiers.js'));
const confirm = require(lib('confirm.js'));
const vulns = require(lib('vulns.js'));
const money = require(lib('fleet-money.js'));
const river = require(lib('fleet-river.js'));
const fleetView = require(lib('fleet-view.js'));
const billing = require(lib('pods/billing-status.js'));
const replies = require(lib('gbp-replies.js'));
const mail = require(lib('email.js'));

const HOUR = 3600000, DAY = 24 * HOUR;
const NOW = new Date('2026-12-14T15:00:00Z');   // a Monday
const quiet = () => { const e = console.error; console.error = () => {}; return () => { console.error = e; }; };

// A fresh stand-in world: an in-memory database behind sb.db, a mail service that keeps what it is
// sent, and recorded answers for the three sites (scripts/fleet-proof.cjs).
function world(now = NOW) {
  const w = proof.setup({ now });
  fleet._reset();
  return w;
}

/* ------------------------------------------------------------------ a check to drive the runner with */
const STUB = 'test.stub';
function stubPod(run, over = {}) {
  const calls = [];
  fleetPods.byKey[STUB] = { key: STUB, name: 'Stub check', schedule: 'Every 6 hours', every: { hours: 6 }, applies: () => null, run: async (c, ctx) => { calls.push(c.key); return run(c, ctx); }, ...over };
  return calls;
}
const ACME = { key: 'acme', business: 'Acme Plumbing', profileId: proof.IDS.carone, forms: [] };
const BOLT = { key: 'bolt', business: 'Bolt Electric', profileId: proof.IDS.lincoln, forms: [] };
const run = (w, opts = {}) => fleetPods.runPod(STUB, { clients: [ACME, BOLT], now: w.now, deps: w.deps(), ...opts });
const flags = (w) => w.fake.rows('risk_flags');
const runRows = (w, scope) => w.fake.rows('pod_runs').filter((r) => r.pod === STUB && (!scope || r.scope === scope));

/* ------------------------------------------------------------------ schedule */
test('schedule: a check is due when its last run is older than its schedule allows', () => {
  const six = { every: { hours: 6 } }, daily = { every: { days: 1, hourUtc: 13 } }, weekly = { every: { weekly: { dow: 1, hourUtc: 8 } } };
  const at = (s) => new Date(s);
  assert.equal(fleetPods.isDue(six, null, NOW), true, 'never ran');
  assert.equal(fleetPods.isDue(six, '2026-12-14T10:00:00Z', NOW), false, '5 hours ago');
  assert.equal(fleetPods.isDue(six, '2026-12-14T09:00:00Z', NOW), true, '6 hours ago');
  assert.equal(fleetPods.isDue(six, '2026-12-14T09:03:00Z', NOW), true, 'an hourly tick that started a few minutes late still counts');
  assert.equal(fleetPods.isDue(daily, '2026-12-13T13:07:00Z', at('2026-12-14T12:59:00Z')), false);
  assert.equal(fleetPods.isDue(daily, '2026-12-13T13:07:00Z', at('2026-12-14T13:00:00Z')), true);
  assert.equal(fleetPods.isDue(daily, '2026-12-14T13:07:00Z', at('2026-12-14T23:00:00Z')), false);
  assert.equal(fleetPods.isDue(weekly, '2026-12-07T08:07:00Z', at('2026-12-13T23:00:00Z')), false, 'Sunday: last Monday\'s run still stands');
  assert.equal(fleetPods.isDue(weekly, '2026-12-07T08:07:00Z', at('2026-12-14T08:07:00Z')), true, 'Monday 08:07');
  assert.equal(fleetPods.isDue(weekly, '2026-12-14T08:07:00Z', at('2026-12-18T08:07:00Z')), false, 'Friday');
  assert.equal(fleetPods.nextRun(six, null, NOW), null, 'due now');
  assert.equal(fleetPods.nextRun(six, '2026-12-14T12:00:00Z', NOW), '2026-12-14T18:00:00.000Z');
  assert.equal(fleetPods.nextRun(daily, '2026-12-14T13:07:00Z', NOW), '2026-12-15T13:00:00.000Z');
  assert.equal(fleetPods.nextRun(weekly, '2026-12-14T08:07:00Z', NOW), '2026-12-21T08:00:00.000Z');
});

test('schedule: the words on screen say what the clock does, for all nine checks', () => {
  assert.equal(fleetPods.PODS.length, 9);
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const hh = (h) => `${String(h).padStart(2, '0')}:00 UTC`;
  for (const p of fleetPods.PODS) {
    assert.ok(p.key && p.name && p.does && p.watching && typeof p.applies === 'function' && typeof p.run === 'function', p.key);
    if (p.every.hours) assert.match(p.schedule, new RegExp(`^Every ${p.every.hours} hours`), p.key);
    else if (p.every.days) { assert.match(p.schedule, /daily/i, p.key); assert.ok(p.schedule.includes(hh(p.every.hourUtc)), p.key); }
    else assert.ok(p.schedule.startsWith(`${DAYS[p.every.weekly.dow]}s at ${hh(p.every.weekly.hourUtc)}`), p.key);
  }
});

test('schedule: on hourly ticks for a week, each check runs as often as it says and no more', () => {
  const start = Date.UTC(2026, 11, 14, 0, 7);   // Monday 00:07 UTC
  const last = {}, counts = {};
  for (let h = 0; h < 24 * 7; h++) {
    const now = new Date(start + h * HOUR);
    for (const p of fleetPods.PODS) if (fleetPods.isDue(p, last[p.key], now)) { last[p.key] = now.toISOString(); counts[p.key] = (counts[p.key] || 0) + 1; }
  }
  for (const p of fleetPods.PODS) {
    const want = p.every.hours ? (24 * 7) / p.every.hours : p.every.days ? 7 : 1;
    // The very first tick runs everything once (nothing has ever run), so one extra at most.
    assert.ok(counts[p.key] === want || counts[p.key] === want + 1, `${p.key} ran ${counts[p.key]} times, wanted ${want}`);
  }
  assert.equal(counts['site.health'], 28);
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  assert.match(toml, /\[functions\."fleet-pods-run"\]\s*\n\s*schedule = "7 \* \* \* \*"/, 'the runner ticks once an hour');
});

/* ------------------------------------------------------------------ the runner */
test('runner: a pass writes the run log and nothing else', async () => {
  const w = world();
  const calls = stubPod(() => ({ outcome: 'ok', summary: 'Fine.' }));
  const r = await run(w);
  assert.deepEqual(calls.sort(), ['acme', 'bolt']);
  assert.equal(r.outcome, 'ok'); assert.equal(r.logged, true);
  assert.equal(runRows(w, 'acme').length, 1); assert.equal(runRows(w, 'bolt').length, 1); assert.equal(runRows(w, 'all').length, 1);
  assert.equal(runRows(w, 'acme')[0].outcome, 'ok');
  assert.equal(flags(w).length, 0); assert.equal(w.state.mail.length, 0);
});

test('runner: a problem opens one queue item; "now" is emailed to the studio once; the next pass closes it', async () => {
  const w = world();
  let answer = { outcome: 'problem', tier: 'today', title: 'Acme Plumbing: something is off', summary: 'It is off.' };
  stubPod((c) => (c.key === 'acme' ? answer : { outcome: 'ok', summary: 'Fine.' }));
  await run(w);
  assert.equal(flags(w).length, 1);
  assert.equal(flags(w)[0].source_id, 'pod:test.stub:acme'); assert.equal(flags(w)[0].tier, 'today'); assert.equal(flags(w)[0].business_id, ACME.profileId);
  assert.equal(w.state.mail.length, 0, 'a "today" item waits for the digest');
  await run(w);
  assert.equal(flags(w).length, 1, 'still one item while it stays open');

  answer = { ...answer, tier: 'now' };
  await run(w);
  assert.equal(flags(w)[0].tier, 'now');
  assert.equal(w.state.mail.length, 1, 'it got worse: emailed at once');
  const m = w.state.mail[0];
  assert.deepEqual([].concat(m.to), [mail.OWNER], 'to the studio inbox only');
  assert.equal(m.subject, 'Acme Plumbing: something is off');
  assert.match(m.text, /It is off\./); assert.match(m.text, /exception queue/);
  await run(w);
  assert.equal(w.state.mail.length, 1, 'not emailed again while it stays open');

  answer = { outcome: 'ok', summary: 'Fine now.' };
  await run(w);
  assert.ok(flags(w)[0].resolved_at, 'the item closed itself');
  assert.match(flags(w)[0].resolved_by, /the next check passed/);
  const kinds = w.fake.rows('audit_log').map((a) => a.kind);
  assert.ok(kinds.includes('pod.problem')); assert.ok(kinds.includes('pod.recovered'));
  assert.equal(runRows(w, 'all').length, 5); assert.equal(runRows(w, 'acme').length, 5);
});

test('runner: a check that breaks is a logged outcome, and two in a row put it in the queue', async () => {
  const w = world();
  const hush = quiet();
  stubPod(() => { throw new Error('boom'); });
  const r1 = await run(w, { clients: [ACME] });
  assert.equal(r1.results[0].outcome, 'failed'); assert.match(r1.results[0].summary, /boom/);
  assert.equal(flags(w).length, 0, 'one crash can be a blip');
  await run(w, { clients: [ACME] });
  hush();
  assert.equal(flags(w).length, 1);
  assert.match(flags(w)[0].title, /keeps breaking/);
  stubPod(() => 'nonsense');
  const r3 = await run(w, { clients: [BOLT] });
  assert.equal(r3.results[0].outcome, 'failed', 'an answer that isn\'t an outcome is a failure, not a pass');
});

test('runner: the stop switch is read before every run, for one client or for everyone', async () => {
  const w = world();
  const calls = stubPod(() => ({ outcome: 'ok', summary: 'Fine.' }));
  await podsLib.setSwitch(STUB, 'acme', true, { by: 'partner@example.test', reason: 'while the site moves' });
  const r = await run(w);
  assert.deepEqual(calls, ['bolt']);
  const acme = r.results.find((x) => x.client === 'acme');
  assert.equal(acme.outcome, 'stopped'); assert.match(acme.summary, /stopped for this client/);
  assert.equal(runRows(w, 'acme')[0].outcome, 'stopped', 'a stopped run is in the log too');
  await podsLib.setSwitch(STUB, 'all', true, { by: 'partner@example.test' });
  calls.length = 0;
  const all = await run(w);
  assert.deepEqual(calls, []); assert.equal(all.outcome, 'stopped');
});

test('runner: no switch table means nobody pressed Stop; an unreadable switch holds only a check that sends email', async () => {
  const w = world();
  const real = sb.db;
  const breakSwitch = (status) => { sb.db = async (method, p, opts) => { if (p.startsWith('pod_switches')) throw Object.assign(new Error('pod_switches: not available'), { status }); return real(method, p, opts); }; };
  const calls = stubPod(() => ({ outcome: 'ok', summary: 'Fine.' }));
  breakSwitch(404);
  await run(w);
  assert.equal(calls.length, 2, 'before the migration the checks still run');
  breakSwitch(500); calls.length = 0;
  await run(w);
  assert.equal(calls.length, 2, 'a read-only check carries on');
  fleetPods.OUTWARD.add(STUB); calls.length = 0;
  try {
    const r = await run(w);
    assert.equal(calls.length, 0, 'a check that sends something outward waits');
    assert.equal(r.outcome, 'stopped'); assert.match(r.results[0].summary, /could not be read/);
  } finally { fleetPods.OUTWARD.delete(STUB); }
});

test('runner: a drill runs the alert path for real and touches nothing else', async () => {
  const w = world();
  const calls = stubPod(() => ({ outcome: 'ok', summary: 'Fine.' }));
  const r = await run(w, { simulate: 'acme', actor: 'partner@example.test' });
  assert.deepEqual(calls, [], 'the check itself is not run');
  assert.equal(r.drill, true);
  assert.equal(flags(w).length, 1);
  assert.equal(flags(w)[0].source_id, 'pod:test.stub:acme:drill'); assert.equal(flags(w)[0].tier, 'now'); assert.match(flags(w)[0].title, /^\[Drill\] /);
  assert.equal(w.state.mail.length, 1);
  assert.match(w.state.mail[0].subject, /^\[Drill\] /); assert.match(w.state.mail[0].text, /This is a drill/);
  assert.equal(runRows(w, 'all').length, 0, 'a drill doesn\'t move the check\'s clock');
  assert.match(runRows(w, 'acme')[0].summary, /^\[Drill\] /);
  assert.equal((await fleetPods.lastRuns(sb.db, STUB)).acme, undefined, 'and never counts toward its health');
  assert.ok(w.fake.rows('audit_log').some((a) => a.kind === 'pod.drill'));
  await run(w);
  assert.equal(flags(w)[0].resolved_at, null, 'a real pass doesn\'t tick the drill off: the owner closes it');
});

test('runner: with the database down a check still answers, and the scheduler runs nothing blind', async () => {
  const w = world();
  stubPod(() => ({ outcome: 'ok', summary: 'Fine.' }));
  const hush = quiet();
  sb.db = async () => { throw Object.assign(new Error('fetch failed'), { status: 503 }); };
  const r = await run(w, { clients: [ACME] });
  const due = await fleetPods.runDue({ now: w.now, deps: w.deps() });
  hush();
  assert.equal(r.results[0].outcome, 'ok'); assert.equal(r.logged, false, 'and it says the log was not written');
  assert.deepEqual(due.ran, []); assert.match(due.reason, /run log/);
});

test('queue: a long title is cut at a word and says so; before the tier column exists the item still goes in', async () => {
  const w = world();
  const long = `Acme Plumbing: ${'pages that did not answer '.repeat(20)}`;
  await fleetPods.raiseFlag(sb.db, { sourceId: 'pod:x:long', title: long, detail: 'd', tier: 'today' });
  const t = flags(w)[0].title;
  assert.ok(t.length <= 200); assert.ok(t.endsWith('…'));
  assert.equal(long[t.length - 1], ' ', 'cut between two words, not inside one');
  const real = sb.db;
  const db = async (method, p, opts = {}) => { if (method === 'POST' && opts.body && 'tier' in opts.body) throw new Error('Could not find the \'tier\' column of \'risk_flags\''); return real(method, p, opts); };
  const res = await fleetPods.raiseFlag(db, { sourceId: 'pod:x:early', title: 'Early item', detail: 'd', tier: 'now' });
  assert.equal(res.queued, true); assert.equal(res.created, true);
  assert.ok(flags(w).some((f) => f.source_id === 'pod:x:early'));
});

/* ------------------------------------------------------------------ how a check reads a site */
test('light read: a page is asked for in part, the answer says how big the whole is, and reading stops at the cap', async () => {
  let init0;
  const part = await util.get(async (u, init) => { init0 = init; return new Response('x'.repeat(10), { status: 206, headers: { 'Content-Range': 'bytes 0-9/5000', 'X-Frame-Options': 'DENY' } }); }, 'https://site.example/');
  assert.equal(init0.method, 'GET');
  assert.equal(init0.headers.Range, `bytes=0-${util.PAGE_CAP - 1}`); assert.equal(init0.headers['Accept-Encoding'], 'identity');
  assert.equal(util.PAGE_CAP, 262144);
  assert.equal(part.status, 200, 'a partial answer is still "the page answered"');
  assert.equal(part.total, 5000); assert.equal(part.cut, true); assert.equal(part.bytes, 10);
  assert.equal(part.headers['x-frame-options'], 'DENY');

  await util.get(async (u, init) => { init0 = init; return new Response('ok'); }, 'https://site.example/', { max: 2000 });
  assert.equal(init0.headers.Range, 'bytes=0-1999');
  const whole = await util.get(async (u, init) => { init0 = init; return new Response('<html>all of it</html>'); }, 'https://site.example/', { whole: true });
  assert.equal(init0.headers.Range, undefined, 'a whole-page read asks for the whole page');
  assert.equal(whole.cut, false); assert.equal(whole.total, 22);

  // A server that ignores the range and sends everything: the read stops at the cap anyway.
  let pulled = 0, cancelled = false;
  const stream = new ReadableStream({ pull(c) { pulled += 1; c.enqueue(new Uint8Array(65536).fill(97)); if (pulled >= 160) c.close(); }, cancel() { cancelled = true; } });
  const big = await util.get(async () => new Response(stream, { status: 200, headers: { 'content-length': String(160 * 65536) } }), 'https://site.example/', { max: 100000 });
  assert.equal(big.bytes, 100000); assert.equal(big.text.length, 100000);
  assert.equal(cancelled, true, 'the rest of the download is dropped');
  assert.ok(pulled < 10, `only the start was pulled (${pulled} chunks of 160)`);
  assert.equal(big.total, 160 * 65536); assert.equal(big.cut, true);

  const dead = await util.get(async () => { throw new Error('ECONNREFUSED'); }, 'https://site.example/');
  assert.equal(dead.error, 'Could not connect');
});

test('light read: "does it answer" is a HEAD, with a 1 KB read only where HEAD isn\'t allowed', async () => {
  const seen = [];
  const ok = await util.answers(async (u, init) => { seen.push([init.method, init.headers.Range || null]); return new Response(null, { status: 200 }); }, 'https://site.example/about/');
  assert.deepEqual(seen, [['HEAD', null]]); assert.equal(ok.status, 200);
  seen.length = 0;
  const fallback = await util.answers(async (u, init) => { seen.push([init.method, init.headers.Range || null]); return init.method === 'HEAD' ? new Response(null, { status: 405 }) : new Response('x'.repeat(10), { status: 206, headers: { 'content-range': 'bytes 0-9/10' } }); }, 'https://site.example/fn');
  assert.deepEqual(seen, [['HEAD', null], ['GET', 'bytes=0-1023']]); assert.equal(fallback.status, 200);
  assert.equal((await util.answers(async () => new Response(null, { status: 404 }), 'https://site.example/gone/')).status, 404);
});

test('light read: the uptime check asks for 16 KB and drops the rest', async () => {
  let init0, cancelled = false;
  const body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(10)); }, cancel() { cancelled = true; } });
  const r = await health.checkHttp('https://site.example', async (u, init) => { init0 = init; return new Response(body, { status: 206 }); });
  assert.equal(init0.headers.Range, 'bytes=0-16383'); assert.equal(init0.headers['Accept-Encoding'], 'identity');
  assert.equal(r.ok, true); assert.equal(r.status, 200);
  assert.equal(cancelled, true);
  const down = await health.checkHttp('https://site.example', async () => new Response('no', { status: 503 }));
  assert.equal(down.ok, false); assert.equal(down.status, 503);
});

/* ------------------------------------------------------------------ a stand-in website */
const SAFE = { 'strict-transport-security': 'max-age=31536000', 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN', 'referrer-policy': 'strict-origin-when-cross-origin', 'content-security-policy': "default-src 'self'" };
const TAG = 'G-TESTTAG123';
const PAGE = `<!doctype html><html><head><script async src="https://www.googletagmanager.com/gtag/js?id=${TAG}"></script></head><body><form name="acme-quote" method="POST"><input name="bot-field"><input name="name"></form></body></html>`;
function siteStub({ down = false, missing = [], headers = SAFE, html = PAGE, homeTotal = null } = {}) {
  const seen = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.host === 'rdap.org') return new Response('{}', { status: 404 });
    const method = String(init.method || 'GET').toUpperCase();
    const range = new Headers(init.headers || {}).get('range');
    seen.push(`${method} ${u.protocol === 'http:' ? 'http:' : ''}${u.pathname}${method === 'GET' ? (range ? ` [${range}]` : ' [whole]') : ''}`);
    const body = (text) => (method === 'HEAD' ? null : text);
    if (down) return new Response(body('Service Unavailable'), { status: 503 });
    if (u.protocol === 'http:') return new Response(null, { status: 301, headers: { location: `https://${u.host}${u.pathname}` } });
    if (missing.includes(u.pathname)) return new Response(body('Not found'), { status: 404, headers });
    if (u.pathname === '/' && homeTotal && range) return new Response(body(html), { status: 206, headers: { ...headers, 'content-range': `bytes 0-${Buffer.byteLength(html) - 1}/${homeTotal}` } });
    return new Response(body(html), { status: 200, headers });
  };
  return { fetch, seen };
}
const SITE = {
  key: 'acme', kind: 'site', house: false, business: 'Acme Plumbing', profileId: null, domain: 'acme-plumbing.com', origin: 'https://acme-plumbing.com',
  site: { key: 'acme', origin: 'https://acme-plumbing.com', ga4: TAG, pages: ['/', '/services/', '/contact/', '/privacy/'], forms: ['acme-quote'] },
  forms: [{ name: 'acme-quote', lead: true, house: false, test: false, alertOnFile: true }],
};
const ctxFor = (stub, over = {}) => ({
  now: NOW, env: {}, db: async () => [], fetch: stub.fetch, sslExpiry: async () => new Date(NOW.getTime() + 90 * DAY).toISOString(), retryMs: 0, traceWaitMs: 0,
  last: null, once: (k, f) => f(), full: false, actor: 'schedule', raise: async () => ({}), settle: async () => true, ...over,
});
const HOME = 'GET / [bytes=0-16383]';

/* ------------------------------------------------------------------ site health */
test('site health: the home page every run, every page once a day, and only a broken page in between', async () => {
  const pod = fleetPods.byKey['site.health'];
  const s = siteStub();
  const r1 = await pod.run(SITE, ctxFor(s));
  assert.equal(r1.outcome, 'ok'); assert.equal(r1.detail.swept, true);
  assert.deepEqual(s.seen.slice().sort(), [HOME, 'HEAD /contact/', 'HEAD /privacy/', 'HEAD /services/'], 'the first run: the start of the home page, and headers only for the rest');
  assert.match(r1.summary, /4 pages answer/);

  s.seen.length = 0;
  const r2 = await pod.run(SITE, ctxFor(s, { now: new Date(NOW.getTime() + 6 * HOUR), last: { outcome: 'ok', detail: r1.detail } }));
  assert.deepEqual(s.seen, [HOME], 'six hours later: the home page only');
  assert.match(r2.summary, /all 4 pages answered at the daily sweep/);
  assert.equal(r2.detail.pagesAt, r1.detail.pagesAt); assert.equal(r2.detail.swept, false);

  s.seen.length = 0;
  await pod.run(SITE, ctxFor(s, { now: new Date(NOW.getTime() + 24 * HOUR), last: { outcome: 'ok', detail: r2.detail } }));
  assert.equal(s.seen.length, 4, 'a day later: every page again');
  s.seen.length = 0;
  await pod.run(SITE, ctxFor(s, { now: new Date(NOW.getTime() + 1 * HOUR), last: { outcome: 'ok', detail: r1.detail }, actor: 'partner@example.test' }));
  assert.equal(s.seen.length, 4, '"Run now" always looks at every page');
});

test('site health: a page that stops answering is named, re-asked each run, and clears when it is back', async () => {
  const pod = fleetPods.byKey['site.health'];
  const s = siteStub({ missing: ['/privacy/'] });
  const r1 = await pod.run(SITE, ctxFor(s));
  assert.equal(r1.outcome, 'problem'); assert.equal(r1.tier, 'today');
  assert.equal(r1.title, 'Acme Plumbing: the page /privacy/ did not answer (HTTP 404)');
  assert.deepEqual(r1.detail.brokenPaths, ['/privacy/']);
  s.seen.length = 0;
  const r2 = await pod.run(SITE, ctxFor(s, { now: new Date(NOW.getTime() + 6 * HOUR), last: { outcome: 'problem', detail: r1.detail } }));
  assert.deepEqual(s.seen.slice().sort(), [HOME, 'HEAD /privacy/'], 'between sweeps only the broken page is asked again');
  assert.equal(r2.outcome, 'problem');
  const fixed = siteStub();
  const r3 = await pod.run(SITE, ctxFor(fixed, { now: new Date(NOW.getTime() + 12 * HOUR), last: { outcome: 'problem', detail: r2.detail } }));
  assert.equal(r3.outcome, 'ok'); assert.deepEqual(r3.detail.brokenPaths, []);

  const many = siteStub({ missing: ['/services/', '/contact/', '/privacy/'] });
  const r4 = await pod.run(SITE, ctxFor(many));
  assert.equal(r4.title, 'Acme Plumbing: 3 pages did not answer');
});

test('site health: a site that doesn\'t answer is tried twice, is a "now" problem, and no page is asked after it', async () => {
  const pod = fleetPods.byKey['site.health'];
  const s = siteStub({ down: true });
  const r = await pod.run(SITE, ctxFor(s));
  assert.equal(r.outcome, 'problem'); assert.equal(r.tier, 'now');
  assert.equal(r.title, 'Acme Plumbing: the website is down');
  assert.match(r.summary, /Returned HTTP 503/); assert.match(r.summary, /tried twice/);
  assert.deepEqual(s.seen, [HOME, HOME]);
  assert.equal(r.detail.downStreak, 1);
});

/* ------------------------------------------------------------------ security scan */
test('security scan: a site that answers 503 is "could not be checked", never a finding', async () => {
  const scan = fleetPods.byKey['security.scan'];
  const s = siteStub({ down: true });
  const { findings, up, status } = await scan.siteFindings(SITE, ctxFor(s));
  assert.equal(up, false); assert.equal(status, 503);
  assert.deepEqual(findings.filter((f) => f.pass === false).map((f) => f.key), [], 'nothing is filed against a site that is down');
  assert.ok(findings.length >= 8 && findings.every((f) => f.pass === null));

  const w = world();
  const r = await scan.run(SITE, ctxFor(s, { db: sb.db }));
  assert.equal(r.outcome, 'ok');
  assert.match(r.summary, /could not be checked \(the site answered HTTP 503\)/);
  assert.equal(w.fake.rows('vulnerabilities').length, 0, 'and nothing went on the board');
});

test('security scan: reads the start of the home page and two headers, and files what is really missing', async () => {
  const scan = fleetPods.byKey['security.scan'];
  const good = siteStub();
  const a = await scan.siteFindings(SITE, ctxFor(good));
  assert.deepEqual(a.findings.filter((f) => f.pass !== true).map((f) => f.key), [], 'a well set-up site has nothing on the board');
  assert.deepEqual(good.seen.slice().sort(), [`GET / [bytes=0-${util.PAGE_CAP - 1}]`, 'HEAD /privacy/', 'HEAD http:/'], 'one partial read and two HEADs');

  const bare = siteStub({ headers: {}, html: '<html><body>No tag here</body></html>', missing: ['/privacy/'] });
  const b = await scan.siteFindings(SITE, ctxFor(bare));
  const failing = b.findings.filter((f) => f.pass === false).map((f) => f.key).sort();
  assert.deepEqual(failing, ['csp', 'frame', 'ga4-own', 'hsts', 'nosniff', 'privacy', 'referrer']);
  assert.equal(b.findings.find((f) => f.key === 'https-redirect').pass, true);

  // A heavy page: only its start was read, so "the tag is missing" can't be said; its weight can.
  const heavy = siteStub({ html: '<html><body>photos…</body></html>', homeTotal: 6920000 });
  const c = await scan.siteFindings(SITE, ctxFor(heavy));
  const by = Object.fromEntries(c.findings.map((f) => [f.key, f]));
  assert.equal(by['heavy-home'].pass, false); assert.equal(by['heavy-home'].severity, 'soon'); assert.match(by['heavy-home'].title, /6\.6 MB/);
  assert.equal(by['ga4-own'].pass, null, 'not found in the part that was read is not "missing"');
  assert.equal(by.mixed.pass, null);
  assert.equal(c.bytes, 6920000);
});

/* ------------------------------------------------------------------ form test */
test('form test: the page is read whole once a week, carried forward on other days, and a page that can\'t be read is a note', async () => {
  const pod = fleetPods.byKey['form.test'];
  const recent = { at: new Date(NOW.getTime() - DAY).toISOString(), form: 'acme-quote', mailId: null, trace: 'unreadable', failed: false };
  const s = siteStub();
  const r1 = await pod.run(SITE, ctxFor(s, { last: { detail: { full: recent } } }));
  assert.equal(r1.outcome, 'ok');
  assert.deepEqual(s.seen, ['GET /contact/ [whole]'], 'the contact page, read whole, once');
  assert.deepEqual(r1.detail.foundOn, { 'acme-quote': '/contact/' });
  assert.match(r1.summary, /1 form found on the site/);

  s.seen.length = 0;
  const r2 = await pod.run(SITE, ctxFor(s, { now: new Date(NOW.getTime() + DAY), last: { detail: r1.detail } }));
  assert.deepEqual(s.seen, [], 'the next day nothing is asked of the site');
  assert.equal(r2.outcome, 'ok'); assert.match(r2.summary, /1 form on the site at the weekly look \(2026-12-14\)/);
  assert.deepEqual(r2.detail.foundOn, r1.detail.foundOn); assert.equal(r2.detail.pagesAt, r1.detail.pagesAt);

  const down = siteStub({ down: true });
  const r3 = await pod.run(SITE, ctxFor(down, { last: { detail: { full: recent } } }));
  assert.notEqual(r3.outcome, 'problem', 'a site that is down is site health\'s to report, not a missing form');
  assert.ok(r3.detail.notes.some((n) => /could not be read this time/.test(n)));

  const gone = siteStub({ html: '<html><body>No form here</body></html>' });
  const r4 = await pod.run(SITE, ctxFor(gone, { last: { detail: { full: recent } } }));
  assert.equal(r4.outcome, 'problem'); assert.equal(r4.tier, 'today');
  assert.match(r4.summary, /The form "acme-quote" was not found on the website/);
});

/* ------------------------------------------------------------------ tiers and confirmations */
test('tiers: every queue item is Now, Today or Digest, and money items need the second press', () => {
  assert.deepEqual(tiers.TIERS, ['now', 'today', 'digest']);
  assert.equal(tiers.tierOf({ tier: 'digest', kind: 'payment_failed' }), 'digest', 'a tier written on the item wins');
  assert.equal(tiers.tierOf({ kind: 'payment_failed' }), 'now');
  assert.equal(tiers.tierOf({ kind: 'dispute' }), 'now');
  assert.equal(tiers.tierOf({ kind: 'report_needs_note' }), 'today');
  assert.equal(tiers.tierOf({ kind: 'google_missing' }), 'digest');
  assert.equal(tiers.tierOf({ kind: 'other', source_id: 'autopilot:send:1' }), 'now');
  assert.equal(tiers.tierOf({ kind: 'other', source_id: 'pod:site.health:acme' }), 'today');
  assert.equal(tiers.tierOf({ kind: 'other' }), 'today');
  assert.equal(tiers.severityTier('urgent'), 'now'); assert.equal(tiers.severityTier('minor'), 'digest');
  for (const kind of ['payment_failed', 'refund', 'dispute', 'unmatched_payment', 'teardown_failed', 'review_reply', 'spam_review']) assert.equal(tiers.careful({ kind }), true, kind);
  assert.equal(tiers.careful({ kind: 'other', source_id: 'hold:sub_1' }), true, 'a held first charge');
  assert.equal(tiers.careful({ kind: 'other', source_id: 'pod:site.health:acme' }), false);
  assert.equal(tiers.careful({ kind: 'google_missing' }), false);
  const pay = tiers.restateResolve({ kind: 'payment_failed', title: 'Acme Plumbing: payment of $150 failed' });
  assert.match(pay, /"Acme Plumbing: payment of \$150 failed"/); assert.match(pay, /does not retry the charge, refund anything or change their plan/);
  assert.match(tiers.restateResolve({ kind: 'refund', title: 'x' }), /The refund itself was made in Stripe/);
  assert.match(tiers.restateResolve({ kind: 'dispute', title: 'x' }), /does not answer the dispute/);
  assert.match(tiers.restateResolve({ kind: 'other', source_id: 'hold:sub_1', title: 'x' }), /only ever set by Mark live/);
});

test('second press: the answer is the exact sentence and a token that fits only that sentence and that item', () => {
  const sentence = 'This closes the failed-payment item "A".';
  const ask = confirm.need({}, sentence, ['flag_resolve', 7]);
  assert.equal(ask.needs_confirm, true); assert.equal(ask.restate, sentence); assert.match(ask.token, /^[0-9a-f]{24}$/);
  assert.equal(confirm.need({ confirm: ask.token }, sentence, ['flag_resolve', 7]), null, 'the second press goes through');
  assert.ok(confirm.need({ confirm: ask.token }, sentence, ['flag_resolve', 8]), 'the token of one item doesn\'t confirm another');
  assert.ok(confirm.need({ confirm: ask.token }, `${sentence} And more.`, ['flag_resolve', 7]), 'nor a sentence that changed in between');
  assert.ok(confirm.need({ confirm: true }, sentence, ['flag_resolve', 7]), '"yes" is not a token');
});

/* ------------------------------------------------------------------ the vulnerability board */
test('board: a scan finding closes only when a later scan no longer finds it', async () => {
  const w = world();
  const row = () => w.fake.rows('vulnerabilities')[0];
  const F = (pass, over = {}) => ({ key: 'nosniff', pass, severity: 'small', title: 'Acme Plumbing: the "nosniff" header is missing', exposed: 'x', fix: 'y', result: pass ? 'header present' : 'header missing', ...over });
  let r = await vulns.sync('site:acme', [F(false)]);
  assert.equal(r.opened.length, 1); assert.equal(row().status, 'open'); assert.equal(row().source, 'scan');
  const id = row().id;

  await vulns.sync('site:acme', [F(null)]);
  assert.equal(row().status, 'open', 'a scan that couldn\'t check changes nothing');

  await vulns.claimFix(id, 'partner@example.test');
  assert.equal(row().status, 'fix_claimed');
  assert.equal((await vulns.counts()).open, 1, '"fix applied" is still open');
  assert.equal((await vulns.counts()).small, 1);
  const hand = await vulns.verifyByHand(id, 'I looked at the headers in the browser and it is there now.', 'partner@example.test');
  assert.equal(hand.needsScan, true); assert.equal(hand.status, 409);
  assert.equal(row().status, 'fix_claimed', 'a scan finding can\'t be closed by hand');

  await vulns.sync('site:acme', [F(false)]);
  assert.equal(row().status, 'open', 'the next scan still finds it: the claim is dropped');
  assert.ok(row().history.some((h) => h.event === 're-scan still finds it'));

  r = await vulns.sync('site:acme', [F(true)]);
  assert.equal(r.verified.length, 1);
  assert.equal(row().status, 'verified'); assert.equal(row().verified_by, 'scan'); assert.match(row().verified_how, /no longer finds it/);
  assert.equal((await vulns.counts()).open, 0);

  r = await vulns.sync('site:acme', [F(false)]);
  assert.equal(r.reopened.length, 1); assert.equal(row().status, 'open', 'found again: it opens again');
});

test('board: an item filed by hand closes only with what was checked written down; there is no plain "done"', async () => {
  const w = world();
  assert.match((await vulns.file({ title: 'x', severity: 'soon' }, 'partner@example.test')).error, /few words/);
  assert.match((await vulns.file({ title: 'Shared registrar password', severity: 'huge' }, 'partner@example.test')).error, /how serious/);
  const filed = await vulns.file({ title: 'Shared registrar password', severity: 'soon', exposed: 'Two people know it.', fix: 'Change it.' }, 'partner@example.test');
  const id = filed.row.id;
  assert.equal(filed.row.source, 'manual'); assert.equal(filed.row.status, 'open');
  const short = await vulns.verifyByHand(id, 'done', 'partner@example.test');
  assert.equal(short.status, 422); assert.match(short.error, /what you checked and what you saw/);
  assert.equal(w.fake.rows('vulnerabilities')[0].status, 'open');
  const ok = await vulns.verifyByHand(id, 'Changed the password and signed in with the new one.', 'partner@example.test');
  assert.equal(ok.row.status, 'verified'); assert.equal(ok.row.verified_how, 'Changed the password and signed in with the new one.');
  assert.equal((await vulns.verifyByHand(id, 'Changed the password and signed in again.', 'partner@example.test')).status, 409);
  assert.deepEqual(Object.keys(vulns).filter((k) => /close|done|delete|remove|resolve/i.test(k)), [], 'no way to close one without verifying it');
});

/* ------------------------------------------------------------------ money */
test('money: no key says "not connected"; a real zero is $0; totals come from what Stripe returned', async () => {
  assert.deepEqual(await money.summary({ env: {}, now: NOW }), { connected: false, reason: 'no_key' });

  const calls = [];
  const empty = await money.summary({ env: {}, now: NOW, stripe: async (method, p) => { calls.push(method); return { data: [], has_more: false }; } });
  assert.equal(empty.connected, true); assert.equal(empty.source, 'Stripe');
  assert.equal(empty.mrrCents, 0); assert.equal(empty.collected30Cents, 0); assert.equal(empty.payingCount, 0);
  assert.deepEqual(empty.failed, []); assert.deepEqual(empty.planMix, []);
  assert.deepEqual(calls, ['GET', 'GET', 'GET'], 'Money only ever reads');

  const t = Math.floor(NOW.getTime() / 1000);
  const month = { unit_amount: 15000, recurring: { interval: 'month', interval_count: 1 } }, year = { unit_amount: 150000, recurring: { interval: 'year', interval_count: 1 } };
  const stripe = async (method, p) => {
    if (p === 'subscriptions') return { data: [
      { id: 's1', status: 'active', customer: 'cus_a', current_period_end: t + 10 * 86400, items: { data: [{ price: month }] } },
      { id: 's2', status: 'active', customer: 'cus_b', current_period_end: t + 200 * 86400, items: { data: [{ price: year }] } },
      { id: 's3', status: 'trialing', customer: 'cus_c', trial_end: t + 5 * 86400, items: { data: [{ price: month }] } },
      { id: 's4', status: 'canceled', customer: 'cus_d', items: { data: [{ price: month }] } },
    ] };
    if (p === 'charges') return { data: [{ status: 'succeeded', paid: true, amount: 195000, amount_captured: 195000, amount_refunded: 0 }, { status: 'succeeded', paid: true, amount: 15000, amount_captured: 15000, amount_refunded: 5000 }, { status: 'failed', paid: false, amount: 15000 }] };
    return { data: [{ customer: 'cus_a', number: 'INV-1', amount_remaining: 15000, attempt_count: 2, created: t - 86400, next_payment_attempt: t + 86400 }, { customer: 'cus_b', amount_remaining: 150000, attempt_count: 0, created: t }] };
  };
  const accounts = [{ key: 'acme', business: 'Acme Plumbing', plan: 'core', planName: 'Lead Catch', stripeCustomerId: 'cus_a' }];
  const m = await money.summary({ accounts, env: {}, now: NOW, stripe });
  assert.equal(m.mrrCents, 15000 + 12500, 'a yearly plan counts as a twelfth a month');
  assert.equal(m.payingCount, 2); assert.equal(m.trialing.count, 1);
  assert.equal(m.collected30Cents, 195000 + 10000, 'what was collected, less what was refunded'); assert.equal(m.refunded30Cents, 5000);
  assert.equal(m.failed.length, 1, 'an open invoice nobody has tried to charge isn\'t a failed payment');
  assert.equal(m.failed[0].business, 'Acme Plumbing'); assert.equal(m.failed[0].amountCents, 15000); assert.equal(m.failed[0].attempts, 2);
  assert.equal(m.unmatched, 2, 'subscriptions with no account are counted, not hidden');
  assert.deepEqual(m.renewals.map((x) => [x.business, x.amountCents, x.first]), [[null, 15000, true], ['Acme Plumbing', 15000, false]]);

  const broken = await money.summary({ env: {}, now: NOW, stripe: async () => { throw new Error('Invalid API Key provided'); } });
  assert.equal(broken.connected, false); assert.equal(broken.reason, 'error');
  assert.equal(money.monthly({ items: { data: [{ price: year, quantity: 1 }] } }), 12500);
});

/* ------------------------------------------------------------------ the activity river */
test('activity: read-only, newest first, filtered by source; nothing in the Fleet edits or deletes a row', async () => {
  const asked = [];
  const rows = [
    { id: 9, at: '2026-12-14T14:00:00Z', kind: 'pod.problem', actor: 'schedule', business_id: proof.IDS.carone, outcome: 'failed', detail: 'Site health: down' },
    { id: 8, at: '2026-12-14T13:00:00Z', kind: 'brand.new_kind', actor: proof.IDS.carone, business_id: null, outcome: 'done', detail: null },
  ];
  const db = async (method, p) => { asked.push([method, p]); return rows; };
  const r = await river.river({ db, limit: 1, source: 'checks', names: { [proof.IDS.carone]: 'Carone Care Maintenance' } });
  assert.deepEqual(asked.map((a) => a[0]), ['GET']);
  assert.match(asked[0][1], /^audit_log\?/); assert.match(asked[0][1], /or=\(kind\.like\.pod\.\*,/); assert.match(asked[0][1], /order=id\.desc&limit=2$/);
  assert.equal(r.rows.length, 1); assert.equal(r.older, 9, 'a cursor for the page before');
  assert.equal(r.rows[0].label, 'Check found a problem'); assert.equal(r.rows[0].source, 'checks'); assert.equal(r.rows[0].business, 'Carone Care Maintenance');
  const all = await river.river({ db, source: 'not-a-source', before: '9; drop table', client: 'x' });
  assert.doesNotMatch(asked[1][1], /or=|id=lt|business_id=eq/, 'a filter that isn\'t one of ours is ignored, not passed on');
  assert.equal(all.rows[1].label, 'Brand new kind'); assert.equal(all.rows[1].actor, 'the client');
  assert.equal((await river.river({ db: async () => { throw new Error('no table'); } })).unavailable, true);
  assert.deepEqual(Object.keys(river).sort(), ['SOURCES', 'river', 'sourceOf', 'words']);
  const src = ['fleet-river.js', 'fleet-view.js', 'fleet-pods.js', 'fleet-roster.js', 'fleet-money.js', 'vulns.js'].map((f) => fs.readFileSync(lib(f), 'utf8')).join('\n') + fs.readFileSync(fn('fleet-admin.js'), 'utf8');
  assert.doesNotMatch(src, /['"`](?:PATCH|DELETE|PUT)['"`],\s*['"`]audit_log/, 'the audit log is only ever added to');
});

/* ------------------------------------------------------------------ owner view → Fleet actions */
const handler = () => require(fn('fleet-admin.js')).handler;
function people() {
  process.env.FLEET_OWNER_EMAIL = 'boss@example.test';
  const users = { tok_owner: { id: 'own' }, tok_partner: { id: 'par' }, tok_client: { id: 'cli' } };
  const profiles = { own: { id: 'own', email: 'boss@example.test', is_admin: true }, par: { id: 'par', email: 'partner@example.test', is_admin: true }, cli: { id: 'cli', email: 'client@example.test', is_admin: false } };
  sb.userFromToken = async (t) => users[t] || null;
  sb.getProfile = async (id) => profiles[id] || null;
}
const call = async (token, body) => { const res = await handler()({ httpMethod: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); return { status: res.statusCode, body: JSON.parse(res.body) }; };

test('fleet actions: admins only; any admin stops a check, only the owner resumes it', async () => {
  const w = world(); people();
  assert.equal((await call('tok_client', { read: 'overview' })).status, 403);
  assert.equal((await call('nobody', { action: 'pod_stop', pod: 'spam.check' })).status, 403);
  const stop = await call('tok_partner', { action: 'pod_stop', pod: 'spam.check', scope: 'all', reason: 'Testing the switch' });
  assert.equal(stop.status, 200);
  const sw = () => w.fake.rows('pod_switches').find((r) => r.pod === 'spam.check' && r.scope === 'all');
  assert.equal(sw().stopped, true); assert.equal(sw().by_email, 'partner@example.test');
  const no = await call('tok_partner', { action: 'pod_resume', pod: 'spam.check', scope: 'all' });
  assert.equal(no.status, 403); assert.match(no.body.error, /Only the owner/);
  assert.equal(sw().stopped, true);
  assert.ok(w.fake.rows('audit_log').some((a) => a.kind === 'pod.resume' && a.outcome === 'refused'), 'the refusal is logged');
  const yes = await call('tok_owner', { action: 'pod_resume', pod: 'spam.check', scope: 'all' });
  assert.equal(yes.status, 200); assert.equal(sw().stopped, false);
  assert.equal((await call('tok_owner', { action: 'pod_stop', pod: 'not.a.check' })).status, 422);
  assert.equal((await call('tok_owner', { action: 'make_coffee' })).status, 400);
});

test('fleet actions: a review reply is never posted while paused or stopped, and only after the exact words are confirmed', async () => {
  const w = world(); people();
  Object.assign(process.env, { GOOGLE_OAUTH_CLIENT_ID: 'stand-in', GOOGLE_OAUTH_CLIENT_SECRET: 'stand-in', GOOGLE_OAUTH_REFRESH_TOKEN: 'stand-in' });
  const biz = proof.IDS.carone;
  w.fake.rows('google_connections').push({ business_id: biz, gbp_account_id: 'accounts/1', gbp_location_id: 'locations/2' });
  const draft = replies.draft({ stars: 5, reviewer: 'Dana P', business: 'Carone Care Maintenance', owner: 'Carlo' }).text;
  w.fake.rows('gbp_reviews').push({ id: 1, business_id: biz, review_id: 'rev1', stars: 5, reviewer: 'Dana P', draft, draft_status: 'drafted' });
  await fleetPods.raiseFlag(sb.db, { sourceId: `review:${biz}:rev1`, businessId: biz, tier: 'today', title: 'New 5-star review, reply drafted', detail: 'd' });
  const posted = () => w.state.hosts['mybusiness.googleapis.com'] || 0;
  const review = () => w.fake.rows('gbp_reviews')[0];
  const approve = (extra = {}) => call('tok_owner', { action: 'review_decide', id: 1, decision: 'approve', ...extra });

  w.fake.rows('fleet_controls')[0].paused = true; fleet._reset();
  let r = await approve();
  assert.equal(r.status, 409); assert.match(r.body.error, /Fleet Pause is on/); assert.equal(r.body.needs_confirm, undefined);
  w.fake.rows('fleet_controls')[0].paused = false; fleet._reset();

  await podsLib.setSwitch('gbp.reviews', 'all', true, { by: 'partner@example.test' });
  r = await approve();
  assert.equal(r.status, 409); assert.match(r.body.error, /check is stopped/);
  await podsLib.setSwitch('gbp.reviews', 'all', false, { by: 'boss@example.test' });

  r = await approve();
  assert.equal(r.status, 409); assert.equal(r.body.needs_confirm, true);
  assert.ok(r.body.restate.includes(`The reply will read: "${draft}"`), 'the confirmation shows the exact reply');
  assert.match(r.body.restate, /public reply on Google, in Carone Care Maintenance's name/);
  assert.equal(posted(), 0); assert.equal(review().draft_status, 'drafted', 'asking posts nothing');

  const edited = 'Dana, thank you. We appreciate it. Carlo, Carone Care Maintenance';
  const other = await approve({ text: edited, confirm: r.body.token });
  assert.equal(other.body.needs_confirm, true, 'an edited reply is read back again before it goes');
  assert.ok(other.body.restate.includes(edited));
  assert.equal(posted(), 0);

  w.state.reviews = {};   // the stand-in Google accepts the reply
  const done = await approve({ text: edited, confirm: other.body.token });
  assert.equal(done.status, 200); assert.equal(done.body.did, 'posted');
  assert.equal(posted(), 1, 'posted once');
  assert.equal(review().draft_status, 'posted'); assert.equal(review().draft, edited);
  assert.ok(flags(w).find((f) => f.source_id === `review:${biz}:rev1`).resolved_at, 'its queue item closed');
  assert.ok(w.fake.rows('audit_log').some((a) => a.kind === 'review.approved' && a.outcome === 'done'));
  assert.equal((await approve({ confirm: other.body.token })).status, 409, 'a reply is decided once');
  for (const k of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REFRESH_TOKEN']) delete process.env[k];
});

/* ------------------------------------------------------------------ review reply drafts */
test('review replies: the three drafts match docs/gbp-reply-drafts.md word for word, and promise nothing', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'gbp-reply-drafts.md'), 'utf8');
  const texts = [...doc.matchAll(/^Text: `(.+)`$/gm)].map((m) => m[1]);
  assert.deepEqual(texts, [replies.TEXTS.thanks, replies.TEXTS.middle, replies.TEXTS.low]);
  assert.deepEqual(Object.keys(replies.TEXTS), ['thanks', 'middle', 'low']);
  assert.equal(replies.draft({ stars: 5, reviewer: 'dana p', business: 'Carone Care Maintenance', owner: 'Carlo' }).text, 'Dana, thank you for the review. We appreciate you taking the time. Carlo, Carone Care Maintenance');
  assert.equal(replies.draft({ stars: 3, reviewer: 'A Google User', business: 'Lincoln Welding & Fabrication' }).text, 'Thank you for the feedback. If there is anything we could have done better, please get in touch with us directly so we can look at it. Lincoln Welding & Fabrication');
  assert.equal(replies.draft({ stars: 2, reviewer: '', business: 'Acme Plumbing' }).template, 'low');
  assert.equal(replies.draft({ stars: 1, reviewer: 'Anonymous', business: 'Acme Plumbing' }).text, 'We are sorry to read this. Please get in touch with us directly so we can look into what happened. Acme Plumbing');
  assert.equal(replies.which(4), 'thanks'); assert.equal(replies.starsOf('FOUR'), 4); assert.equal(replies.starsOf('nonsense'), null);
  for (const t of Object.values(replies.TEXTS)) assert.doesNotMatch(t, /\$|discount|free|refund|guarantee|promise|offer|coupon|remove|change your review/i);
  assert.ok(doc.includes('waiting for the owner\'s approval'));
});

/* ------------------------------------------------------------------ free accounts */
test('free accounts: on a plan, never paying, never revenue, never billed; the client page says so and shows no rate as a charge', async () => {
  const w = world();
  const stripeCalls = [];
  const stripe = async (method, p) => { stripeCalls.push(p); return { data: [], has_more: false }; };
  const o = await fleetView.overview({ db: sb.db, now: w.now, env: {}, stripe });
  assert.equal(o.counts.onPlan, 2); assert.equal(o.counts.comp, 2); assert.equal(o.counts.paying, 0);
  assert.deepEqual(o.books, { cents: 0, plans: 0 }, 'a plan given for free is never counted as money coming in');
  assert.equal(o.planMix.reduce((s, m) => s + m.cents, 0), 0); assert.equal(o.planMix.reduce((s, m) => s + m.count, 0), 2);
  assert.equal(o.money.mrrCents, 0);

  const list = await fleetView.clientsList({ db: sb.db, now: w.now });
  const free = list.clients.filter((c) => c.accountType === 'comp');
  assert.equal(free.length, 2);
  for (const c of free) {
    const d = await fleetView.dossier(c.key, { db: sb.db, now: w.now });
    const price = d.locked.find((f) => f.key === 'price');
    assert.equal(price.value.free, true); assert.match(price.where, /free account/i); assert.match(price.where, /Nothing is charged/);
    assert.equal(d.locked.find((f) => f.key === 'plan').value.accountType, 'comp');
    const bill = d.pods.find((p) => p.key === 'billing.status');
    assert.equal(bill.applies, false, 'the billing check has nothing to ask Stripe about a free account');
  }
  assert.equal(billing.applies({ profileId: 'x', accountType: 'comp', stripeSubscriptionId: null, profile: { plan: 'core', plan_status: 'active' } }), 'A free account: nothing is billed');
  assert.equal(billing.applies({ profileId: 'x', accountType: 'paid', stripeSubscriptionId: 'sub_1', profile: { plan: 'core', plan_status: 'active' } }), null);

  // The daily billing check on the whole roster: nobody it applies to, nothing asked of Stripe about a client, no item, no email.
  const before = w.fake.rows('risk_flags').length;
  await fleetPods.runPod('billing.status', { now: w.now, deps: w.deps() });
  assert.equal(w.fake.rows('risk_flags').length, before);
  assert.equal(w.state.mail.length, 0); assert.equal(w.state.stripeCalls, 0, 'Stripe is not asked about a free account');
  // The screen never prints a monthly rate for a free account.
  const ui = fs.readFileSync(path.join(ROOT, 'portal', 'admin-fleet.js'), 'utf8');
  assert.match(ui, /accountType === 'comp' \? ' · free account'/); assert.match(ui, /Free account: nothing is billed/);
});

/* ------------------------------------------------------------------ the proof */
test('the proof script passes on recorded answers, asks nothing of a live site, and does not depend on the hour it starts', async () => {
  for (const start of ['2026-12-14T06:45:00Z', '2026-12-14T10:20:00Z', '2026-12-17T23:50:00Z']) {
    const hush = quiet();
    const log = console.log; console.log = () => {};
    let res;
    try { res = await proof.runAll({ now: new Date(start) }); } finally { hush(); console.log = log; }
    const bad = res.out.checks.filter((c) => !c.ok);
    assert.deepEqual(bad, [], `started ${start}, failed: ${bad.map((c) => `${c.name} (${c.got})`).join('; ')}`);
    assert.ok(res.out.checks.length >= 38);
    assert.equal(res.state.live, false); assert.equal(res.state.siteRequests, 0, 'no request left this machine for a client\'s site');
    assert.equal(res.out.money.paying, 0, 'there is no paying client: both accounts are free');
    assert.equal(res.fake.rows('profiles').some((r) => r.id === proof.IDS.paying), false, 'the made-up paying account is removed again');
  }
  assert.equal(Date.name, 'Date', 'the proof puts the real clock back');
});
