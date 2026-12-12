// Who may act on which business. A business is the owner's profile id.
// Owner OR staff (team_members) may read and work with business data; billing,
// plan changes and account settings stay owner-only (enforced by the callers).
const sb = require('./supabase');

// Returns { businessId, role: 'owner' | 'staff' | 'admin', user, profile } or null.
async function resolveBusiness(user, requestedId) {
  if (!user) return null;
  const profile = await sb.getProfile(user.id);
  if (!profile) return null;
  const businessId = requestedId || user.id;
  if (businessId === user.id) return { businessId, role: 'owner', user, profile };
  // An admin acts as admin only with the code entered when the owner has turned the admin requirement on.
  if (profile.is_admin && (user.aal === 'aal2' || !(await require('./mfa').adminMfaRequired()))) return { businessId, role: 'admin', user, profile };
  const rows = await sb.db('GET', `team_members?select=role&business_id=eq.${encodeURIComponent(businessId)}&user_id=eq.${encodeURIComponent(user.id)}`);
  if (rows && rows[0]) return { businessId, role: rows[0].role === 'owner' ? 'owner' : 'staff', user, profile };
  return null;
}

function isOwnerOrAdmin(access) {
  return !!access && (access.role === 'owner' || access.role === 'admin');
}

module.exports = { resolveBusiness, isOwnerOrAdmin };
