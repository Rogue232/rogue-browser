// Scheduled daily (netlify.toml): records today's owner-view numbers so "MRR over time" has history.
const { loadNumbers, takeSnapshot } = require('../lib/admin-data');

exports.handler = async () => {
  try {
    const row = await takeSnapshot(await loadNumbers(), new Date());
    return { statusCode: 200, body: JSON.stringify({ ok: true, day: row.day }) };
  } catch (e) {
    console.error('admin-snapshot-run', e.message);
    return { statusCode: 200, body: JSON.stringify({ ok: false }) };
  }
};
