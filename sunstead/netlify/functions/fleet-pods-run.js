// Scheduled once an hour (netlify.toml): runs whichever Fleet checks are due
// (netlify/lib/fleet-pods.js). Most ticks find nothing due and do one small read.
// Never fails the schedule.
const fleetPods = require('../lib/fleet-pods');

exports.handler = async () => {
  const r = await fleetPods.runDue().catch((e) => ({ error: e.message }));
  if (r.error || (r.ran && r.ran.length) || r.reason) console.log('[fleet-pods-run]', JSON.stringify(r));
  return { statusCode: 200, body: JSON.stringify(r) };
};
