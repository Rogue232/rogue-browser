// Scheduled daily (netlify.toml): pulls each connected client's Google numbers for this month and last
// month (netlify/lib/stations/product/google-pull.js, through the Fleet runner so the pull has a run
// log and a stop switch). Dark until the Google credentials are set. Never fails the schedule.
const fleetPods = require('../lib/fleet-pods');

exports.handler = async () => {
  const r = await fleetPods.runScheduled('google.numbers').catch((e) => ({ ran: false, error: e.message }));
  console.log('[google-pull-run]', JSON.stringify(r));
  return { statusCode: 200, body: JSON.stringify(r) };
};
