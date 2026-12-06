// Website analytics settings for a business: get the site key + install snippet, turn analytics on,
// or update the allowed origins / timezone / service-page patterns.
// Owner or staff may read; owner or admin may change. Admins may act on any business (business_id).
const sb = require('../lib/supabase');
const { canSubmit } = require('../lib/validate');
const { resolveBusiness, isOwnerOrAdmin } = require('../lib/access');
const { logActivity } = require('../lib/activity');
const { siteUrl } = require('../lib/email');
const { normalizeDomain } = require('../lib/domain');
const A = require('../lib/analytics');
const { json, bearer, parseBody } = require('../lib/http');

const FIELDS = 'id,site_key,domain,allowed_origins,timezone,service_patterns,daily_cap,created_at,updated_at';

function present(site) {
  if (!site) return null;
  return Object.assign({}, site, {
    snippet: `<script async src="${siteUrl()}/ss.js" data-site="${site.site_key}"></script>`,
  });
}

async function siteFor(businessId) {
  const rows = await sb.db('GET', `analytics_sites?select=${FIELDS}&business_id=eq.${encodeURIComponent(businessId)}`);
  return rows && rows[0] ? rows[0] : null;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const body = parseBody(event) || {};
  const access = await resolveBusiness(user, body.business_id || null);
  if (!access) return json(403, { error: 'Not allowed.' });

  try {
    const action = body.action || 'get';
    const existing = await siteFor(access.businessId);

    if (action === 'get') return json(200, { site: present(existing), role: access.role });

    if (!isOwnerOrAdmin(access)) return json(403, { error: 'Only the account owner can change analytics settings.' });

    if (action === 'create') {
      if (existing) return json(200, { site: present(existing), created: false });
      const business = access.businessId === user.id ? access.profile : await sb.getProfile(access.businessId);
      if (!business) return json(404, { error: 'We couldn\'t find that account.' });
      if (access.role !== 'admin' && !canSubmit(business)) {
        return json(403, { error: 'Website analytics comes with an active plan — pick one and it\'s included.', code: 'plan_required' });
      }
      const domain = normalizeDomain(business.domain);
      if (!domain) return json(422, { error: 'Add your website\'s domain in Settings first, then turn on analytics.' });
      const [row] = await sb.db('POST', 'analytics_sites', {
        body: { business_id: access.businessId, site_key: A.newSiteKey(), domain, allowed_origins: A.originsForDomain(domain) },
        prefer: 'return=representation',
      });
      await logActivity(access.businessId, 'analytics_on', 'Website analytics turned on');
      return json(200, { site: present(row), created: true });
    }

    if (action === 'update') {
      if (!existing) return json(404, { error: 'Turn on analytics first.' });
      const patch = {};
      if (body.allowed_origins !== undefined) {
        if (!Array.isArray(body.allowed_origins) || body.allowed_origins.length > 10) return json(422, { error: 'Add up to 10 website addresses.' });
        const origins = body.allowed_origins.map(A.normalizeOrigin);
        if (origins.some((o) => !o)) return json(422, { error: 'Each address must look like https://yourbusiness.com.' });
        patch.allowed_origins = Array.from(new Set(origins));
      }
      if (body.timezone !== undefined) {
        if (!A.validTimeZone(body.timezone)) return json(422, { error: 'Pick a valid timezone, like America/New_York.' });
        patch.timezone = body.timezone;
      }
      if (body.service_patterns !== undefined) {
        const p = A.cleanPatterns(body.service_patterns);
        if (!p) return json(422, { error: 'Service pages should be paths like /services.' });
        patch.service_patterns = p;
      }
      if (!Object.keys(patch).length) return json(422, { error: 'Nothing to change.' });
      patch.updated_at = new Date().toISOString();
      const [row] = await sb.db('PATCH', `analytics_sites?id=eq.${encodeURIComponent(existing.id)}`, { body: patch, prefer: 'return=representation' });
      return json(200, { site: present(row) });
    }

    return json(422, { error: 'Unknown action.' });
  } catch (e) {
    console.error('analytics-site', e.message);
    return json(502, { error: 'Analytics settings are unavailable right now. Please try again in a minute.' });
  }
};
