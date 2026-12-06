// Auto-provisioning for website analytics: when a plan activates, the client's analytics
// site is created for them (no manual "turn on" tap needed) as long as their account has a
// domain on file. The one-line tracking snippet still has to be added to their website —
// for Sunstead-built sites that happens during the site build/hookup.
//
// This must NEVER break a payment flow: every failure is caught, logged, and reported in the
// return value instead of thrown. Callers (applyPaidCheckout, the Stripe webhook) just await it.
const sb = require('./supabase');
const A = require('./analytics');
const { normalizeDomain } = require('./domain');
const { logActivity } = require('./activity');

// account: a profile row (id, plan, plan_status, domain). Returns { created, reason? }.
async function ensureAnalyticsSite(account) {
  try {
    if (!account || !account.id) return { created: false, reason: 'no_account' };
    const rows = await sb.db('GET', `analytics_sites?select=id&business_id=eq.${encodeURIComponent(account.id)}`);
    const existing = rows && rows[0] ? rows[0] : null;
    const domain = A.shouldProvisionAnalytics(account, existing, normalizeDomain(account.domain));
    if (!domain) return { created: false, reason: existing ? 'already_on' : 'not_eligible' };
    await sb.db('POST', 'analytics_sites', {
      body: { business_id: account.id, site_key: A.newSiteKey(), domain, allowed_origins: A.originsForDomain(domain) },
      prefer: 'return=minimal',
    });
    await logActivity(account.id, 'analytics_on', 'Website analytics turned on automatically with your plan').catch(() => {});
    return { created: true };
  } catch (e) {
    console.error('ensureAnalyticsSite failed', account && account.id, e.message);
    return { created: false, reason: 'error' };
  }
}

module.exports = { ensureAnalyticsSite };
