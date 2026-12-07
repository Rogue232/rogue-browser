// Scheduled daily (netlify.toml): pulls each connected client's Google numbers for this month and last
// month (netlify/lib/stations/product/google-pull.js). Dark until the Google credentials are set.
// Never fails the schedule.
const google = require('../lib/stations/product/google-pull');

exports.handler = async () => {
  const r = await google.runAll().catch((e) => ({ ran: false, error: e.message }));
  console.log('[google-pull-run]', JSON.stringify(r));
  return { statusCode: 200, body: JSON.stringify(r) };
};
