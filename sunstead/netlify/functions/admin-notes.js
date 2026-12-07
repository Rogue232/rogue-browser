// Owner-only: private notes about a client (never shown to the client).
const sb = require('../lib/supabase');
const { json, bearer, parseBody } = require('../lib/http');
const { requireAdmin } = require('../lib/admin-data');
const { validateMessage } = require('../lib/validate');
const { audit } = require('../lib/audit');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const admin = await requireAdmin(bearer(event));
  if (!admin) return json(403, { error: 'Not allowed.' });
  const body = parseBody(event);
  if (body === null) return json(400, { error: 'Something went wrong. Please try again.' });
  try {
    if (body.action === 'add') {
      if (!UUID.test(String(body.business_id || ''))) return json(422, { error: 'Pick a client first.' });
      const check = validateMessage(body.body);
      if (!check.ok) return json(422, { error: check.error.replace('message', 'note'), fields: { body: check.error } });
      if (!(await sb.getProfile(body.business_id))) return json(404, { error: 'That client no longer exists.' });
      const [row] = await sb.db('POST', 'admin_notes', { body: { business_id: body.business_id, author_id: admin.id, body: check.clean }, prefer: 'return=representation' });
      await audit({ station: 'ADMIN', kind: 'note.added', actor: admin.email, businessId: body.business_id, item: row && row.id, outcome: 'done', payload: check.clean, detail: 'Private note added' });
      return json(200, { note: row });
    }
    if (body.action === 'delete') {
      if (!/^\d+$/.test(String(body.id || ''))) return json(422, { error: 'Pick a note first.' });
      const gone = await sb.db('DELETE', `admin_notes?id=eq.${encodeURIComponent(body.id)}`, { prefer: 'return=representation' });
      await audit({ station: 'ADMIN', kind: 'note.removed', actor: admin.email, businessId: gone && gone[0] ? gone[0].business_id : null, item: body.id, outcome: 'done', detail: 'Private note removed' });
      return json(200, { deleted: Number(body.id) });
    }
    return json(422, { error: 'Unknown action.' });
  } catch (e) {
    console.error('admin-notes', e.message);
    return json(502, { error: 'That didn\'t save. Please try again in a moment.' });
  }
};
