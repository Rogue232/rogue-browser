// What each Fleet screen shows, put together on the server from the database, Stripe and the run log.
// Nothing here is typed in or made up: a number that can't be read is null and named, never a zero.
const sb = require('./supabase');
const fleet = require('./fleet');
const pods = require('./pods');
const vulns = require('./vulns');
const tiers = require('./tiers');
const roster = require('./fleet-roster');
const fleetPods = require('./fleet-pods');
const money = require('./fleet-money');
const riverLib = require('./fleet-river');
const P = require('../../portal/lib/plan-core.js');

const enc = encodeURIComponent;
const DAY = 86400000;
const read = async (db, path) => { try { return { ok: true, rows: (await db('GET', path)) || [] }; } catch (e) { return { ok: false, rows: [] }; } };

// The strip on every Fleet screen: Fleet Pause, and what is open on the vulnerability board.
async function head({ db = sb.db, admin } = {}) {
  let pause;
  try { const s = await fleet.pauseState(); pause = { readable: true, paused: !!s.paused, by: s.paused ? (s.paused_by || null) : null, at: s.paused ? (s.paused_at || null) : null, reason: s.paused ? (s.paused_reason || null) : null }; }
  catch (e) { pause = { readable: false, paused: null }; }
  return { pause, canResume: !!(admin && fleet.isOwner(admin)), vulns: await vulns.counts({ db }), severityWords: vulns.SEV_WORDS };
}

// The latest real run of every pod, per client. { [pod]: { all: row, clients: { key: row } } }
async function latestRuns(db) {
  const r = await read(db, 'pod_runs?select=id,pod,scope,started_at,finished_at,outcome,summary,detail&order=started_at.desc&limit=1500');
  const out = {};
  for (const row of r.rows) {
    if (row.detail && row.detail.drill) continue;
    const p = (out[row.pod] = out[row.pod] || { all: null, clients: {} });
    if (row.scope === 'all') { if (!p.all) p.all = row; } else if (!p.clients[row.scope]) p.clients[row.scope] = row;
  }
  return { readable: r.ok, by: out };
}

const HEALTH_WORDS = { ok: 'Running', problem: 'Found a problem', failed: 'Broken', dark: 'Not connected yet', stopped: 'Stopped', never: 'Hasn\'t run yet', skipped: 'Nothing to do' };
// One pod's state across the clients it applies to.
function podState(pod, clients, runs, switches, now) {
  const mine = (runs.by[pod.key] || { all: null, clients: {} });
  const per = clients.map((c) => {
    const why = pod.applies(c);
    const run = mine.clients[c.key] || null;
    const stopped = !!(switches && switches.ok && (switches.all || switches.scopes[c.key]));
    return { key: c.key, business: c.business, kind: c.kind, applies: !why, why: why || null, stopped,
      outcome: why ? 'na' : stopped ? 'stopped' : run ? run.outcome : 'never', tier: run && run.outcome === 'problem' ? ((run.detail && run.detail.tier) || 'today') : null,
      summary: why || (run ? run.summary : null), at: run ? run.started_at : null };
  });
  const live = per.filter((x) => x.applies);
  const has = (o) => live.some((x) => x.outcome === o);
  const state = !live.length ? 'na' : switches && switches.ok && switches.all ? 'stopped' : has('failed') ? 'failed' : has('problem') ? 'problem' : has('ok') ? 'ok' : has('stopped') ? 'stopped' : has('dark') ? 'dark' : has('never') ? 'never' : 'skipped';
  const lastAt = mine.all ? mine.all.started_at : null;
  return {
    key: pod.key, name: pod.name, does: pod.does, watching: pod.watching, schedule: pod.schedule, thresholds: pod.thresholds || null,
    state, stateWords: HEALTH_WORDS[state] || 'Not applicable', lastAt, lastSummary: mine.all ? mine.all.summary : null,
    next: lastAt ? fleetPods.nextRun(pod, lastAt, now) : null, dueNow: fleetPods.isDue(pod, lastAt, now),
    clients: per, counts: { applies: live.length, ok: live.filter((x) => x.outcome === 'ok').length, problem: live.filter((x) => x.outcome === 'problem').length, failed: live.filter((x) => x.outcome === 'failed').length, dark: live.filter((x) => x.outcome === 'dark').length, never: live.filter((x) => x.outcome === 'never').length, stopped: live.filter((x) => x.outcome === 'stopped').length },
    stop: switches && switches.ok ? { readable: true, all: switches.scopes.all ? { by: switches.scopes.all.by_email || null, at: switches.scopes.all.at || null, reason: switches.scopes.all.reason || null } : null, scopes: Object.values(switches.scopes).filter((r) => r.scope !== 'all').map((r) => ({ scope: r.scope, by: r.by_email || null, at: r.at || null, reason: r.reason || null })) } : { readable: false, all: null, scopes: [] },
  };
}

async function allSwitches(db) {
  const r = await read(db, 'pod_switches?select=*&limit=1000');
  const by = {};
  for (const row of r.rows) { const s = (by[row.pod] = by[row.pod] || { ok: true, all: false, scopes: {} }); if (row.stopped) { s.scopes[row.scope] = row; if (row.scope === 'all') s.all = true; } }
  return { readable: r.ok, of: (pod) => (r.ok ? (by[pod] || { ok: true, all: false, scopes: {} }) : { ok: false, all: false, scopes: {} }) };
}

async function podStates(db, clients, now) {
  const [runs, sw] = await Promise.all([latestRuns(db), allSwitches(db)]);
  return { runsReadable: runs.readable, switchesReadable: sw.readable, pods: fleetPods.PODS.map((p) => podState(p, clients, runs, sw.of(p.key), now)) };
}

// The queue, with a tier on every item. `items` come from admin-console's overview.
function queueSummary(items) {
  const count = { now: 0, today: 0, digest: 0 };
  for (const i of items) count[i.tier || 'today'] += 1;
  return { total: items.length, ...count };
}

// Fleet → Overview.
async function overview({ db = sb.db, now = new Date(), env = process.env, admin, queue = [], stripe } = {}) {
  const { clients, unavailable } = await roster.roster({ db });
  const accounts = clients.filter((c) => c.kind === 'account');
  const real = accounts.filter((c) => !c.test);
  const onPlan = real.filter((c) => P.isActive(c.profile));
  const paying = onPlan.filter((c) => c.accountType !== 'comp');
  const mix = {};
  for (const c of onPlan) { const m = (mix[c.plan] = mix[c.plan] || { plan: c.plan, name: c.planName, count: 0, cents: 0 }); m.count += 1; if (c.accountType !== 'comp') m.cents += c.rateCents || 0; }
  const [states, m, h, recent] = await Promise.all([
    podStates(db, clients, now),
    money.summary({ accounts, env, now, stripe }),
    head({ db, admin }),
    riverLib.river({ db, limit: 8, names: Object.fromEntries(accounts.map((c) => [c.profileId, c.business])) }),
  ]);
  const anyRun = states.pods.some((p) => p.lastAt);
  const red = states.pods.some((p) => p.state === 'failed') || queue.some((q) => q.tier === 'now');
  const amber = states.pods.some((p) => p.state === 'problem' || p.state === 'stopped') || queue.length > 0;
  const health = !states.runsReadable ? { key: 'unknown', words: 'The run log can\'t be read yet', why: 'Run supabase/migration-finish-dec13.sql, then the checks start logging.' }
    : !anyRun ? { key: 'unknown', words: 'No check has run yet', why: 'The checks start on the first schedule tick after the deploy.' }
    : red ? { key: 'red', words: 'Needs you now', why: 'Something is down, failing or broken. It is in the exception queue.' }
    : amber ? { key: 'amber', words: 'Something to look at', why: 'Nothing is down. There are items waiting in the exception queue or a check is stopped.' }
    : { key: 'green', words: 'All clear', why: 'Every check that can run passed its last run, and the exception queue is empty.' };
  return {
    head: h, unavailable,
    counts: {
      clients: real.length, onPlan: onPlan.length, paying: paying.length, comp: onPlan.length - paying.length,
      sites: clients.filter((c) => c.site && !c.house).length, sitesNoAccount: clients.filter((c) => c.kind === 'site').length, testEntries: clients.filter((c) => c.test).length,
    },
    books: { cents: paying.reduce((s, c) => s + (c.rateCents || 0), 0), plans: paying.length },
    money: m.connected ? { connected: true, mrrCents: m.mrrCents, payingCount: m.payingCount, trialing: m.trialing, livemode: m.livemode, asOf: m.asOf } : { connected: false, reason: m.reason },
    planMix: Object.values(mix).sort((a, b) => b.count - a.count),
    health, pods: states.pods.map((p) => ({ key: p.key, name: p.name, state: p.state, stateWords: p.stateWords, schedule: p.schedule, lastAt: p.lastAt, next: p.next, dueNow: p.dueNow, counts: p.counts, stopped: !!(p.stop.all) })),
    queue: { ...queueSummary(queue), first: queue.slice().sort((a, b) => tiers.TIERS.indexOf(a.tier) - tiers.TIERS.indexOf(b.tier) || String(a.since || '').localeCompare(String(b.since || ''))).slice(0, 5).map((q) => ({ id: q.id, title: q.title, business: q.business, since: q.since, tier: q.tier })) },
    activity: recent,
  };
}

// Fleet → Clients.
async function clientsList({ db = sb.db, now = new Date(), admin, queue = [] } = {}) {
  const { clients, unavailable } = await roster.roster({ db });
  const [states, h] = await Promise.all([podStates(db, clients, now), head({ db, admin })]);
  const open = {};
  for (const q of queue) if (q.businessId) open[q.businessId] = (open[q.businessId] || 0) + 1;
  return {
    head: h, unavailable,
    clients: clients.map((c) => {
      const mine = states.pods.map((p) => ({ pod: p.key, name: p.name, ...p.clients.find((x) => x.key === c.key) })).filter((x) => x.applies);
      const worst = ['failed', 'problem', 'stopped', 'never', 'dark', 'ok'].find((o) => mine.some((x) => x.outcome === o)) || 'na';
      return { ...roster.publicView(c), pods: { total: mine.length, ok: mine.filter((x) => x.outcome === 'ok').length, problem: mine.filter((x) => x.outcome === 'problem' || x.outcome === 'failed').length, dark: mine.filter((x) => x.outcome === 'dark').length, never: mine.filter((x) => x.outcome === 'never').length, worst }, exceptions: c.profileId ? (open[c.profileId] || 0) : 0 };
    }),
  };
}

const money$ = (c) => (c == null ? null : c);
// Fleet → Clients → one dossier.
async function dossier(key, { db = sb.db, now = new Date(), admin, queue = [] } = {}) {
  const { clients } = await roster.roster({ db });
  const c = roster.find(clients, key);
  if (!c) return null;
  const [states, h, trail] = await Promise.all([
    podStates(db, [c], now), head({ db, admin }),
    c.profileId ? riverLib.river({ db, limit: 40, client: c.profileId, names: { [c.profileId]: c.business } }) : Promise.resolve({ rows: [], older: null, unavailable: false }),
  ]);
  const view = roster.publicView(c);
  const none = c.kind === 'account' ? null : (c.kind === 'house' ? 'Sunstead\'s own website: it isn\'t a client.' : c.kind === 'test' ? 'The test business. It exists only as a form; it has no account, website or plan.' : 'No account yet. This is a website Sunstead runs; the owner hasn\'t been set up with an account.');
  // The five fields that are never edited from here. Where each one changes, and that the change is logged.
  const locked = [
    { key: 'email', label: 'Contact email', value: c.email, where: 'Changed only by the client, in their portal → Account, after "Confirm it\'s you".' },
    { key: 'phone', label: 'Phone', value: c.phone, where: 'Changed by the client in their portal → Account.' },
    { key: 'price', label: 'Quoted price', value: c.kind === 'account' ? { buildFeeCents: money$(c.buildFeeCents), build: c.build, rateCents: money$(c.rateCents), interval: c.billingInterval || (c.rateCents != null ? 'month' : null), free: c.accountType === 'comp' } : null, where: c.accountType === 'comp' ? 'A free account: the plan was given through Owner view → Clients → Add a complimentary client. Nothing is charged and it is never counted as revenue.' : 'The build fee is what Stripe charged. The monthly rate is locked on the account when the plan starts.' },
    { key: 'domain', label: 'Domain', value: c.domain, where: 'Set on the client\'s page (Owner view → Clients). The domain is always registered in the client\'s name.' },
    { key: 'plan', label: 'Plan', value: c.kind === 'account' ? { plan: c.plan, name: c.planName, status: c.planStatus, accountType: c.accountType } : null, where: 'Changed only through Owner view → client → Plan, which asks first and writes the change to the log.' },
  ];
  return {
    head: h, client: view, note: none, locked,
    contacts: c.kind === 'account' ? [{ role: 'Account owner', name: c.ownerFirstName || null, email: c.email }] : [],
    contactsNote: 'Only the account owner can act for a client. There is no list of other authorised contacts yet; anyone else is checked with the owner first.',
    pods: states.pods.map((p) => ({ ...p.clients[0], key: p.key, name: p.name, schedule: p.schedule })),
    exceptions: queue.filter((q) => c.profileId && q.businessId === c.profileId).map((q) => ({ id: q.id, title: q.title, since: q.since, tier: q.tier, label: q.label })),
    history: trail,
  };
}

// Fleet → Pods, and one pod's page.
async function podsList({ db = sb.db, now = new Date(), admin } = {}) {
  const { clients } = await roster.roster({ db });
  const [states, h] = await Promise.all([podStates(db, clients, now), head({ db, admin })]);
  return { head: h, runsReadable: states.runsReadable, switchesReadable: states.switchesReadable, pods: states.pods.map(({ clients: _c, ...p }) => p) };
}
async function podPage(key, { db = sb.db, now = new Date(), admin } = {}) {
  const pod = fleetPods.byKey[key];
  if (!pod) return null;
  const { clients } = await roster.roster({ db });
  const [runs, sw, h, log] = await Promise.all([latestRuns(db), pods.switches(key, { db }), head({ db, admin }), read(db, `pod_runs?select=id,scope,started_at,finished_at,outcome,summary,detail&pod=eq.${enc(key)}&order=started_at.desc&limit=60`)]);
  const state = podState(pod, clients, runs, sw.ok ? sw : { ok: false, all: false, scopes: {} }, now);
  const names = Object.fromEntries(clients.map((c) => [c.key, c.business]));
  const out = {
    head: h, pod: state, canResume: !!(admin && fleet.isOwner(admin)), logReadable: log.ok,
    log: log.rows.map((r) => ({ id: r.id, scope: r.scope, business: r.scope === 'all' ? null : (names[r.scope] || r.scope), at: r.started_at, outcome: r.outcome, summary: r.summary, tier: (r.detail && r.detail.tier) || null, drill: !!(r.detail && r.detail.drill), actor: (r.detail && r.detail.actor) || 'schedule' })),
  };
  // Two pods have something to decide on their page.
  if (key === 'spam.check') {
    const since = new Date(now.getTime() - 30 * DAY).toISOString();
    const held = await read(db, `leads?select=id,received_at,contact_name,email,phone,service,message,class_reason,form_name,business_id&classification=eq.spam&received_at=gte.${enc(since)}&order=received_at.desc&limit=100`);
    const formClient = {}; for (const c of clients) for (const f of c.forms) formClient[f.name] = c.business;
    out.held = held.rows.filter((r) => !String(r.class_reason || '').includes(pod.CHECKED)).map((r) => ({ id: r.id, at: r.received_at, business: formClient[r.form_name] || r.form_name, form: r.form_name, name: r.contact_name, email: r.email, phone: r.phone, service: r.service, message: r.message ? String(r.message).slice(0, 600) : null, why: r.class_reason }));
    out.heldReadable = held.ok;
  }
  if (key === 'gbp.reviews') {
    const rv = await read(db, 'gbp_reviews?select=id,business_id,review_id,stars,reviewer,comment,reviewed_at,draft,draft_status,decided_at,posted_at,error&draft_status=in.(drafted,failed,approved,posted,skipped)&order=seen_at.desc&limit=60');
    const byId = Object.fromEntries(clients.filter((c) => c.profileId).map((c) => [c.profileId, c.business]));
    out.reviews = rv.rows.map((r) => ({ id: r.id, business: byId[r.business_id] || 'A client', stars: r.stars, reviewer: r.reviewer, comment: r.comment, at: r.reviewed_at, draft: r.draft, status: r.draft_status, postedAt: r.posted_at, error: r.error }));
    out.reviewsReadable = rv.ok;
  }
  return out;
}

async function boardView({ db = sb.db, admin } = {}) {
  const [b, h] = await Promise.all([vulns.board({ db }), head({ db, admin })]);
  const row = (r) => ({ id: r.id, severity: r.severity, title: r.title, exposed: r.exposed, fix: r.fix, owner: r.owner, source: r.source, scope: r.scope, status: r.status, openedAt: r.opened_at, lastScannedAt: r.last_scanned_at, lastResult: r.last_result, fixClaimedAt: r.fix_claimed_at, verifiedAt: r.verified_at, verifiedBy: r.verified_by, verifiedHow: r.verified_how });
  return { head: h, table: b.table, open: b.open.map(row), closed: b.closed.map(row), severities: vulns.SEVERITIES, severityWords: vulns.SEV_WORDS };
}

async function moneyView({ db = sb.db, now = new Date(), env = process.env, admin, stripe } = {}) {
  const { clients } = await roster.roster({ db });
  const [m, h] = await Promise.all([money.summary({ accounts: clients.filter((c) => c.kind === 'account'), env, now, stripe }), head({ db, admin })]);
  return { head: h, money: m };
}

async function riverView({ db = sb.db, admin, before, client, source } = {}) {
  const { clients } = await roster.roster({ db });
  const names = Object.fromEntries(clients.filter((c) => c.profileId).map((c) => [c.profileId, c.business]));
  const [r, h] = await Promise.all([riverLib.river({ db, limit: 50, before, client, source, names }), head({ db, admin })]);
  return { head: h, river: r, sources: Object.fromEntries(Object.entries(riverLib.SOURCES).map(([k, s]) => [k, s.label])), clients: clients.filter((c) => c.profileId).map((c) => ({ id: c.profileId, business: c.business })) };
}

module.exports = { head, overview, clientsList, dossier, podsList, podPage, boardView, moneyView, riverView, podStates, queueSummary, HEALTH_WORDS };
