#!/usr/bin/env node
// Runs the Fleet's checks for the test business, Carone and Lincoln on this machine and prints
// exactly what ran, including three simulated failures.
//
// REAL in this run: the scheduler, all nine checks, the exception queue, the alert emails' text, the
// stop switch and the vulnerability board.
// RECORDED in this run: the three websites. By default nothing is asked of them: the answers are the
// ones they gave this script on Dec 14, 2026 (status codes, the headers the scan reads, the forms and
// Google tag in each page, the home page's weight). A check costs the site it checks, so a test never
// loads a client's site over and over. `--live` asks the real sites instead, once, when you want that.
// STAND-IN in this run (and said so in the report): the database (in memory, gone when this ends),
// the mail service (answered here: nothing is sent to anyone), Stripe and Google (answered here), and
// the account rows for Carone and Lincoln. Those two are FREE accounts (owner, Dec 14, 2026: their
// plan is given free through Owner view; they are not paying subscribers), so their rows here are
// written the way "Add a complimentary client" writes them and nothing about them is billed or
// counted as revenue. The plan each is on is assumed for this run. Sunstead has no paying client
// yet, so the failed-payment step uses one made-up paying account that exists only for that step.
// The proof on the live site is the same code, read on Owner view → Fleet.
//
//   node scripts/fleet-proof.cjs            # the report, on recorded answers from the three sites
//   node scripts/fleet-proof.cjs --live     # the same, asking the three live sites (about 40 small requests)
//   node scripts/fleet-proof.cjs --json     # the facts as JSON
//   node scripts/fleet-proof.cjs --verbose  # also the handlers' own log lines
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const { makeFakeDb } = require(path.join(ROOT, 'tests', 'helpers', 'fake-db.js'));

const IDS = { carone: '11111111-1111-4111-8111-111111111111', lincoln: '22222222-2222-4222-8222-222222222222', paying: '99999999-9999-4999-8999-999999999999' };
const TEST_KEY = 'sunstead-autopilot-test';
const DAY = 86400000;
// Tables whose id is a counting number in the real database.
const SERIAL = new Set(['audit_log', 'pod_runs', 'risk_flags', 'vulnerabilities', 'gbp_reviews', 'incidents', 'health_checks']);

// What each site answered to a live run of this script on Dec 14, 2026: enough to rebuild each
// answer's status, headers, Google tag, forms and weight. Not the pages themselves.
const SAFE = { 'strict-transport-security': 'max-age=31536000', 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN', 'referrer-policy': 'strict-origin-when-cross-origin' };
const RECORDED = {
  'sunsteadstudio.com': { headers: { ...SAFE, 'content-security-policy-report-only': "default-src 'self'" }, tag: true, missing: /^\/welcome\/(build|files)\/.+/, homeBytes: null },
  'caronecarellc.com': { headers: { 'strict-transport-security': 'max-age=31536000' }, tag: true, missing: null, homeBytes: 6920000 },
  'lincolnfabfl.com': { headers: { ...SAFE }, tag: false, missing: /^\/privacy\/$/, homeBytes: null },
};
function recorded(u, init) {
  const host = u.host.replace(/^www\./, '');
  if (host === 'rdap.org') return new Response('{}', { status: 404 });   // the renewal date was not readable from here
  const rec = RECORDED[host];
  if (!rec) return null;
  const site = require(lib('client-sites.js')).siteByHost(host);
  const method = String((init && init.method) || 'GET').toUpperCase();
  const none = method === 'HEAD';
  if (u.protocol === 'http:') return new Response(null, { status: 301, headers: { location: `https://${host}${u.pathname}` } });
  if (u.pathname.startsWith('/.netlify/functions/')) return new Response(none ? null : 'Method Not Allowed', { status: 405 });
  if (!site.pages.includes(u.pathname) || (rec.missing && rec.missing.test(u.pathname))) return new Response(none ? null : 'Not found', { status: 404, headers: rec.headers });
  const body = `<!doctype html><html lang="en"><head><title>${site.business}</title>${rec.tag ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${site.ga4}"></script>` : ''}</head><body>${site.forms.map((n) => `<form name="${n}" method="POST" data-netlify="true"><input name="bot-field"></form>`).join('')}</body></html>`;
  const size = u.pathname === '/' && rec.homeBytes ? rec.homeBytes : Buffer.byteLength(body);
  const h = { ...rec.headers, 'content-type': 'text/html; charset=utf-8' };
  if (none) return new Response(null, { status: 200, headers: { ...h, 'content-length': String(size) } });
  const asked = new Headers((init && init.headers) || {}).get('range');
  const m = /bytes=0-(\d+)/.exec(asked || '');
  if (m) { const end = Math.min(Number(m[1]), size - 1); return new Response(body.slice(0, end + 1), { status: 206, headers: { ...h, 'content-range': `bytes 0-${end}/${size}` } }); }
  return new Response(body, { status: 200, headers: h });
}

function setup({ now = new Date(), live = false } = {}) {
  process.env.SITE_URL = 'https://sunsteadstudio.com';
  process.env.RESEND_API_KEY = 'local-run';
  for (const k of ['FORM_FORWARD_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'NETLIFY_API_TOKEN', 'GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REFRESH_TOKEN', 'REPORTS_EMAIL', 'AUTOPILOT_ENABLED']) delete process.env[k];
  const fake = makeFakeDb({
    unique: { risk_flags: [['kind', 'source_id']], pod_switches: [['pod', 'scope']], gbp_reviews: [['business_id', 'review_id']], value_reports: [['business_id', 'month']], fleet_controls: [['id']] },
    defaults: { risk_flags: { resolved_at: null, tier: null }, pod_runs: { finished_at: null }, leads: { classification: null }, incidents: { closed_at: null } },
  });
  const counters = {};
  const sb = require(lib('supabase.js'));
  sb.db = async (method, p, opts = {}) => {
    const table = p.split('?')[0];
    if (method === 'POST' && SERIAL.has(table) && opts.body) {
      // The real tables number their rows and stamp them; the stand-in does the same.
      const give = (row) => ({ ...(row.id == null ? { ...row, id: (counters[table] = (counters[table] || 0) + 1) } : row), ...(table === 'audit_log' && !row.at ? { at: new Date().toISOString() } : {}) });
      opts = { ...opts, body: Array.isArray(opts.body) ? opts.body.map(give) : give(opts.body) };
    }
    return fake.db(method, p, opts);
  };
  const iso = (ms) => new Date(now.getTime() + ms).toISOString();
  // Stand-in account rows. Carone and Lincoln are FREE accounts (owner, Dec 14, 2026: their plan is
  // given free through Owner view, they are not paying subscribers), so they are written here the
  // way "Add a complimentary client" writes them: a plan, no Stripe customer, no subscription, no
  // charge date. Which plan each is on is assumed (Lead Catch) for this run.
  const account = (key, name, domain, first) => ({
    id: IDS[key], is_admin: false, email: null, business_name: name, owner_first_name: first, phone: null, domain,
    plan: 'core', plan_status: 'active', account_type: 'comp', locked_rate_cents: 15000, billing_interval: 'month', build: 'website', build_fee_cents: null,
    go_live_at: iso(-45 * DAY), trial_ends_at: null, stripe_customer_id: null, stripe_subscription_id: null, created_at: iso(-60 * DAY),
  });
  // A made-up PAYING account. Sunstead has no paying client yet, so the failed-payment alert has
  // nobody real to be proven on. This row exists only for that one step and is removed after it.
  const payingStandIn = () => ({
    id: IDS.paying, is_admin: false, email: null, business_name: 'Made-up paying account (proof only)', owner_first_name: null, phone: null, domain: null,
    plan: 'core', plan_status: 'active', account_type: 'paid', locked_rate_cents: 15000, billing_interval: 'month', build: 'website', build_fee_cents: 195000,
    go_live_at: iso(-45 * DAY), trial_ends_at: iso(-15 * DAY), stripe_customer_id: 'cus_standin_paying', stripe_subscription_id: 'sub_standin_paying', created_at: iso(-60 * DAY),
  });
  fake.rows('profiles').push(account('carone', 'Carone Care Maintenance', 'caronecarellc.com', 'Carlo'), account('lincoln', 'Lincoln Welding & Fabrication', 'lincolnfabfl.com', null));
  fake.rows('client_setup').push({ business_id: IDS.carone, site_url: 'https://caronecarellc.com', site_live_at: iso(-45 * DAY) }, { business_id: IDS.lincoln, site_url: 'https://lincolnfabfl.com', site_live_at: iso(-45 * DAY) });
  fake.rows('fleet_controls').push({ id: 1, paused: false });

  const state = { mail: [], hosts: {}, outage: null, payingFailing: false, stripeCalls: 0, reviews: null, live, siteRequests: 0 };
  const realFetch = globalThis.fetch.bind(globalThis);
  const answer = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': typeof body === 'string' ? 'text/plain' : 'application/json' } });
  globalThis.fetch = async (input, init = {}) => {
    const u = new URL(String(input && input.url ? input.url : input));
    state.hosts[u.host] = (state.hosts[u.host] || 0) + 1;
    if (u.host === 'api.resend.com') {
      if (String(init.method || 'GET').toUpperCase() === 'POST') { state.mail.push(JSON.parse(init.body)); return answer(200, { id: `local_${state.mail.length}` }); }
      return answer(403, { message: 'This key can only send.' });   // what a send-only key answers when asked about delivery
    }
    if (u.host === 'oauth2.googleapis.com') return answer(200, { access_token: 'stand-in', expires_in: 3600 });
    if (u.host === 'mybusiness.googleapis.com') return state.reviews ? answer(200, state.reviews) : answer(403, { error: { message: 'stand-in: not approved' } });
    if (state.outage && u.host === state.outage) return answer(503, 'Service Unavailable (simulated on this machine)');
    if (!live) { const r = recorded(u, init); if (r) return r; throw new Error(`fleet-proof: no recorded answer for ${u.host}, and --live is off`); }
    state.siteRequests += 1;
    return realFetch(input, init);
  };
  const unix = (ms) => Math.floor((now.getTime() + ms) / 1000);
  const price = { unit_amount: 15000, recurring: { interval: 'month', interval_count: 1 } };
  const stripe = async (method, p) => {
    state.stripeCalls += 1;
    if (method !== 'GET') throw new Error('stand-in Stripe: the checks only ever read');
    if (p.includes('sub_standin_paying')) {
      return state.payingFailing
        ? { id: 'sub_standin_paying', status: 'past_due', current_period_end: unix(12 * DAY), items: { data: [{ price }] }, latest_invoice: { id: 'in_standin_p1', status: 'open', amount_due: 15000, attempt_count: 2, next_payment_attempt: unix(3 * DAY) } }
        : { id: 'sub_standin_paying', status: 'active', current_period_end: unix(12 * DAY), items: { data: [{ price }] }, latest_invoice: { id: 'in_standin_p1', status: 'paid', amount_paid: 15000 } };
    }
    throw Object.assign(new Error('No such subscription'), { status: 404 });
  };
  // The certificate date is read off the site's own connection; on recorded answers it is recorded too.
  const deps = (extraEnv = {}) => ({ stripe, traceWaitMs: 0, ...(live ? {} : { sslExpiry: async () => iso(26 * DAY) }), env: { ...process.env, STRIPE_SECRET_KEY: 'stand-in', ...extraEnv } });
  return { fake, state, deps, now, iso, payingStandIn };
}

// The whole proof. Returns the facts; printing is separate.
// The run moves time forward by hand (an hour later, six hours later). The run log stamps each row
// with the clock, so the clock is moved with it: otherwise a check that ran "an hour later" is
// stamped with the real time and looks due again whenever a check's hour falls in between, and the
// result would depend on the time of day the proof is run.
async function runAll({ now = new Date(), live = false } = {}) {
  const RealDate = Date;
  const base = now.getTime() - RealDate.now();
  const clock = { shift: 0 };
  globalThis.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + base + clock.shift); }
    static now() { return RealDate.now() + base + clock.shift; }
  };
  try { return await runSteps({ now: new Date(now.getTime()), live, tick: clock }); }
  finally { globalThis.Date = RealDate; }
}

async function runSteps({ now, live, tick }) {
  const { fake, state, deps, iso, payingStandIn } = setup({ now, live });
  const fleetPods = require(lib('fleet-pods.js'));
  const pods = require(lib('pods.js'));
  const roster = require(lib('fleet-roster.js'));
  const mail = require(lib('email.js'));
  const checks = [];
  const check = (name, ok, got) => checks.push({ name, ok: !!ok, got: got == null ? '' : String(got) });
  const openFlags = () => fake.rows('risk_flags').filter((f) => !f.resolved_at);
  const flag = (source) => fake.rows('risk_flags').find((f) => f.source_id === source) || null;
  const mailCount = () => state.mail.length;
  const at = (ms) => { tick.shift = ms; return new Date(now.getTime() + ms); };
  const out = { startedAt: now.toISOString(), steps: [] };

  // 1. Who is on the roster.
  const { clients } = await roster.roster();
  out.roster = clients.map((c) => ({ key: c.key, business: c.business, kind: c.kind, standIn: c.kind === 'account' }));
  const three = ['carone', 'lincoln', TEST_KEY];
  check('The roster holds Carone, Lincoln and the test business', three.every((k) => clients.some((c) => c.key === k)), clients.map((c) => c.key).join(', '));

  // 2. First tick of the scheduler: nothing has ever run, so every check is due.
  const t1 = await fleetPods.runDue({ now, deps: deps(), budgetMs: 600000 });
  const matrix = {};
  for (const r of fake.rows('pod_runs')) { if (r.scope === 'all') continue; (matrix[r.pod] = matrix[r.pod] || {})[r.scope] = { outcome: r.outcome, summary: r.summary, tier: (r.detail && r.detail.tier) || null }; }
  const clock = fake.rows('pod_runs').filter((r) => r.scope === 'all');
  out.tick1 = { ran: t1.ran, waiting: t1.waiting, matrix, ms: Object.fromEntries(clock.map((r) => [r.pod, r.detail && r.detail.ms])) };
  check('First tick: all nine checks ran', t1.ran.length === fleetPods.PODS.length && !t1.waiting.length, `${t1.ran.length} ran, ${t1.waiting.length} waiting`);
  check('Each check wrote its clock row to the run log', clock.length === fleetPods.PODS.length, `${clock.length} rows`);
  for (const p of fleetPods.PODS) {
    const applies = clients.filter((c) => !p.applies(c)).map((c) => c.key);
    const logged = Object.keys(matrix[p.key] || {});
    check(`${p.name}: one run-log row for each client it applies to`, applies.every((k) => logged.includes(k)) && logged.length === applies.length, `${logged.length} of ${applies.length}`);
  }
  check('No check broke (outcome "failed") on the first tick', !fake.rows('pod_runs').some((r) => r.outcome === 'failed'), fake.rows('pod_runs').filter((r) => r.outcome === 'failed').map((r) => `${r.pod}/${r.scope}: ${r.summary}`).join(' | '));
  out.afterTick1 = { queue: openFlags().map((f) => ({ title: f.title, tier: f.tier, source: f.source_id })), mail: state.mail.map((m) => m.subject) };
  const mailAfterTick1 = mailCount();

  // 3. An hour later (the next tick) the site check is not due again; six hours later it is.
  // What should run at each tick is worked out here, apart from the scheduler: the site check once
  // six hours have passed, plus any daily or Monday check whose hour fell since the first tick.
  const dueBy = (ms) => {
    const until = now.getTime() + ms;
    const hourPassed = (hourUtc, dow) => {
      for (let t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc)).getTime(); t <= until; t += DAY) {
        if (t > now.getTime() && (dow == null || new Date(t).getUTCDay() === dow)) return true;
      }
      return false;
    };
    return fleetPods.PODS.filter((p) => (p.every.hours ? p.every.hours * 3600000 <= ms : p.every.weekly ? hourPassed(p.every.weekly.hourUtc, p.every.weekly.dow) : hourPassed(p.every.hourUtc, null))).map((p) => p.key);
  };
  const t2 = await fleetPods.runDue({ now: at(3600000), deps: deps(), budgetMs: 600000 });
  check('Second tick, an hour later: the site check is not due again, and nothing runs that isn\'t due', JSON.stringify(t2.ran.map((r) => r.pod)) === JSON.stringify(dueBy(3600000)) && !t2.ran.some((r) => r.pod === 'site.health') && t2.waiting.length === 0, JSON.stringify(t2.ran.map((r) => r.pod)));
  const t3 = await fleetPods.runDue({ now: at(6 * 3600000 + 5 * 60000), deps: deps(), budgetMs: 600000 });
  const expected = dueBy(6 * 3600000 + 5 * 60000).filter((k) => !t2.ran.some((r) => r.pod === k) || k === 'site.health');
  check('Six hours later: the site check is due, with only the checks whose hour has come', JSON.stringify(t3.ran.map((r) => r.pod)) === JSON.stringify(expected) && expected.includes('site.health') && expected.length < fleetPods.PODS.length, `ran ${t3.ran.map((r) => r.pod).join(', ')}`);
  out.ticks = { second: t2.ran.map((r) => r.pod), third: t3.ran.map((r) => r.pod) };

  // 4. Simulated failure A: the Drill button, on the test business.
  let before = mailCount();
  const marksBefore = fake.rows('pod_runs').filter((r) => r.pod === 'form.test' && r.scope === 'all').length;
  const drill = await fleetPods.runPod('form.test', { clients, simulate: TEST_KEY, actor: 'local run', now: at(7 * 3600000), deps: deps() });
  const drillFlag = flag(`pod:form.test:${TEST_KEY}:drill`);
  const drillMail = state.mail.slice(before);
  out.drill = { result: drill.results.find((x) => x.client === TEST_KEY), flag: drillFlag && { title: drillFlag.title, tier: drillFlag.tier }, mail: drillMail.map((m) => ({ subject: m.subject, to: m.to, from: m.from })) };
  check('Drill: one item in the exception queue, marked [Drill], tier Now', drillFlag && !drillFlag.resolved_at && /^\[Drill\]/.test(drillFlag.title) && drillFlag.tier === 'now', drillFlag && `${drillFlag.title} (${drillFlag.tier})`);
  check('Drill: one alert email, marked [Drill], to the studio inbox only', drillMail.length === 1 && /^\[Drill\]/.test(drillMail[0].subject) && [].concat(drillMail[0].to).every((a) => String(a).toLowerCase() === String(mail.OWNER).toLowerCase()), drillMail.map((m) => m.subject).join(' | '));
  check('Drill: the check itself was not run and the clock did not move', fake.rows('pod_runs').filter((r) => r.pod === 'form.test' && r.scope === 'all').length === marksBefore && fake.rows('pod_runs').some((r) => r.pod === 'form.test' && r.detail && r.detail.drill));

  // 5. Simulated failure B: Carone's website answers 503 for one run, then comes back.
  const caroneBefore = (matrix['site.health'] || {}).carone;
  state.outage = 'caronecarellc.com';
  before = mailCount();
  const down = await fleetPods.runPod('site.health', { clients, only: 'carone', actor: 'local run', now: at(8 * 3600000), deps: { ...deps(), retryMs: 0 } });
  state.outage = null;
  const downFlag = flag('pod:site.health:carone');
  const downMail = state.mail.slice(before);
  const downRes = down.results.find((x) => x.client === 'carone');
  check('Simulated outage: the site check reports a problem, tier Now', downRes && downRes.outcome === 'problem' && downRes.tier === 'now', downRes && `${downRes.outcome}/${downRes.tier}: ${downRes.summary}`);
  check('Simulated outage: one open item in the exception queue for Carone', downFlag && !downFlag.resolved_at && downFlag.business_id === IDS.carone, downFlag && downFlag.title);
  check('Simulated outage: the studio inbox was emailed at once', downMail.length === 1 && [].concat(downMail[0].to).every((a) => String(a).toLowerCase() === String(mail.OWNER).toLowerCase()), downMail.map((m) => m.subject).join(' | '));
  before = mailCount();
  const again = await fleetPods.runPod('site.health', { clients, only: 'carone', actor: 'local run', now: at(8 * 3600000 + 60000), deps: { ...deps(), retryMs: 0 } });
  check('Same outage seen again: no second item and no second email', fake.rows('risk_flags').filter((f) => f.source_id === 'pod:site.health:carone').length === 1 && mailCount() === before, `${mailCount() - before} new emails`);
  const back = again.results.find((x) => x.client === 'carone');
  const backFlag = flag('pod:site.health:carone');
  out.outage = { before: caroneBefore, down: downRes && { outcome: downRes.outcome, tier: downRes.tier, summary: downRes.summary }, mail: downMail.map((m) => m.subject), back: back && { outcome: back.outcome, summary: back.summary }, closed: !!(backFlag && backFlag.resolved_at), closedBy: backFlag && backFlag.resolved_by };
  if (back && back.outcome === 'ok') check('Site answers again: the check closes its own item', backFlag && backFlag.resolved_at, backFlag && backFlag.resolved_by);
  else check('Site answers again: the outage is gone from the result', back && !/503/.test(back.summary), back && back.summary);

  // 6. Free accounts and money. Carone and Lincoln are free accounts: the billing check does not run
  //    for them, nothing about them is asked of Stripe, and they are not revenue.
  const fleetView = require(lib('fleet-view.js'));
  const billLog = fake.rows('pod_runs').filter((r) => r.pod === 'billing.status').map((r) => r.client_key || r.client);
  const freeTwo = clients.filter((c) => ['carone', 'lincoln'].includes(c.key));
  check('Carone and Lincoln are free accounts: the billing check does not apply to them', freeTwo.length === 2 && freeTwo.every((c) => c.accountType === 'comp' && /free account/i.test(String(require(lib('pods/billing-status.js')).applies(c)))) && !billLog.includes('carone') && !billLog.includes('lincoln'), freeTwo.map((c) => `${c.key}: ${c.accountType}`).join(', '));
  let over = null;
  try { over = await fleetView.overview({ db: require(lib('supabase.js')).db, now: at(8 * 3600000) }); } catch (e) { over = { error: e.message }; }
  const books = over && over.books, counts = over && over.counts;
  check('The books: 2 clients on a plan, both free, 0 paying, $0 a month (a real zero, shown as $0)', counts && counts.onPlan === 2 && counts.paying === 0 && counts.comp === 2 && books && books.cents === 0, counts ? `${counts.onPlan} on a plan, ${counts.comp} free, ${counts.paying} paying, ${books ? books.cents : '?'} cents a month` : (over && over.error));
  out.money = { onPlan: counts && counts.onPlan, free: counts && counts.comp, paying: counts && counts.paying, monthCents: books && books.cents };

  //    Simulated failure C: a made-up paying account (there is no real one yet) whose payment the
  //    stand-in Stripe says failed, then says was paid. The account is removed again afterwards.
  fake.rows('profiles').push(payingStandIn());
  const withPaying = (await roster.roster({ db: require(lib('supabase.js')).db })).clients;
  state.payingFailing = true;
  before = mailCount();
  const bill = await fleetPods.runPod('billing.status', { clients: withPaying, only: IDS.paying, actor: 'local run', now: at(9 * 3600000), deps: deps() });
  const billRes = bill.results.find((x) => x.client === IDS.paying);
  const payFlag = fake.rows('risk_flags').find((f) => f.kind === 'payment_failed' && f.source_id === 'in_standin_p1') || null;
  const payMail = state.mail.slice(before);
  check('Failed payment (made-up paying account, stand-in Stripe): one payment_failed item, tier Now', payFlag && !payFlag.resolved_at && payFlag.tier === 'now', payFlag && payFlag.title);
  check('Failed payment: the studio inbox was emailed at once, and no client was', payMail.length === 1 && [].concat(payMail[0].to).every((a) => String(a).toLowerCase() === String(mail.OWNER).toLowerCase()), payMail.map((m) => m.subject).join(' | '));
  state.payingFailing = false;
  await fleetPods.runPod('billing.status', { clients: withPaying, only: IDS.paying, actor: 'local run', now: at(9 * 3600000 + 60000), deps: deps() });
  const paid = fake.rows('risk_flags').find((f) => f.kind === 'payment_failed' && f.source_id === 'in_standin_p1');
  check('Stripe says paid: the failed-payment item closes itself', paid && paid.resolved_at, paid && paid.resolved_by);
  check('The billing check only ever read from Stripe', state.stripeCalls > 0, `${state.stripeCalls} reads, 0 writes (the stand-in refuses anything but a read)`);
  out.payment = { result: billRes && { outcome: billRes.outcome, tier: billRes.tier, summary: billRes.summary }, mail: payMail.map((m) => m.subject), closed: !!(paid && paid.resolved_at) };
  //    Take the made-up account and everything written about it out again, so what is left names
  //    only the real roster.
  const gone = (r) => [r.business_id, r.client_key, r.client, r.profile_id].includes(IDS.paying) || /Made-up paying account/.test(String(r.title || '') + String(r.detail || '') + String(r.summary || ''));
  for (const t of ['profiles', 'risk_flags', 'pod_runs', 'audit_log']) { const rows = fake.rows(t); for (let k = rows.length - 1; k >= 0; k -= 1) if (rows[k].id === IDS.paying || gone(rows[k])) rows.splice(k, 1); }
  check('The made-up paying account is gone again: the roster names only real businesses', !(await roster.roster({ db: require(lib('supabase.js')).db })).clients.some((c) => c.profileId === IDS.paying), '');

  // 7. The stop switch: stop one check for one client, with no deploy.
  await pods.setSwitch('lead.record', 'lincoln', true, { by: 'local run', reason: 'proof run' });
  const stopped = await fleetPods.runPod('lead.record', { clients, actor: 'local run', now: at(10 * 3600000), deps: deps() });
  const sl = stopped.results.find((x) => x.client === 'lincoln'), sc = stopped.results.find((x) => x.client === 'carone');
  check('Stop switch: the stopped client is logged "stopped" and not checked', sl && sl.outcome === 'stopped' && fake.rows('pod_runs').some((r) => r.pod === 'lead.record' && r.scope === 'lincoln' && r.outcome === 'stopped'), sl && sl.summary);
  check('Stop switch: every other client is still checked', sc && sc.outcome !== 'stopped', sc && sc.outcome);
  await pods.setSwitch('lead.record', 'lincoln', false, { by: 'local run' });
  const resumed = await fleetPods.runPod('lead.record', { clients, only: 'lincoln', actor: 'local run', now: at(10 * 3600000 + 60000), deps: deps() });
  check('Resumed: the check runs for them again', resumed.results[0] && resumed.results[0].outcome !== 'stopped', resumed.results[0] && resumed.results[0].outcome);
  out.stop = { stopped: sl && sl.summary, others: sc && sc.outcome, resumed: resumed.results[0] && resumed.results[0].outcome };

  // 8. Google reviews, with Google answered here: two made-up reviews on a made-up connection.
  fake.rows('google_connections').push({ business_id: IDS.carone, gbp_account_id: 'accounts/standin', gbp_location_id: 'locations/standin', gbp_status: 'connected', ga4_status: 'not_connected' });
  const withGoogle = (await roster.roster()).clients;
  state.reviews = { averageRating: 4.5, totalReviewCount: 2, reviews: [
    { reviewId: 'standin-1', starRating: 'FIVE', comment: 'Stand-in review text for this run.', reviewer: { displayName: 'Stand-in Reviewer A' }, createTime: iso(-2 * DAY) },
    { reviewId: 'standin-2', starRating: 'TWO', comment: 'Stand-in low review for this run.', reviewer: { displayName: 'Stand-in Reviewer B' }, createTime: iso(-1 * DAY) },
  ] };
  before = mailCount();
  const g = { GOOGLE_OAUTH_CLIENT_ID: 'stand-in', GOOGLE_OAUTH_CLIENT_SECRET: 'stand-in', GOOGLE_OAUTH_REFRESH_TOKEN: 'stand-in' };
  const rev = await fleetPods.runPod('gbp.reviews', { clients: withGoogle, only: 'carone', actor: 'local run', now: at(11 * 3600000), deps: deps(g) });
  const drafts = fake.rows('gbp_reviews');
  const revMail = state.mail.slice(before);
  check('Google reviews (stand-in Google): both reviews stored, each with a drafted reply', drafts.length === 2 && drafts.every((d) => d.draft_status === 'drafted' && d.draft), drafts.map((d) => `${d.stars}★ ${d.draft_status}`).join(', '));
  check('Google reviews: nothing was posted (no draft is approved or posted)', drafts.every((d) => !['approved', 'posted'].includes(d.draft_status)));
  check('Google reviews: the 2-star review is tier Now and emailed; the 5-star is tier Today and not', revMail.length === 1 && (flag(`review:${IDS.carone}:standin-2`) || {}).tier === 'now' && (flag(`review:${IDS.carone}:standin-1`) || {}).tier === 'today', revMail.map((m) => m.subject).join(' | '));
  out.reviews = { result: rev.results[0] && rev.results[0].summary, drafts: drafts.map((d) => ({ stars: d.stars, draft: d.draft })), mail: revMail.map((m) => m.subject) };

  // 9. Where everything stands at the end.
  const board = await require(lib('vulns.js')).board();
  out.end = {
    queue: openFlags().map((f) => ({ title: f.title, tier: f.tier || 'today', kind: f.kind, source: f.source_id })),
    mail: state.mail.map((m, i) => ({ n: i + 1, subject: m.subject, to: [].concat(m.to), from: m.from, afterFirstTick: i >= mailAfterTick1 })),
    runLog: fake.rows('pod_runs').reduce((a, r) => { a[r.outcome] = (a[r.outcome] || 0) + 1; return a; }, {}),
    runLogRows: fake.rows('pod_runs').length,
    board: board.open.map((v) => ({ severity: v.severity, scope: v.scope, title: v.title })),
    audit: fake.rows('audit_log').reduce((a, r) => { a[r.kind] = (a[r.kind] || 0) + 1; return a; }, {}),
    hosts: state.hosts, live: state.live, siteRequests: state.siteRequests,
    leadsStored: fake.rows('leads').map((l) => ({ form: l.form_name, as: l.classification })),
  };
  const studio = String(mail.OWNER).toLowerCase();
  check('Every email in this run was addressed to the studio inbox and to nobody else', state.mail.every((m) => [].concat(m.to, m.cc || [], m.bcc || []).every((a) => String(a).toLowerCase().includes(studio))), `${state.mail.length} emails`);
  check('Every test submission was stored as a test, never as a lead', fake.rows('leads').every((l) => l.classification === 'test'), fake.rows('leads').map((l) => l.classification).join(', ') || 'none stored');
  out.checks = checks;
  out.passed = checks.every((c) => c.ok);
  return { out, fake, state };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const quiet = console.log, quietErr = console.error;
  if (!args.has('--verbose')) { console.log = () => {}; console.error = () => {}; }
  let r;
  try { r = await runAll({ live: args.has('--live') }); } finally { console.log = quiet; console.error = quietErr; }
  const { out } = r;
  if (args.has('--json')) { console.log(JSON.stringify(out, null, 2)); if (!out.passed) process.exitCode = 1; return; }
  const studio = String(require(lib('email.js')).OWNER);
  const mask = (s) => String(s == null ? '' : s).replace(/[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, (m) => (m.toLowerCase() === studio.toLowerCase() ? 'the studio inbox' : `${m.split('@')[0].slice(0, 2)}…@${m.split('@')[1]}`));
  const P = require(lib('fleet-pods.js')).PODS;
  console.log(`Fleet proof, local run, ${out.startedAt}`);
  console.log('Real: the scheduler, the nine checks, the queue, the alert emails\' text, the stop switch and the board.');
  console.log(out.end.live ? `Live: the three websites were asked for real (${out.end.siteRequests} requests).` : 'Recorded: the three websites. Nothing was asked of them; the answers are the ones they gave on Dec 14, 2026 (--live asks them for real).');
  console.log('Stand-in: the database, the mail service (nothing was sent), Stripe, Google, and the ACCOUNT rows for Carone and Lincoln (free accounts, as the owner set them up; the plan is assumed).');
  console.log('\nRoster');
  for (const c of out.roster) console.log(`  ${c.key.padEnd(24)} ${c.business}  [${c.kind}${c.standIn ? ', stand-in account row, free account' : ''}]`);
  console.log('\nFirst scheduler tick: every check, every client');
  for (const p of P) {
    console.log(`  ${p.name} (${p.schedule.toLowerCase()}; ${out.tick1.ms[p.key]} ms)`);
    for (const [k, v] of Object.entries(out.tick1.matrix[p.key] || {})) console.log(`      ${k.padEnd(24)} ${String(v.outcome).padEnd(8)}${v.tier ? ` [${v.tier}]` : ''} ${mask(v.summary)}`);
    if (!out.tick1.matrix[p.key]) console.log('      applies to nobody on this roster');
  }
  console.log(`\n  In the queue after the first tick: ${out.afterTick1.queue.length ? out.afterTick1.queue.map((q) => `[${q.tier || 'today'}] ${mask(q.title)}`).join('; ') : 'nothing'}`);
  console.log(`  Emails after the first tick: ${out.afterTick1.mail.length ? out.afterTick1.mail.map((s) => `"${mask(s)}"`).join('; ') : 'none'}`);
  console.log(`\nSecond tick (+1 h) ran: ${out.ticks.second.join(', ') || 'nothing'}.  Third tick (+6 h) ran: ${out.ticks.third.join(', ') || 'nothing'}.`);
  console.log('\nSimulated failure A, the Drill button (form test, test business)');
  console.log(`  queue: ${out.drill.flag ? `[${out.drill.flag.tier}] ${mask(out.drill.flag.title)}` : 'NOTHING'}`);
  out.drill.mail.forEach((m) => console.log(`  email: "${mask(m.subject)}" to ${mask([].concat(m.to).join(', '))}`));
  console.log('\nSimulated failure B, Carone\'s website answering 503 for one run');
  console.log(`  down:  ${out.outage.down ? `${out.outage.down.outcome} [${out.outage.down.tier}] ${mask(out.outage.down.summary)}` : 'no result'}`);
  out.outage.mail.forEach((s) => console.log(`  email: "${mask(s)}"`));
  console.log(`  back:  ${out.outage.back ? `${out.outage.back.outcome} ${mask(out.outage.back.summary)}` : 'no result'}  (queue item ${out.outage.closed ? `closed by ${mask(out.outage.closedBy)}` : 'still open'})`);
  console.log('\nMoney');
  console.log(`  ${out.money.onPlan} on a plan, ${out.money.free} of them free, ${out.money.paying} paying: $${((out.money.monthCents || 0) / 100).toFixed(0)} a month. The billing check does not run for a free account.`);
  console.log('\nSimulated failure C, a failed payment (a made-up paying account, because there is no paying client yet; removed again afterwards)');
  console.log(`  ${out.payment.result ? `${out.payment.result.outcome} [${out.payment.result.tier}] ${mask(out.payment.result.summary)}` : 'no result'}`);
  out.payment.mail.forEach((s) => console.log(`  email: "${mask(s)}"`));
  console.log(`  after the stand-in says paid: item ${out.payment.closed ? 'closed' : 'STILL OPEN'}`);
  console.log('\nStop switch (lead storage, Lincoln)');
  console.log(`  stopped: ${mask(out.stop.stopped)}   others: ${out.stop.others}   after resume: ${out.stop.resumed}`);
  console.log('\nGoogle reviews with Google answered here (two made-up reviews)');
  console.log(`  ${mask(out.reviews.result)}`);
  out.reviews.drafts.forEach((d) => console.log(`  ${d.stars}★ draft: "${mask(d.draft)}"`));
  console.log('\nAt the end');
  console.log(`  Exception queue (${out.end.queue.length}): ${out.end.queue.map((q) => `[${q.tier}] ${mask(q.title)}`).join('; ') || 'empty'}`);
  console.log(`  Emails written (${out.end.mail.length}), none sent: ${out.end.mail.map((m) => `"${mask(m.subject)}"`).join('; ')}`);
  console.log(`  Run log: ${out.end.runLogRows} rows (${Object.entries(out.end.runLog).map(([k, v]) => `${v} ${k}`).join(', ')})`);
  console.log(`  Vulnerability board (${out.end.board.length} open, found by the real scan, of ${out.end.live ? 'the live sites' : 'the recorded answers'} and of this machine's empty settings):`);
  out.end.board.forEach((v) => console.log(`      ${String(v.severity).padEnd(7)} ${String(v.scope).padEnd(14)} ${mask(v.title)}`));
  console.log(`  Audit rows: ${Object.entries(out.end.audit).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`  Hosts the checks asked: ${Object.entries(out.end.hosts).map(([h, n]) => `${h} ${n}×${['api.resend.com', 'oauth2.googleapis.com', 'mybusiness.googleapis.com'].includes(h) ? ' (answered here)' : !out.end.live ? ' (recorded)' : ''}`).join(', ')}`);
  console.log('\nChecks');
  for (const c of out.checks) console.log(`  ${c.ok ? 'pass' : 'FAIL'}  ${c.name}${c.got ? `  [${mask(c.got).slice(0, 220)}]` : ''}`);
  const bad = out.checks.filter((c) => !c.ok).length;
  console.log(`\n${out.checks.length - bad} of ${out.checks.length} checks passed.`);
  if (bad) process.exitCode = 1;
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { setup, runAll, IDS, TEST_KEY };
