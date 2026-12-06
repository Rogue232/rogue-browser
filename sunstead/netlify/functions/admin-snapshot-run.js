// Scheduled daily (netlify.toml): records today's owner-view numbers so "MRR over time" has history.
// Once a month it also runs the per-client vendor cost audit (netlify/lib/vendors.js), which emails the
// owner only when something doesn't match. The audit never stops the snapshot.
const { loadNumbers, takeSnapshot } = require('../lib/admin-data');
const { maybeMonthlyAudit } = require('../lib/vendors');

exports.handler = async () => {
  let audit = null;
  try {
    const r = await maybeMonthlyAudit(new Date());
    audit = r ? { ran: true, exceptions: r.exceptions.length, emailed: r.emailed } : { ran: false };
  } catch (e) {
    console.error('admin-snapshot-run: cost audit', e.message);
    audit = { ran: false, error: true };
  }
  try {
    const row = await takeSnapshot(await loadNumbers(), new Date());
    return { statusCode: 200, body: JSON.stringify({ ok: true, day: row.day, audit }) };
  } catch (e) {
    console.error('admin-snapshot-run', e.message);
    return { statusCode: 200, body: JSON.stringify({ ok: false, audit }) };
  }
};
