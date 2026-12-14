// Fleet Pause, from the admin Fleet view. Any admin can pause; only the owner can resume
// (FLEET_OWNER_EMAIL, default hello@sunsteadstudio.com). Pausing holds outbound sends in the
// outbox; monitoring, health checks and HQ syncs keep running. Resuming sends what was held, in order.
const fleet = require('../lib/fleet');
const { requireAdmin } = require('../lib/admin-data');
const { audit } = require('../lib/audit');
const sb = require('../lib/supabase');
const confirm = require('../lib/confirm');
const { deliver } = require('../lib/email');
const { json, bearer, parseBody } = require('../lib/http');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const admin = await requireAdmin(bearer(event)).catch(() => null);
  if (!admin) return json(403, { error: 'Only the owner view can do that.' });
  const body = parseBody(event);
  if (!body) return json(400, { error: 'Bad request' });

  try {
    if (body.action === 'pause') {
      const state = await fleet.setPause(true, admin.email, body.reason);
      await audit({ station: 'FLEET', kind: 'fleet.pause', actor: admin.email, outcome: 'done', detail: `Fleet Pause on: emails to clients and leads are held${body.reason ? ` (${String(body.reason).slice(0, 200)})` : ''}. Lead alerts and alerts to the studio still go.` });
      return json(200, { ok: true, paused: true, paused_at: state.paused_at });
    }
    if (body.action === 'resume') {
      if (!fleet.isOwner(admin)) {
        await audit({ station: 'FLEET', kind: 'fleet.resume', actor: admin.email, outcome: 'refused', detail: 'Only the owner can resume sends.' });
        return json(403, { error: 'Only the owner can resume sends.' });
      }
      // Resuming sends mail to clients and leads, so it is never one tap: the first press comes back
      // with how many are waiting, and only the second press (carrying that sentence's token) sends.
      let held = null;
      try { held = ((await sb.db('GET', 'outbox?status=in.(held,sending)&select=id&limit=1000')) || []).length; } catch (e) { held = null; }
      const sentence = held == null
        ? 'This turns Fleet Pause off. Any emails held while it was on go out to clients and leads now, oldest first. How many are waiting could not be read.'
        : held === 0 ? 'This turns Fleet Pause off. No email is waiting, so nothing is sent now. Emails to clients and leads go out as usual from here on.'
        : `This turns Fleet Pause off and sends the ${held} held email${held === 1 ? '' : 's'} to clients and leads now, oldest first${held > 50 ? ' (50 now, the rest within 15 minutes)' : ''}. They can't be called back once sent.`;
      const ask = confirm.need(body, sentence, ['fleet.resume', held]);
      if (ask) return json(409, ask);
      await fleet.setPause(false, admin.email);
      const flushed = await fleet.flushOutbox({ deliver, limit: 50 }).catch((e) => ({ error: e.message }));
      await audit({ station: 'FLEET', kind: 'fleet.resume', actor: admin.email, outcome: 'done', detail: `Fleet Pause off${flushed && flushed.sent != null ? `: ${flushed.sent} held email${flushed.sent === 1 ? '' : 's'} sent${flushed.failed ? `, ${flushed.failed} failed` : ''}` : ''}.` });
      return json(200, { ok: true, paused: false, flushed });
    }
    if (body.action === 'status') {
      const state = await fleet.pauseState({ fresh: true });
      return json(200, { ok: true, paused: !!state.paused, paused_at: state.paused_at || null, paused_by: state.paused_by || null, reason: state.paused_reason || null, can_resume: fleet.isOwner(admin) });
    }
    return json(400, { error: 'Unknown action.' });
  } catch (e) {
    console.error('fleet-control', e.message);
    return json(500, { error: 'That did not go through. Please try again.' });
  }
};
