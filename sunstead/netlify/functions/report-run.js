// Scheduled on the 1st of each month (netlify.toml): last month's report for every active client
// (netlify/lib/stations/retention/value-report.js). Reports are stored for the portal; the emails go
// out only while REPORTS_EMAIL=on is set in Netlify. Never fails the schedule.
const report = require('../lib/stations/retention/value-report');
const { sendEmail, templates } = require('../lib/email');

exports.handler = async () => {
  const r = await report.runMonth({ deps: { sendEmail, templates } }).catch((e) => ({ error: e.message }));
  console.log('[report-run]', JSON.stringify(r));
  return { statusCode: 200, body: JSON.stringify(r) };
};
