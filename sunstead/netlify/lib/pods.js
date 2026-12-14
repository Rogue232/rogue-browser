// Pods: the things that run by themselves (Autopilot follow-ups first; the per-client checks join in
// the Fleet build). Two tables, both written only by server functions:
//
//   pod_switches  the kill switch. One row per pod and scope ('all', or one business). A row with
//                 stopped = true stops that pod for that scope until someone resumes it. No deploy and
//                 no environment change: the next run reads it.
//   pod_runs      the run log. One row per run that did something, with what happened.
//
// Any admin can stop; only the owner resumes (the same rule as Fleet Pause). Reading the switches can
// fail (the table isn't there yet, the database is down). What a pod does then is the pod's decision,
// so `switches` reports it and never guesses: { ok: false }.
const sb = require('./supabase');

const POD = /^[a-z][a-z0-9_.-]{1,39}$/;
// 'running' is a run that hasn't finished: until it does, it counts as not passed.
const OUTCOMES = ['ok', 'problem', 'failed', 'stopped', 'skipped', 'dark', 'running'];
const clip = (v, n) => (v == null ? null : String(v).slice(0, n));
const enc = encodeURIComponent;

// { ok, all, scopes: { scope: row }, rows }. `all` is the whole pod's switch.
async function switches(pod, { db = sb.db } = {}) {
  try {
    const rows = (await db('GET', `pod_switches?select=*&pod=eq.${enc(pod)}&limit=500`)) || [];
    const scopes = {};
    for (const r of rows) if (r.stopped) scopes[r.scope] = r;
    return { ok: true, all: !!scopes.all, scopes, rows };
  } catch (e) {
    return { ok: false, all: false, scopes: {}, rows: [], error: e.message, missing: e.status === 404 };
  }
}
// Why a scope is stopped, or null. A switch that couldn't be read is reported as 'unreadable'.
function stoppedFor(state, scope) {
  if (!state || !state.ok) return 'unreadable';
  if (state.all) return 'all';
  if (scope && state.scopes[scope]) return 'scope';
  return null;
}

async function setSwitch(pod, scope, stopped, { by, reason, db = sb.db } = {}) {
  if (!POD.test(String(pod || ''))) throw new Error('Unknown pod');
  const s = clip(scope || 'all', 120);
  const rows = await db('POST', 'pod_switches?on_conflict=pod,scope', {
    body: { pod, scope: s, stopped: !!stopped, reason: stopped ? clip(reason, 300) : null, by_email: clip(by, 160), at: new Date().toISOString() },
    prefer: 'resolution=merge-duplicates,return=representation',
  });
  return (rows && rows[0]) || { pod, scope: s, stopped: !!stopped };
}

// One run-log row. Never throws: a log that can't be written must not stop the work it describes.
async function logRun(row, { db = sb.db } = {}) {
  try {
    const rows = await db('POST', 'pod_runs', {
      body: {
        pod: clip(row.pod, 40),
        scope: clip(row.scope || 'all', 120),
        business_id: row.businessId || null,
        started_at: row.startedAt || new Date().toISOString(),
        finished_at: row.outcome === 'running' ? null : (row.finishedAt || new Date().toISOString()),
        outcome: OUTCOMES.includes(row.outcome) ? row.outcome : 'failed',
        summary: clip(row.summary, 300),
        detail: row.detail == null ? null : row.detail,
      },
      prefer: 'return=representation',
    });
    return (rows && rows[0]) || null;
  } catch (e) {
    console.error('[pods] run not logged:', row.pod, e.message);
    return null;
  }
}

// A run that takes more than one request (the activation test) opens its row first and fills it in.
async function getRun(id, { db = sb.db } = {}) {
  const rows = await db('GET', `pod_runs?select=*&id=eq.${enc(id)}&limit=1`);
  return (rows && rows[0]) || null;
}
async function updateRun(id, patch, { db = sb.db } = {}) {
  const body = {};
  if (patch.outcome) body.outcome = OUTCOMES.includes(patch.outcome) ? patch.outcome : 'failed';
  if (patch.summary !== undefined) body.summary = clip(patch.summary, 300);
  if (patch.detail !== undefined) body.detail = patch.detail;
  if (patch.finishedAt) body.finished_at = patch.finishedAt;
  const rows = await db('PATCH', `pod_runs?id=eq.${enc(id)}`, { body, prefer: 'return=representation' });
  return (rows && rows[0]) || null;
}

async function runs(pod, { db = sb.db, limit = 20, scope = null, outcome = null } = {}) {
  let q = `pod_runs?select=*&pod=eq.${enc(pod)}`;
  if (scope) q += `&scope=eq.${enc(scope)}`;
  if (outcome) q += `&outcome=eq.${enc(outcome)}`;
  return (await db('GET', `${q}&order=started_at.desc&limit=${Math.min(Math.max(limit, 1), 200)}`)) || [];
}

module.exports = { OUTCOMES, switches, stoppedFor, setSwitch, logRun, getRun, updateRun, runs };
