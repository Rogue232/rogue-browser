// The Fleet's pods: the checks that run per client by themselves, and the one runner that gives each
// of them the same four things: a schedule, a run log, a stop switch and an alert when something is wrong.
//
//   schedule     each pod says how often (`every`); `runDue` (fleet-pods-run, once an hour) runs
//                whichever are due. The run log is the clock: a pod is due when its last run is older
//                than its schedule allows.
//   run log      pod_runs: one row per client per run (scope = the client's key) and one row for the
//                run as a whole (scope 'all').
//   stop switch  pod_switches, the same table and rule as Autopilot: any admin stops a pod (for
//                everyone or one client), only the owner resumes. Read before every run.
//   alert        a problem becomes one item in the owner's exception queue (risk_flags, source
//                `pod:<pod>:<client>`), with a tier: "now" is also emailed to the studio inbox at
//                once, "today" goes in the daily digest. The item closes itself when the next real
//                run passes; nobody has to tick it off.
//
// A drill (`simulate`) is a made-up failure: the pod's own work is not run, nothing about the client
// is touched, and the alert path runs for real, marked "[Drill]" everywhere. Drills never count
// toward a pod's health.
const sb = require('./supabase');
const pods = require('./pods');
const mail = require('./email');
const { audit } = require('./audit');
const { stripeRequest } = require('./stripe');
const { pool, plural } = require('./pods/_util');

const PODS = [
  require('./pods/site-health'),
  require('./pods/form-test'),
  require('./pods/lead-check'),
  require('./pods/google-numbers'),
  require('./pods/gbp-reviews'),
  require('./pods/spam-check'),
  require('./pods/report-monthly'),
  require('./pods/billing-status'),
  require('./pods/security-scan'),
];
// Pods that send something outward when they run (the monthly report email to a client). These don't
// run when the stop switch can't be read; the read-only ones carry on.
const OUTWARD = new Set(['report.monthly']);
const byKey = Object.fromEntries(PODS.map((p) => [p.key, p]));
const STATION = 'FLEET';
const HOUR = 3600000;
const enc = encodeURIComponent;
const clip = (v, n) => (v == null ? null : String(v).slice(0, n));
// For words a person reads: cut at a word, and say that it was cut.
const clipText = (v, n) => { if (v == null) return null; const t = String(v); if (t.length <= n) return t; const cut = t.slice(0, n - 1); return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), n - 40)).replace(/[\s,;:(]+$/, '')}…`; };
const flagSource = (pod, key, drill) => `pod:${pod}:${key}${drill ? ':drill' : ''}`;

// ---- schedule ----------------------------------------------------------------------------------
// The latest moment at or before `now` when this pod was meant to start.
function lastMark(every, now) {
  const t = now.getTime();
  if (every.hours) return t - (every.hours * HOUR - 5 * 60000);
  const hour = every.days ? every.hourUtc : every.weekly.hourUtc;
  let mark = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour || 0);
  if (mark > t) mark -= 24 * HOUR;
  if (every.weekly) while (new Date(mark).getUTCDay() !== every.weekly.dow) mark -= 24 * HOUR;
  return mark;
}
function isDue(pod, lastStartedAt, now) {
  if (!lastStartedAt) return true;
  return Date.parse(lastStartedAt) < lastMark(pod.every, now);
}
// When it next runs, for the screen. null when it is due right now.
function nextRun(pod, lastStartedAt, now) {
  if (isDue(pod, lastStartedAt, now)) return null;
  const e = pod.every;
  if (e.hours) return new Date(Date.parse(lastStartedAt) + e.hours * HOUR).toISOString();
  let next = lastMark(e, now) + (e.weekly ? 7 : 1) * 24 * HOUR;
  if (e.weekly) while (new Date(next).getUTCDay() !== e.weekly.dow) next += 24 * HOUR;
  return new Date(next).toISOString();
}

// ---- the queue ---------------------------------------------------------------------------------
// One open item per source. Returns { created, escalated, queued }.
async function raiseFlag(db, { kind = 'other', sourceId, businessId, tier, title, detail, now }) {
  const source = clip(sourceId, 200);
  const body = { kind, source_id: source, business_id: businessId || null, title: clipText(title, 200), detail: clipText(detail, 900), tier: tier || null };
  const insert = (b) => db('POST', 'risk_flags?on_conflict=kind,source_id', { body: b, prefer: 'resolution=ignore-duplicates,return=representation' });
  let tierless = false;
  try {
    let made;
    try { made = await insert(body); }
    catch (e) {
      // Before the finish migration's section 10 the tier column isn't there: the item still goes in.
      if (!/tier/i.test(String(e.message || ''))) throw e;
      tierless = true; const { tier: _t, ...rest } = body; made = await insert(rest);
    }
    if (made && made.length) return { created: true, escalated: false, queued: true };
    // Already there. If it was closed, it opens again; if it is open, its words follow the latest run.
    const rows = await db('GET', `risk_flags?select=id,resolved_at,tier,title&kind=eq.${enc(kind)}&source_id=eq.${enc(source)}&limit=1`);
    const row = rows && rows[0];
    if (!row) return { created: false, escalated: false, queued: false };
    const patch = { title: body.title, detail: body.detail };
    if (!tierless) patch.tier = body.tier;
    const reopened = !!row.resolved_at;
    if (reopened) Object.assign(patch, { resolved_at: null, resolved_by: null, opened_at: new Date(now || Date.now()).toISOString() });
    await db('PATCH', `risk_flags?id=eq.${row.id}`, { body: patch, prefer: 'return=minimal' });
    return { created: reopened, escalated: !reopened && tier === 'now' && row.tier !== 'now' && !tierless, queued: true };
  } catch (e) {
    console.error('[fleet-pods] queue item not written:', source, e.message);
    return { created: true, escalated: false, queued: false };
  }
}
async function settleFlag(db, { kind = 'other', sourceId, by, now }) {
  try {
    const rows = await db('PATCH', `risk_flags?kind=eq.${enc(kind)}&source_id=eq.${enc(clip(sourceId, 200))}&resolved_at=is.null`, { body: { resolved_at: new Date(now || Date.now()).toISOString(), resolved_by: clip(by, 160) }, prefer: 'return=representation' });
    return !!(rows && rows.length);
  } catch (e) { return false; }
}

// ---- one run -----------------------------------------------------------------------------------
function deps(d = {}) {
  const env = d.env || process.env;
  return {
    env,
    db: d.db || ((method, path, opts) => sb.db(method, path, opts)),
    fetch: d.fetch || ((...a) => fetch(...a)),
    sendEmail: d.sendEmail || ((msg) => mail.sendEmail(msg)),
    stripe: d.stripe || ((method, path, params) => stripeRequest(method, path, params, env.STRIPE_SECRET_KEY)),
    sslExpiry: d.sslExpiry, retryMs: d.retryMs, traceWaitMs: d.traceWaitMs,
  };
}
const withTimeout = (promise, ms, what) => {
  let t;
  return Promise.race([promise, new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} seconds`)), ms); })]).finally(() => clearTimeout(t));
};

// The last real (not drill) run of this pod for each scope.
async function lastRuns(db, podKey) {
  const rows = (await db('GET', `pod_runs?select=id,scope,started_at,finished_at,outcome,summary,detail&pod=eq.${enc(podKey)}&order=started_at.desc&limit=300`)) || [];
  const by = {};
  for (const r of rows) { if (r.detail && r.detail.drill) continue; if (!by[r.scope]) by[r.scope] = r; }
  return by;
}

// Runs one pod over the roster. Never throws for a client's failure: that is a logged outcome.
//   only      one client key, or a list
//   simulate  a client key: a made-up failure for that client (a drill)
//   full      the fuller version of a check, where a pod has one (form.test: send the real test now)
async function runPod(podKey, { clients, now = new Date(), deps: given, only = null, simulate = null, full = false, actor = 'schedule', budgetMs = 20000 } = {}) {
  const pod = byKey[podKey];
  if (!pod) throw Object.assign(new Error('Unknown pod'), { status: 404 });
  const d = deps(given);
  const started = Date.now();
  if (!clients) clients = (await require('./fleet-roster').roster({ db: d.db })).clients;
  const wanted = simulate ? [simulate] : (only ? [].concat(only) : null);
  const list = wanted ? clients.filter((c) => wanted.includes(c.key)) : clients;

  const state = await pods.switches(podKey, { db: d.db });
  let last = {};
  let logReadable = true;
  try { last = await lastRuns(d.db, podKey); } catch (e) { logReadable = false; }
  const cache = {};
  const once = (key, fn) => (cache[key] || (cache[key] = fn()));
  const results = [];

  const emailOwner = async ({ title, detail, business, queued, drill }) => {
    try {
      await d.sendEmail({ to: mail.OWNER, from: mail.ALERT_FROM, ...mail.templates.podProblem({ title, detail, pod: pod.name, business, queued, drill }) });
      return true;
    } catch (e) { console.error('[fleet-pods] alert email failed:', e.message); return false; }
  };

  await pool(list, 4, async (c) => {
    const why = simulate ? null : pod.applies(c);
    if (why) { results.push({ client: c.key, business: c.business, outcome: 'na', summary: why }); return; }
    const at = new Date().toISOString();
    const prev = last[c.key] || null;
    const base = { pod: podKey, scope: c.key, businessId: c.profileId || null, startedAt: at };
    const drill = !!simulate;

    // The stop switch. If the table isn't there yet nobody can have pressed Stop, so carry on.
    const stop = state.ok || state.missing ? pods.stoppedFor({ ...state, ok: true }, c.key) : 'unreadable';
    if (stop === 'all' || stop === 'scope' || (stop === 'unreadable' && OUTWARD.has(podKey))) {
      const summary = stop === 'unreadable' ? 'Did not run: the stop switch could not be read, and this check sends email, so it waits.' : `Did not run: stopped${stop === 'scope' ? ' for this client' : ''}${state.scopes[stop === 'scope' ? c.key : 'all'] && state.scopes[stop === 'scope' ? c.key : 'all'].by_email ? ' by an admin' : ''}.`;
      await pods.logRun({ ...base, outcome: 'stopped', summary, detail: { actor, drill } }, { db: d.db });
      results.push({ client: c.key, business: c.business, outcome: 'stopped', summary });
      return;
    }

    let r;
    const alerts = [];
    if (drill) {
      r = { outcome: 'problem', tier: 'now', title: `${c.business}: ${pod.name.toLowerCase()} failed (simulated)`, summary: `A simulated failure of the ${pod.name.toLowerCase()} check for ${c.business}. The check itself was not run and nothing about the client was touched.`, detail: {} };
    } else {
      const ctx = {
        now, env: d.env, db: d.db, fetch: d.fetch, stripe: d.stripe, sendEmail: d.sendEmail, sslExpiry: d.sslExpiry, retryMs: d.retryMs, traceWaitMs: d.traceWaitMs,
        last: prev, once, full: !!full, actor,
        // An extra queue item a pod raises itself (a new review, a failing invoice).
        raise: async (sourceId, f) => {
          const res = await raiseFlag(d.db, { kind: f.kind || 'other', sourceId, businessId: c.profileId, tier: f.tier, title: f.title, detail: f.detail, now });
          if ((res.created || res.escalated) && f.tier === 'now') { alerts.push(f.title); await emailOwner({ title: f.title, detail: f.detail, business: c.business, queued: res.queued }); }
          return res;
        },
        settle: (sourceId, f) => settleFlag(d.db, { kind: (f && f.kind) || 'other', sourceId, by: (f && f.by) || `${pod.name}: passed`, now }),
      };
      try {
        r = await withTimeout(Promise.resolve().then(() => pod.run(c, ctx)), Math.max(3000, budgetMs - (Date.now() - started)), `The ${pod.name.toLowerCase()} check`);
        if (!r || !pods.OUTCOMES.includes(r.outcome)) r = { outcome: 'failed', summary: 'The check returned nothing usable.' };
      } catch (e) {
        r = { outcome: 'failed', summary: `The check itself broke: ${clip(e.message, 200)}`, detail: { error: clip(e.message, 300) } };
      }
    }

    // What this run means for the queue.
    const source = flagSource(podKey, c.key, drill);
    let flagged = null, recovered = false;
    if (r.outcome === 'problem' && r.raise !== false) {
      const tier = r.tier || 'today';
      const title = `${drill ? '[Drill] ' : ''}${r.title || `${c.business}: ${pod.name.toLowerCase()} found a problem`}`;
      flagged = await raiseFlag(d.db, { sourceId: source, businessId: c.profileId, tier, title, detail: r.summary, now });
      if ((flagged.created || flagged.escalated || drill) && tier === 'now') { alerts.push(title); flagged.emailed = await emailOwner({ title: title.replace(/^\[Drill\] /, ''), detail: r.summary, business: c.business, queued: flagged.queued, drill }); }
    } else if (r.outcome === 'failed') {
      // One crash can be a blip. Two in a row is a check that isn't watching anything.
      if (prev && prev.outcome === 'failed') {
        const title = `${c.business}: the ${pod.name.toLowerCase()} check keeps breaking`;
        flagged = await raiseFlag(d.db, { sourceId: source, businessId: c.profileId, tier: 'today', title, detail: `It failed twice in a row, so nothing is watching this for ${c.business} right now. Last error: ${r.summary}`, now });
      }
    } else if (r.outcome === 'ok') {
      recovered = await settleFlag(d.db, { sourceId: source, by: `${pod.name}: the next check passed`, now });
    }

    const detail = { ...(r.detail || {}), actor, tier: r.outcome === 'problem' ? (r.tier || 'today') : undefined, drill: drill || undefined, queued: flagged ? flagged.queued : undefined, emailed: alerts.length ? alerts.length : undefined };
    const row = await pods.logRun({ ...base, finishedAt: new Date().toISOString(), outcome: r.outcome, summary: `${drill ? '[Drill] ' : ''}${r.summary || ''}`, detail }, { db: d.db });

    // The river: state changes and anything that isn't a plain pass.
    const changed = !prev || prev.outcome !== r.outcome;
    if (drill) await audit({ station: STATION, kind: 'pod.drill', item: podKey, businessId: c.profileId, actor, target: c.key, outcome: 'done', detail: `Simulated failure of ${pod.name} for ${c.business}: queue item ${flagged && flagged.queued ? 'raised' : 'NOT raised'}, alert email ${flagged && flagged.emailed ? 'sent' : 'NOT sent'}` });
    else if (r.outcome === 'problem' || r.outcome === 'failed') { if (changed || (flagged && (flagged.created || flagged.escalated))) await audit({ station: STATION, kind: r.outcome === 'failed' ? 'pod.failed' : 'pod.problem', item: podKey, businessId: c.profileId, actor, target: c.key, outcome: 'failed', detail: `${pod.name}, ${c.business}: ${r.summary}` }); }
    else if (recovered) await audit({ station: STATION, kind: 'pod.recovered', item: podKey, businessId: c.profileId, actor, target: c.key, outcome: 'done', detail: `${pod.name}, ${c.business}: ${r.summary}` });

    results.push({ client: c.key, business: c.business, outcome: r.outcome, tier: r.outcome === 'problem' ? (r.tier || 'today') : null, summary: r.summary, detail: r.detail || null, drill, queued: flagged ? flagged.queued : null, emailed: flagged ? !!flagged.emailed : alerts.length > 0, recovered, runId: row ? row.id : null, logged: !!row });
  });

  // The run as a whole.
  const ran = results.filter((x) => x.outcome !== 'na');
  const count = (o) => ran.filter((x) => x.outcome === o).length;
  const outcome = !ran.length ? 'skipped' : count('failed') ? 'failed' : count('problem') ? 'problem' : count('ok') ? 'ok' : count('stopped') === ran.length ? 'stopped' : count('dark') ? 'dark' : 'skipped';
  const words = [['ok', 'fine'], ['problem', 'with a problem'], ['failed', 'where the check broke'], ['dark', 'not connected yet'], ['stopped', 'stopped'], ['skipped', 'nothing to do']].filter(([o]) => count(o)).map(([o, w]) => `${count(o)} ${w}`);
  const summary = !ran.length ? 'No client this check applies to.' : `${simulate ? '[Drill] ' : ''}${plural(ran.length, 'client')} checked: ${words.join(', ')}.`;
  // A drill, or a run for one client, isn't the pod's scheduled run: it doesn't move the clock.
  let runRow = null;
  if (!wanted) runRow = await pods.logRun({ pod: podKey, scope: 'all', startedAt: new Date(started).toISOString(), finishedAt: new Date().toISOString(), outcome, summary, detail: { actor, clients: Object.fromEntries(ran.map((x) => [x.client, x.outcome])), ms: Date.now() - started } }, { db: d.db });
  return { pod: podKey, name: pod.name, outcome, summary, results, ms: Date.now() - started, logged: wanted ? ran.every((x) => x.logged) : !!runRow, logReadable, drill: !!simulate };
}

// What the scheduler calls. Runs whichever pods are due, in order, until the time budget is used;
// anything not reached is still due at the next tick. If the run log can't be read there is no
// clock, so nothing runs from here (the three older scheduled jobs still run on their own cron).
async function runDue({ now = new Date(), deps: given, budgetMs = 21000 } = {}) {
  const d = deps(given);
  const started = Date.now();
  let rows;
  try { rows = (await d.db('GET', 'pod_runs?select=pod,started_at,detail&scope=eq.all&order=started_at.desc&limit=400')) || []; }
  catch (e) { return { ran: [], waiting: [], reason: 'The run log isn\'t readable yet (run supabase/migration-finish-dec13.sql).' }; }
  const lastAt = {};
  for (const r of rows) if (!lastAt[r.pod]) lastAt[r.pod] = r.started_at;
  const due = PODS.filter((p) => isDue(p, lastAt[p.key], now));
  const out = { ran: [], waiting: [] };
  let clients = null;
  for (const p of due) {
    const left = budgetMs - (Date.now() - started);
    if (left < 6000) { out.waiting.push(p.key); continue; }
    if (!clients) clients = (await require('./fleet-roster').roster({ db: d.db })).clients;
    try { const r = await runPod(p.key, { clients, now, deps: given, actor: 'schedule', budgetMs: left - 1500 }); out.ran.push({ pod: p.key, outcome: r.outcome, summary: r.summary }); }
    catch (e) { out.ran.push({ pod: p.key, outcome: 'failed', summary: e.message }); }
  }
  return out;
}

// For the three scheduled jobs that existed before the runner (site checks, the Google pull, the
// monthly report): run this pod if it is due, or, when there is no run log yet to tell, run it anyway
// on the job's own cron, exactly as before.
async function runScheduled(podKey, { now = new Date(), deps: given, budgetMs = 21000 } = {}) {
  const d = deps(given);
  let lastAt = null, readable = true;
  try { const rows = await d.db('GET', `pod_runs?select=started_at&pod=eq.${enc(podKey)}&scope=eq.all&order=started_at.desc&limit=1`); lastAt = rows && rows[0] ? rows[0].started_at : null; }
  catch (e) { readable = false; }
  if (readable && !isDue(byKey[podKey], lastAt, now)) return { pod: podKey, ran: false, reason: 'not due: the runner already ran it' };
  const r = await runPod(podKey, { now, deps: given, actor: 'schedule', budgetMs });
  return { pod: podKey, ran: true, outcome: r.outcome, summary: r.summary, logged: r.logged };
}

module.exports = { PODS, byKey, OUTWARD, STATION, runPod, runDue, runScheduled, isDue, nextRun, lastMark, lastRuns, raiseFlag, settleFlag, flagSource };
