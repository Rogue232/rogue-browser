// Scheduled hourly (netlify.toml): rolls raw analytics events into analytics_daily for today and
// yesterday in each site's timezone, and deletes raw events older than 90 days. Idempotent.
const sb = require('../lib/supabase');
const { json } = require('../lib/http');

exports.handler = async () => {
  try {
    const siteDays = await sb.db('POST', 'rpc/analytics_rollup', { body: {} });
    return json(200, { ok: true, siteDays });
  } catch (e) {
    console.error('analytics-rollup', e.message);
    return json(200, { ok: false, error: 'Rollup did not run; it will retry next hour.' });
  }
};
