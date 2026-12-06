// Appends to the client's activity timeline. Never throws: a timeline entry must never
// block or fail the action that produced it.
const sb = require('./supabase');

async function logActivity(businessId, kind, title, ref) {
  if (!businessId || !kind || !title) return;
  try {
    await sb.db('POST', 'activity_log', {
      body: { business_id: businessId, kind, title: String(title).slice(0, 300), ref: ref ? String(ref) : null },
      prefer: 'return=minimal',
    });
  } catch (e) {
    console.error('activity log', kind, e.message);
  }
}

module.exports = { logActivity };
