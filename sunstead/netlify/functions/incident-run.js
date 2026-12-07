// Scheduled every 6 hours, after the site checks (netlify.toml): opens or closes site-down incidents
// (netlify/lib/stations/product/site-down.js). Never fails the schedule.
const siteDown = require('../lib/stations/product/site-down');

exports.handler = async () => {
  const r = await siteDown.run().catch((e) => ({ error: e.message }));
  console.log('[incident-run]', JSON.stringify(r));
  return { statusCode: 200, body: JSON.stringify(r) };
};
