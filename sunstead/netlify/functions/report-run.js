// Scheduled on the 1st of each month (netlify.toml): last month's report for every active client
// (netlify/lib/stations/retention/value-report.js, through the Fleet runner so the build has a run
// log and a stop switch). Reports are stored for the portal; the emails go out only while
// REPORTS_EMAIL=on is set in Netlify. Never fails the schedule.
const fleetPods = require('../lib/fleet-pods');

exports.handler = async () => {
  const r = await fleetPods.runScheduled('report.monthly').catch((e) => ({ ran: false, error: e.message }));
  console.log('[report-run]', JSON.stringify(r));
  return { statusCode: 200, body: JSON.stringify(r) };
};
