// Fleet Pause, from the admin Fleet view. Any admin can pause; only the owner can resume
// (FLEET_OWNER_EMAIL, default hello@sunsteadstudio.com). Pausing holds outbound sends in the
// outbox; monitoring, health checks and HQ syncs keep running. Resuming sends what was held, in order.
const fleet = require('../lib/fleet');
const { requireAdmin } = require('../lib/admin-data');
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
      return json(200, { ok: true, paused: true, paused_at: state.paused_at });
    }
    if (body.action === 'resume') {
      if (!fleet.isOwner(admin)) return json(403, { error: 'Only the owner can resume sends.' });
      await fleet.setPause(false, admin.email);
      const flushed = await fleet.flushOutbox({ deliver, limit: 50 }).catch((e) => ({ error: e.message }));
      return json(200, { ok: true, paused: false, flushed });
    }
    if (body.action === 'status') {
      const state = await fleet.pauseState({ fresh: true });
      return json(200, { ok: true, paused: !!state.paused, can_resume: fleet.isOwner(admin) });
    }
    return json(400, { error: 'Unknown action.' });
  } catch (e) {
    console.error('fleet-control', e.message);
    return json(500, { error: 'That did not go through. Please try again.' });
  }
};
