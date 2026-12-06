// HQ -> Supabase. The owner's HQ app POSTs its fleet data here, signed with FLEET_SYNC_SECRET
// (header X-Fleet-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">).
// A signed GET (empty body) returns only the Fleet Pause state, so HQ pods can check it before sending.
// Payload shape and a ready-made pusher: scripts/hq-sync.mjs.
const sb = require('../lib/supabase');
const fleet = require('../lib/fleet');
const { json } = require('../lib/http');

const MAX_BODY = 4 * 1024 * 1024;
const CHUNK = 500;

function pauseInfo(c) {
  return { paused: !!c.paused, paused_at: c.paused_at || null, paused_reason: c.paused ? c.paused_reason || null : null };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST' && event.httpMethod !== 'GET') return json(405, { error: 'Use POST to sync, GET for the pause state.' });
  const secret = process.env.FLEET_SYNC_SECRET;
  if (!secret) return json(503, { error: 'Fleet sync is not set up on this site yet.' });
  const raw = event.body ? (event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body) : '';
  if (raw.length > MAX_BODY) return json(413, { error: 'That push is too large. Send it in parts.' });
  const headers = event.headers || {};
  const sig = headers['x-fleet-signature'] || headers['X-Fleet-Signature'];
  if (!fleet.verify(raw, sig, secret)) return json(401, { error: 'Signature missing, wrong or too old.' });

  if (event.httpMethod === 'GET') {
    try { return json(200, { ok: true, ...pauseInfo(await fleet.pauseState({ fresh: true })) }); }
    catch (e) { return json(500, { error: 'Could not read the pause state.' }); }
  }

  let body;
  try { body = JSON.parse(raw); } catch { return json(400, { error: 'The body is not valid JSON.' }); }
  const runStart = new Date().toISOString();
  const { rows, full, source, problems } = fleet.readPayload(body, runStart);
  const names = Object.keys(rows);
  if (!names.length) return json(400, { error: 'Nothing to sync.', problems });

  const counts = {};
  try {
    for (const name of names) {
      const { table, key } = fleet.COLLECTIONS[name];
      const list = rows[name];
      for (let i = 0; i < list.length; i += CHUNK) {
        await sb.db('POST', `${table}?on_conflict=${key}`, { body: list.slice(i, i + CHUNK), prefer: 'resolution=merge-duplicates,return=minimal' });
      }
      counts[name] = list.length;
      // A full push replaces the collection: rows HQ no longer sends are removed.
      if (full.has(name)) await sb.db('DELETE', `${table}?synced_at=lt.${encodeURIComponent(runStart)}`);
    }
    await sb.db('POST', 'fleet_sync_runs', { body: { source, counts: { ...counts, full: [...full], skipped: problems.length }, ok: true } });
    const month = new Date(Date.now() - 30 * 86400000).toISOString();
    await sb.db('DELETE', `fleet_sync_runs?received_at=lt.${encodeURIComponent(month)}`).catch(() => {});
    const controls = await fleet.pauseState({ fresh: true }).catch(() => ({ paused: false }));
    return json(200, { ok: true, counts, problems: problems.slice(0, 20), ...pauseInfo(controls) });
  } catch (e) {
    console.error('fleet-sync', e.message);
    await sb.db('POST', 'fleet_sync_runs', { body: { source, counts, ok: false, error: String(e.message || e).slice(0, 300) } }).catch(() => {});
    return json(500, { error: 'The sync did not finish. Nothing secret was logged; check the function log.', counts });
  }
};
