// Owner view reads. GET /.netlify/functions/admin-console
//   (no params)   the client list (admin home) and the exception queue, oldest first
//   ?client=<id>  one client's full record: what the client sees, plus billing history (Stripe,
//                 read-only), plan-rule usage, notes, the Front Desk line, form routes and the audit trail
// Admins only. This function never writes; every change goes through admin-client (audit-logged).
const { json, bearer } = require('../lib/http');
const { requireAdmin } = require('../lib/admin-data');
const consoleData = require('../lib/admin-console');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });
  const admin = await requireAdmin(bearer(event));
  if (!admin) return json(403, { error: 'Not allowed.' });
  const q = event.queryStringParameters || {};
  try {
    if (q.client) {
      if (!UUID.test(q.client)) return json(422, { error: 'Pick a client first.' });
      const rec = await consoleData.client(q.client.toLowerCase());
      if (!rec) return json(404, { error: 'That client no longer exists.' });
      return json(200, rec);
    }
    return json(200, await consoleData.overview());
  } catch (e) {
    console.error('admin-console', e.message);
    return json(502, { error: 'The client list didn\'t load. Please try again in a moment.' });
  }
};
