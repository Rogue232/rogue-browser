// Owner view → Fleet → Autopilot. Admins only.
//
//   status       what is switched on, who has it, the stop switch, the latest activation test,
//                recent sends and runs, open problems
//   stop         any admin: stop Autopilot's emails for everyone ('all') or for one business, from the
//                next send on. No deploy, no environment change.
//   resume       the owner only (the same rule as Fleet Pause)
//   test_start   the activation test's first stage; test_next does the following ones, one a request
//
// Every change is written to the audit log. Nothing here can switch Autopilot on for a business: that
// stays a row in netlify/lib/form-owners.js and the owner's say-so.
const sb = require('../lib/supabase');
const fleet = require('../lib/fleet');
const pods = require('../lib/pods');
const autopilot = require('../lib/autopilot');
const activation = require('../lib/autopilot-activation');
const { forms } = require('../lib/form-owners');
const { requireAdmin } = require('../lib/admin-data');
const { audit } = require('../lib/audit');
const { json, bearer, parseBody } = require('../lib/http');

const POD = autopilot.POD;
const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

function businesses(sw) {
  return Object.entries(forms).filter(([, f]) => f.autopilot === true).map(([key, f]) => ({
    key, business: f.business, test: !!f.test, reviewLink: !!f.reviewUrl,
    stopped: !!(sw.ok && sw.scopes[key]),
  }));
}
const switchRow = (r) => (r ? { scope: r.scope, by: r.by_email || null, at: r.at || null, reason: r.reason || null } : null);

async function status(admin) {
  const sw = await pods.switches(POD);
  const read = async (path) => { try { return { ok: true, rows: (await sb.db('GET', path)) || [] }; } catch (e) { return { ok: false, rows: [], missing: e.status === 404 }; } };
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [sends, due, flags, runs, last] = await Promise.all([
    read(`autopilot_sends?select=id,business_key,kind,status,attempts,error,created_at,sent_at&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=500`),
    read('autopilot_leads?select=id,business_key,next_step,next_due_at,is_test&status=eq.open&next_step=not.is.null&sequence_stopped_at=is.null&limit=500'),
    read('risk_flags?select=id,title,opened_at&kind=eq.other&resolved_at=is.null&source_id=ilike.autopilot:*&order=opened_at.asc&limit=50'),
    read(`pod_runs?select=id,started_at,outcome,summary&pod=eq.${POD}&order=started_at.desc&limit=8`),
    activation.latest().catch(() => null),
  ]);
  const name = (key) => (forms[key] ? forms[key].business : key);
  const count = { sent: 0, held: 0, failed: 0, unknown: 0, sending: 0 };
  for (const s of sends.rows) if (count[s.status] != null) count[s.status] += 1;
  const inbound = !!(process.env.AUTOPILOT_REPLY_DOMAIN && process.env.AUTOPILOT_INBOUND_SECRET);
  return {
    ok: true,
    environment: { on: autopilot.enabled(), flag: String(process.env.AUTOPILOT_ENABLED || '').trim().toLowerCase() === 'on', linkSecret: !!process.env.AUTOPILOT_LINK_SECRET, inbound },
    tables: { autopilot: sends.ok && due.ok, switches: sw.ok, runs: runs.ok },
    businesses: businesses(sw),
    stop: { readable: sw.ok, all: switchRow(sw.scopes.all), scopes: Object.values(sw.scopes).filter((r) => r.scope !== 'all').map(switchRow) },
    canResume: fleet.isOwner(admin),
    activation: last,
    sellable: !!(last && last.finished && last.ok),
    last30: count,
    waiting: due.rows.length,
    recent: sends.rows.slice(0, 12).map((s) => ({ business: name(s.business_key), kind: s.kind, status: s.status, attempts: s.attempts || 0, error: s.error ? clip(s.error, 160) : null, at: s.sent_at || s.created_at })),
    problems: flags.rows.map((f) => ({ id: f.id, title: f.title, since: f.opened_at })),
    runs: runs.rows.map((r) => ({ at: r.started_at, outcome: r.outcome, summary: r.summary })),
    stages: activation.STAGES.map((s) => ({ name: s.name, title: s.title })),
  };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const admin = await requireAdmin(bearer(event)).catch(() => null);
  if (!admin) return json(403, { error: 'Only the owner view can do that.' });
  const body = parseBody(event);
  if (!body) return json(400, { error: 'Bad request' });
  const action = body.action || 'status';

  try {
    if (action === 'status') return json(200, await status(admin));

    if (action === 'stop' || action === 'resume') {
      const scope = body.scope === 'all' || body.scope == null ? 'all' : String(body.scope);
      if (scope !== 'all' && !(forms[scope] && forms[scope].autopilot === true)) return json(422, { error: 'That business doesn\'t have Autopilot.' });
      const who = scope === 'all' ? 'everyone' : forms[scope].business;
      if (action === 'resume' && !fleet.isOwner(admin)) {
        await audit({ station: 'autopilot', kind: 'autopilot.resume', outcome: 'refused', actor: admin.email, target: scope, detail: 'Only the owner can resume Autopilot.' });
        return json(403, { error: 'Only the owner can resume Autopilot.' });
      }
      const row = await pods.setSwitch(POD, scope, action === 'stop', { by: admin.email, reason: clip(body.reason, 300) || null });
      await audit({
        station: 'autopilot', kind: `autopilot.${action}`, outcome: 'done', actor: admin.email, target: scope,
        detail: action === 'stop' ? `Autopilot stopped for ${who}${row.reason ? `: ${row.reason}` : ''}` : `Autopilot resumed for ${who}`,
      });
      return json(200, { ...(await status(admin)), did: action, scope });
    }

    if (action === 'test_start') {
      const r = await activation.start({ by: admin.email });
      if (!r.ran) return json(409, { error: 'The activation test can\'t run yet.', code: 'not_ready', preflight: r.preflight });
      return json(200, { ok: true, test: r });
    }
    if (action === 'test_next') {
      const id = String(body.run == null ? '' : body.run);
      if (!/^[0-9a-f-]{1,40}$/i.test(id)) return json(400, { error: 'Bad request' });
      const r = await activation.next(id, { by: admin.email });
      if (r.error) return json(404, { error: r.error });
      return json(200, { ok: true, test: r });
    }
    if (action === 'test_check') return json(200, { ok: true, preflight: await activation.preflight() });
    return json(400, { error: 'Unknown action.' });
  } catch (e) {
    console.error('[autopilot-admin]', action, e.message);
    return json(500, { error: 'That did not go through. Please try again.' });
  }
};
