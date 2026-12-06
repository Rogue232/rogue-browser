// Owner-only: add, change or remove a cost in the Costs & Margins ledger.
// Checked by validateCost in portal/lib/admin-core.js — the same rules the page uses.
const sb = require('../lib/supabase');
const { json, bearer, parseBody } = require('../lib/http');
const { requireAdmin } = require('../lib/admin-data');
const { validateCost } = require('../../portal/lib/admin-core.js');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const admin = await requireAdmin(bearer(event));
  if (!admin) return json(403, { error: 'Not allowed.' });
  const body = parseBody(event);
  if (body === null) return json(400, { error: 'Something went wrong with the form. Please try again.' });
  if (!['add', 'update', 'delete'].includes(body.action)) return json(422, { error: 'Unknown action.' });
  if (body.action !== 'add' && !UUID.test(String(body.id || ''))) return json(422, { error: 'Pick a cost first.' });
  try {
    if (body.action === 'delete') {
      await sb.db('DELETE', `admin_costs?id=eq.${encodeURIComponent(body.id)}`);
      return json(200, { deleted: body.id });
    }
    const check = validateCost(body.cost);
    if (!check.ok) return json(422, { error: 'Please fix the highlighted fields.', fields: check.errors });
    if (check.clean.business_id) {
      const owner = await sb.getProfile(check.clean.business_id);
      if (!owner) return json(422, { error: 'That client no longer exists.', fields: { business_id: 'Pick a client, or leave it as shared.' } });
    }
    if (body.action === 'add') {
      const [row] = await sb.db('POST', 'admin_costs', { body: check.clean, prefer: 'return=representation' });
      return json(200, { cost: row });
    }
    const rows = await sb.db('PATCH', `admin_costs?id=eq.${encodeURIComponent(body.id)}`, { body: Object.assign({ updated_at: new Date().toISOString() }, check.clean), prefer: 'return=representation' });
    if (!rows || !rows.length) return json(404, { error: 'That cost no longer exists.' });
    return json(200, { cost: rows[0] });
  } catch (e) {
    console.error('admin-costs', e.message);
    return json(502, { error: 'That didn\'t save. Please try again in a moment.' });
  }
};
