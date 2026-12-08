// Portal v2, Phase 1 — pure logic: config/theming, analytics maths, insights, rounds, tracker beacon rules.
// Run with: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const portal = (f) => require(path.join(__dirname, '..', 'portal', 'lib', f));
const lib = (f) => require(path.join(__dirname, '..', 'netlify', 'lib', f));

const C = portal('config-core.js');
const D = portal('dash-core.js');
const A = lib('analytics.js');
const { normalizeDomain, registrableDomain } = lib('domain.js');
const { parseRdapExpiry, daysUntil, checkSite } = lib('health.js');

/* ---------------- config + theming ---------------- */
test('config: empty config resolves to Sunstead defaults, and the theme reproduces portal.css exactly', () => {
  const cfg = C.resolveConfig({ SUPABASE_URL: 'u', SUPABASE_ANON_KEY: 'k' });
  assert.equal(cfg.mode, 'sunstead');
  assert.equal(cfg.brand.name, 'Sunstead Studio');
  assert.equal(cfg.SUPABASE_URL, 'u');
  assert.equal(cfg.poweredBy, false);
  assert.equal(cfg.modules.billing, true);
  const v = C.themeVars(cfg);
  // The live portal runs on the marketing site's action teal (portal.css, Dec 2026 reskin).
  assert.equal(v['--orange'], '#1D7F71');
  assert.equal(v['--orange-ink'], '#165F55');
  assert.equal(v['--teal-ink'], '#1D7F71');
  assert.equal(v['--cream-2'], '#F4EAD3');
  assert.equal(v['--paper'], '#FFFDF7');
  assert.equal(v['--ink-3'], 'rgba(41,36,32,.7)');
  // ...and every value above is the one portal.css itself declares.
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'portal', 'portal.css'), 'utf8');
  for (const k of ['--orange', '--orange-ink', '--teal-ink', '--cream-2', '--cream-3', '--paper', '--ink-2', '--ink-3', '--line', '--line-2']) {
    assert.ok(css.includes(k + ':' + v[k] + ';'), k + ' in portal.css matches the theme (' + v[k] + ')');
  }
});

test('config: white-label overrides brand, wording and colours; invalid values fall back safely', () => {
  const cfg = C.resolveConfig({
    mode: 'whitelabel',
    brand: { name: 'Bay Dental', logoUrl: 'javascript:alert(1)', colors: { primary: '#0a7cff', accent: 'red', ink: '#112233' } },
    supportEmail: 'not-an-email', industry: 'nonsense',
    terms: { customer: 'Patient' }, modules: { billing: true, analytics: false, overview: false },
  });
  assert.equal(cfg.mode, 'whitelabel');
  assert.equal(cfg.brand.name, 'Bay Dental');
  assert.equal(cfg.brand.shortName, 'Bay Dental');
  assert.equal(cfg.brand.logoUrl, '', 'non-https logo URL is dropped');
  assert.equal(cfg.brand.colors.primary, '#0A7CFF');
  assert.equal(cfg.brand.colors.accent, '#F2C230', 'invalid colour falls back');
  assert.equal(cfg.supportEmail, 'hello@sunsteadstudio.com');
  assert.equal(cfg.industry, 'general');
  assert.equal(C.noun(cfg), 'patient');
  assert.equal(C.noun(cfg, true, true), 'Patients');
  assert.equal(cfg.modules.billing, false, 'Sunstead plans never show in white-label mode');
  assert.equal(cfg.modules.analytics, false);
  assert.equal(cfg.modules.overview, true, 'the home screen cannot be switched off');
  assert.equal(cfg.poweredBy, true);
  assert.equal(C.resolveConfig({ mode: 'whitelabel', poweredBy: false }).poweredBy, false);
  const v = C.themeVars(cfg);
  assert.equal(v['--orange'], '#0A7CFF');
  assert.equal(v['--orange-ink'], C.darken('#0A7CFF', 0.22));
  assert.equal(v['--ink-2'], 'rgba(17,34,51,.8)');
});

/* ---------------- dates + aggregation ---------------- */
const row = (day, o) => Object.assign({ day, pageviews: 0, visitors: 0, sessions: 0, service_visitors: 0, cta_visitors: 0, cta_clicks: 0, paths: {}, path_ctas: {}, referrers: {}, devices: {}, events: {}, hours: [] }, o);

test('dates: day lists and weekdays are calendar-correct across month ends', () => {
  assert.deepEqual(D.dayList('2026-03-02', 3), ['2026-02-28', '2026-03-01', '2026-03-02']);
  assert.equal(D.addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(D.weekdayOf('2026-11-15'), 0);
  assert.equal(D.todayIn('America/New_York', new Date('2026-11-11T04:30:00Z')), '2026-11-10');
});

test('aggregate: sums counts and maps, treats missing days as zero, builds the weekday×hour grid', () => {
  const hours = Array(24).fill(0); hours[9] = 3;
  const rows = [
    row('2026-11-09', { pageviews: 5, visitors: 3, cta_visitors: 1, cta_clicks: 2, paths: { '/': 4, '/services': 1 }, devices: { mobile: 2, desktop: 1 }, hours }),
    row('2026-11-10', { pageviews: 7, visitors: 4, cta_visitors: 2, cta_clicks: 2, paths: { '/': 2, '/about': 5 }, devices: { mobile: 1 } }),
  ];
  const t = D.aggregate(rows, D.dayList('2026-11-10', 7));
  assert.equal(t.pageviews, 12);
  assert.equal(t.visitors, 7);
  assert.equal(t.activeDays, 2);
  assert.deepEqual(t.paths, { '/': 6, '/services': 1, '/about': 5 });
  assert.deepEqual(t.devices, { mobile: 3, desktop: 1 });
  assert.equal(t.hours[9], 3);
  assert.equal(t.grid[1][9], 3, 'Nov 9 2026 is a Monday');
  assert.equal(Math.round(t.conversion * 100), 43);
  assert.deepEqual(D.series(rows, ['2026-11-08', '2026-11-09', '2026-11-10'], 'pageviews'), [0, 5, 7]);
});

test('delta: up, down, flat, and "New" when the previous period was zero', () => {
  assert.deepEqual(D.delta(123, 100), { pct: 23, dir: 'up', label: '▲ 23%' });
  assert.deepEqual(D.delta(78, 100), { pct: -22, dir: 'down', label: '▼ 22%' });
  assert.deepEqual(D.delta(0, 0), { pct: 0, dir: 'flat', label: '0%' });
  assert.deepEqual(D.delta(5, 0), { pct: null, dir: 'up', label: 'New' });
  assert.equal(D.delta(1001, 1000).dir, 'flat');
});

test('compare: current period vs the same-length period before it', () => {
  const rows = D.dayList('2026-11-30', 60).map((d, i) => row(d, { visitors: i < 30 ? 2 : 3, pageviews: 1 }));
  const c = D.compare(rows, 30, '2026-11-30');
  assert.equal(c.days[0], '2026-11-01');
  assert.equal(c.prevDays[29], '2026-10-31');
  assert.equal(c.cur.visitors, 90);
  assert.equal(c.prev.visitors, 60);
  assert.equal(c.deltas.visitors.pct, 50);
});

test('sources, devices and funnel', () => {
  const s = D.sourceSplit({ 'google.com': 6, '(direct)': 3, 'm.facebook.com': 1, 'yelp.com': 1, 'bob.example': 1, 'google.co.uk': 2 });
  assert.deepEqual(s.map((x) => [x.label, x.value]), [['Search', 8], ['Direct', 3], ['Social & reviews', 2], ['Other websites', 1]]);
  assert.equal(D.classifySource('notgoogle.com'), 'Other websites');
  const dv = D.deviceSplit({ mobile: 3, desktop: 1 });
  assert.equal(dv[0].share, 0.75);
  const f = D.funnel({ visitors: 200, service_visitors: 50, cta_visitors: 12 });
  assert.deepEqual(f.map((x) => [x.value, x.pct]), [[200, 100], [50, 25], [12, 6]]);
  assert.deepEqual(D.funnel({ visitors: 0, service_visitors: 0, cta_visitors: 0 }).map((x) => x.pct), [0, 0, 0]);
});

test('chart geometry: nice axis maxima, line points, sparkline and donut paths', () => {
  assert.equal(D.niceMax(0), 4);
  assert.equal(D.niceMax(87), 100);
  assert.equal(D.niceMax(230), 250);
  const pts = D.linePoints([0, 5, 10], 100, 50, 0);
  assert.deepEqual(pts.map((p) => [p.x, p.y]), [[0, 50], [50, 25], [100, 0]]);
  assert.match(D.sparkPath([1, 2, 3], 60, 20), /^M[\d.]+ [\d.]+ L/);
  assert.match(D.areaPath([1, 2], 60, 20, 0), /Z$/);
  const arcs = D.donutArcs([0.5, 0, 0.5], 40, 26, 50, 50);
  assert.equal(arcs[1], '');
  assert.match(arcs[0], /^M50\.00 10\.00 A40 40/);
});

/* ---------------- rounds ---------------- */
test('rounds meter: counts non-fix requests in the billing period, against the plan allowance', () => {
  const profile = { plan: 'upkeep_large', next_billing_date: '2026-12-05' };
  const reqs = [
    { type: 'menu_update', created_at: '2026-11-06T10:00:00Z' },
    { type: 'fix_request', created_at: '2026-11-07T10:00:00Z' },
    { type: 'blog_post', created_at: '2026-11-20T10:00:00Z' },
    { type: 'other', created_at: '2026-11-04T23:00:00Z' },
  ];
  const m = D.roundsMeter(profile, reqs, new Date('2026-11-25T12:00:00Z'));
  assert.deepEqual([m.used, m.allowance, m.remaining, m.start, m.end], [2, 2, 0, '2026-11-05', '2026-12-05']);
  const cal = D.roundsMeter({ plan: 'upkeep' }, reqs, new Date('2026-11-25T12:00:00Z'));
  assert.deepEqual([cal.used, cal.allowance, cal.over, cal.start, cal.end], [3, 1, true, '2026-11-01', '2026-12-01']);
  const eom = D.roundsMeter({ plan: 'managed', next_billing_date: '2026-03-31' }, [], new Date('2026-03-10T00:00:00Z'));
  assert.equal(eom.start, '2026-02-28');
  assert.equal(D.roundsMeter({ plan: null }, reqs), null);
});

/* ---------------- insights ---------------- */
function steadyRows(end, n, perDay) {
  return D.dayList(end, n).map((d) => row(d, Object.assign({ pageviews: perDay.visitors * 2, visitors: perDay.visitors, cta_clicks: perDay.cta || 0, cta_visitors: perDay.cta || 0, paths: { '/': perDay.visitors * 2 }, path_ctas: perDay.cta ? { '/': perDay.cta } : {}, devices: { desktop: perDay.visitors } }, perDay.extra ? perDay.extra(d) : {})));
}

test('insights: no site → install; site with no visits → waiting', () => {
  assert.deepEqual(D.insights({ rows: [], endDay: '2026-11-30', hasSite: false }).map((i) => i.id), ['install']);
  assert.deepEqual(D.insights({ rows: [], endDay: '2026-11-30', hasSite: true }).map((i) => i.id), ['waiting']);
});

test('insights: calls up after a completed change, with a pre-filled follow-up request', () => {
  const rows = D.dayList('2026-11-30', 60).map((d) => row(d, { pageviews: 20, visitors: 10, cta_clicks: d < '2026-11-10' ? 1 : 2, paths: { '/': 20 }, path_ctas: { '/': 1 } }));
  const reqs = [{ status: 'done', title: 'New hero photo', updated_at: '2026-11-10T15:00:00Z' }];
  const ins = D.insights({ rows, endDay: '2026-11-30', requests: reqs, hasSite: true });
  const ce = ins.find((i) => i.id === 'change_effect');
  assert.ok(ce, 'change effect insight fires');
  assert.match(ce.title, /up 100% since “New hero photo” went live/);
  assert.equal(ce.action.type, 'other');
  assert.match(ce.action.prefill.description, /New hero photo/);
  assert.equal(ins[0].id, 'change_effect', 'highest priority first');
});

test('insights: change effect needs 14 days after and ≥10 baseline clicks', () => {
  const rows = D.dayList('2026-11-30', 60).map((d) => row(d, { pageviews: 20, visitors: 10, cta_clicks: 1 }));
  const tooRecent = D.insights({ rows, endDay: '2026-11-30', requests: [{ status: 'done', title: 'x', updated_at: '2026-11-25T00:00:00Z' }], hasSite: true });
  assert.ok(!tooRecent.some((i) => i.id === 'change_effect'));
  const thin = D.dayList('2026-11-30', 60).map((d) => row(d, { pageviews: 20, visitors: 10, cta_clicks: d < '2026-11-10' ? 0 : 3 }));
  const thinIns = D.insights({ rows: thin, endDay: '2026-11-30', requests: [{ status: 'done', title: 'x', updated_at: '2026-11-10T00:00:00Z' }], hasSite: true });
  assert.ok(!thinIns.some((i) => i.id === 'change_effect'), 'no claim from fewer than 10 baseline clicks');
});

test('insights: visitor trend fires only above 15% with enough volume', () => {
  const up = D.dayList('2026-11-30', 60).map((d, i) => row(d, { pageviews: 4, visitors: i < 30 ? 2 : 3, paths: { '/': 4 } }));
  assert.ok(D.insights({ rows: up, endDay: '2026-11-30', hasSite: true }).some((i) => i.id === 'trend_up'));
  const down = D.dayList('2026-11-30', 60).map((d, i) => row(d, { pageviews: 4, visitors: i < 30 ? 4 : 3, paths: { '/': 4 } }));
  const dIns = D.insights({ rows: down, endDay: '2026-11-30', hasSite: true }).find((i) => i.id === 'trend_down');
  assert.ok(dIns);
  assert.equal(dIns.action.type, 'other');
  const small = D.dayList('2026-11-30', 60).map((d, i) => row(d, { pageviews: 2, visitors: i < 30 ? 1 : 3, paths: { '/': 2 } }));
  assert.ok(!D.insights({ rows: small, endDay: '2026-11-30', hasSite: true }).some((i) => /trend/.test(i.id)), 'previous period under 50 visitors: no trend claim');
});

test('insights: weak weekday, mobile-heavy, dead page, new referrer, top page', () => {
  const rows = steadyRows('2026-11-30', 60, {
    visitors: 10, cta: 1,
    extra: (d) => {
      const o = { paths: { '/': 20, '/gallery': 10 }, devices: { mobile: 8, desktop: 2 } };
      if (D.weekdayOf(d) === 0) o.visitors = 2;
      if (d > '2026-11-01') o.referrers = { 'instagram.com': 1 };
      return o;
    },
  });
  const ins = D.insights({ rows, endDay: '2026-11-30', hasSite: true }, 10);
  const ids = ins.map((i) => i.id);
  assert.ok(ids.includes('weak_day'), 'weak Sunday');
  assert.match(ins.find((i) => i.id === 'weak_day').title, /every Sunday/);
  assert.ok(ids.includes('mobile_heavy'));
  assert.equal(ins.find((i) => i.id === 'mobile_heavy').action.type, 'fix_request');
  assert.ok(ids.includes('dead_page'), '/gallery has views but no clicks');
  assert.match(ins.find((i) => i.id === 'dead_page').title, /^\/gallery got 300 views/);
  assert.ok(ids.includes('new_referrer'));
  assert.ok(ids.includes('top_page'));
  assert.equal(D.insights({ rows, endDay: '2026-11-30', hasSite: true }).length, 4, 'default limit of 4');
});

test('requests completed per day uses the date a request was marked Done', () => {
  const days = ['2026-11-01', '2026-11-02'];
  assert.deepEqual(D.completedByDay([{ status: 'done', updated_at: '2026-11-02T09:00:00Z' }, { status: 'in_progress', updated_at: '2026-11-02T09:00:00Z' }], days), [0, 1]);
});

/* ---------------- tracker beacon rules (server) ---------------- */
test('beacon validation: key, type, event name; path keeps no query string or hash', () => {
  const ok = A.validateBeacon({ k: 'ss_abcdefghij0123456789', t: 'pv', p: '/menu/?email=a@b.com#x', r: 'https://google.com/search?q=x', w: 390 });
  assert.equal(ok.ok, true);
  assert.equal(ok.clean.path, '/menu');
  assert.equal(ok.clean.kind, 'pageview');
  assert.equal(A.validateBeacon({ k: 'bad', t: 'pv' }).error, 'bad_key');
  assert.equal(A.validateBeacon({ k: 'ss_abcdefghij0123456789', t: 'zz' }).error, 'bad_type');
  assert.equal(A.validateBeacon({ k: 'ss_abcdefghij0123456789', t: 'ev', n: '<script>' }).error, 'bad_event');
  assert.equal(A.validateBeacon({ k: 'ss_abcdefghij0123456789', t: 'ev', n: 'Quote' }).clean.name, 'quote');
  assert.equal(A.validateBeacon(null).ok, false);
});

test('origins, referrers, devices, bots, keys and visitor ids', () => {
  assert.equal(A.originAllowed('https://Example.com', ['https://example.com/']), true);
  assert.equal(A.originAllowed('https://evil.com', ['https://example.com']), false);
  assert.equal(A.originAllowed('', ['https://example.com']), false);
  assert.equal(A.originAllowed('null', ['https://example.com']), false);
  assert.deepEqual(A.originsForDomain('example.com'), ['https://example.com', 'https://www.example.com']);
  assert.equal(A.refHost('https://www.google.com/search?q=private', 'example.com'), 'google.com');
  assert.equal(A.refHost('https://www.example.com/about', 'example.com'), null, 'self-referral counts as direct');
  assert.equal(A.refHost('not a url', 'example.com'), null);
  assert.deepEqual([A.deviceClass(390), A.deviceClass(800), A.deviceClass(1440), A.deviceClass(0)], ['mobile', 'tablet', 'desktop', null]);
  assert.equal(A.viewportBucket(1500), 'xl');
  assert.equal(A.isBot('Mozilla/5.0 (compatible; Googlebot/2.1)'), true);
  assert.equal(A.isBot('HeadlessChrome/120'), true);
  assert.equal(A.isBot(''), true);
  assert.equal(A.isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1'), false);
  const key = A.newSiteKey();
  assert.match(key, A.KEY_RE);
  assert.notEqual(key, A.newSiteKey());
  const v1 = A.visitorId('salt', 'site', '1.2.3.4', 'ua');
  assert.equal(v1, A.visitorId('salt', 'site', '1.2.3.4', 'ua'));
  assert.notEqual(v1, A.visitorId('other-salt', 'site', '1.2.3.4', 'ua'), 'a new day’s salt gives a new id');
  assert.equal(v1.length, 24);
  assert.equal(A.validTimeZone('America/Chicago'), true);
  assert.equal(A.validTimeZone('Mars/Base'), false);
  assert.deepEqual(A.cleanPatterns(['/services/', 'menu', '/', '/services']), ['/services', '/menu']);
  assert.equal(A.localDay('America/New_York', new Date('2026-11-11T04:30:00Z')), '2026-11-10');
});

/* ---------------- domains + health ---------------- */
test('domains: normalising and the registrable domain for registry lookups', () => {
  assert.equal(normalizeDomain('https://www.Example.com:8443/menu?x=1'), 'example.com');
  assert.equal(normalizeDomain('none yet'), null);
  assert.equal(normalizeDomain('localhost'), null);
  assert.equal(registrableDomain('shop.example.com'), 'example.com');
  assert.equal(registrableDomain('shop.example.co.uk'), 'example.co.uk');
  assert.equal(registrableDomain('example.io'), 'example.io');
});

test('health: RDAP expiry parsing, days-until, and a soft-failing site check', async () => {
  assert.equal(parseRdapExpiry({ events: [{ eventAction: 'registration', eventDate: '2020-01-01T00:00:00Z' }, { eventAction: 'expiration', eventDate: '2027-01-02T00:00:00Z' }] }), '2027-01-02T00:00:00.000Z');
  assert.equal(parseRdapExpiry({}), null);
  assert.equal(daysUntil('2026-12-01T00:00:00Z', Date.parse('2026-11-01T00:00:00Z')), 30);
  assert.equal(daysUntil(null), null);
  const down = await checkSite('example.com', { fetch: async () => { throw new Error('ECONNREFUSED'); }, sslExpiry: async () => null });
  assert.deepEqual([down.ok, down.status_code, down.error, down.domain_expires_at], [false, null, 'Could not connect', null]);
  const up = await checkSite('https://www.example.com/', {
    fetch: async (u) => (u.startsWith('https://rdap.org/') ? { ok: true, json: async () => ({ events: [{ eventAction: 'expiration', eventDate: '2027-05-01T00:00:00Z' }] }) } : { ok: true, status: 200 }),
    sslExpiry: async () => '2027-01-01T00:00:00.000Z',
  });
  assert.deepEqual([up.url, up.ok, up.status_code, up.ssl_expires_at, up.domain_expires_at, up.error], ['https://example.com', true, 200, '2027-01-01T00:00:00.000Z', '2027-05-01T00:00:00.000Z', null]);
  assert.equal(await checkSite('none yet'), null);
});
