// Scheduled every 6 hours (netlify.toml): the site check for every website Sunstead runs
// (netlify/lib/pods/site-health.js, through the Fleet runner so it has a run log, a stop switch and
// an alert). It still writes the health_checks rows the portal and the site-down station read, and
// keeps 90 days of them. Before the run log exists it runs on this cron exactly as it always did;
// once it does, the runner (fleet-pods-run) is the clock and this is a backstop.
const sb = require('../lib/supabase');
const fleetPods = require('../lib/fleet-pods');
const { json } = require('../lib/http');

const handler = async () => {
  let r;
  try { r = await fleetPods.runScheduled('site.health'); }
  catch (e) { console.error('health-check-run', e.message); r = { ran: false, error: e.message }; }
  const cutoff = new Date(Date.now() - 90 * 86400000).toISOString();
  await sb.db('DELETE', `health_checks?checked_at=lt.${encodeURIComponent(cutoff)}`, { prefer: 'return=minimal' }).catch((e) => console.error('health prune', e.message));
  return json(200, { ok: !r.error, ...r });
};

module.exports = { handler };
