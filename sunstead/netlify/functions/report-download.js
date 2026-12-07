// A monthly report as a PDF: GET /.netlify/functions/report-download?id=<report id>
// The signed-in owner or staff of the business (or an admin) gets the same report the portal shows,
// drawn by netlify/lib/report-pdf.js from the stored numbers. Only reports ready for the client.
const sb = require('../lib/supabase');
const { resolveBusiness } = require('../lib/access');
const { json, bearer } = require('../lib/http');
const R = require('../../portal/lib/report-core.js');
const P = require('../../portal/lib/plan-core.js');
const { renderReport } = require('../lib/report-pdf');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });
  const id = (event.queryStringParameters || {}).id || '';
  if (!UUID.test(id)) return json(404, { error: 'That report isn\'t available.' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const rows = await sb.db('GET', `value_reports?select=*&id=eq.${id}`);
  const r = rows && rows[0];
  if (!r) return json(404, { error: 'That report isn\'t available.' });
  const access = await resolveBusiness(user, r.business_id);
  if (!access) return json(404, { error: 'That report isn\'t available.' });
  if (access.role !== 'admin') {
    const owner = access.businessId === user.id ? access.profile : await sb.getProfile(access.businessId);
    if (!P.entitlements(owner).reports || !['ready', 'sent'].includes(r.status)) return json(404, { error: 'That report isn\'t available.' });
  }
  const pdf = renderReport(R.view({ ...r.data, note: r.note || (r.data && r.data.note) }));
  const slug = String((r.data && r.data.business) || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'report';
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${slug}-${String(r.month).slice(0, 7)}-report.pdf"`, 'Cache-Control': 'no-store' },
    body: pdf.toString('base64'),
    isBase64Encoded: true,
  };
};
