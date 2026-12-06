// On-demand website health check for one business ("Check now" in the dashboard).
// Owner, staff or admin. Re-uses a check from the last 5 minutes instead of hammering the site.
const sb = require('../lib/supabase');
const { resolveBusiness } = require('../lib/access');
const { checkSite } = require('../lib/health');
const { json, bearer, parseBody } = require('../lib/http');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const body = parseBody(event) || {};
  const access = await resolveBusiness(user, body.business_id || null);
  if (!access) return json(403, { error: 'Not allowed.' });

  try {
    const business = access.businessId === user.id ? access.profile : await sb.getProfile(access.businessId);
    if (!business) return json(404, { error: 'We couldn\'t find that account.' });

    const recent = await sb.db('GET', `health_checks?select=*&business_id=eq.${encodeURIComponent(access.businessId)}&order=checked_at.desc&limit=1`);
    if (recent && recent[0] && Date.now() - new Date(recent[0].checked_at).getTime() < 5 * 60 * 1000) {
      return json(200, { check: recent[0], cached: true });
    }

    const result = await checkSite(business.domain);
    if (!result) return json(422, { error: 'Add your website\'s domain in Settings first.' });
    const [row] = await sb.db('POST', 'health_checks', { body: Object.assign({ business_id: access.businessId }, result), prefer: 'return=representation' });
    return json(200, { check: row, cached: false });
  } catch (e) {
    console.error('health-check', e.message);
    return json(502, { error: 'We couldn\'t run the check just now. Please try again in a few minutes.' });
  }
};
