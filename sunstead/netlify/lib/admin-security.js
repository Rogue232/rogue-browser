// Admin -> Security: what the owner needs to see about sign-in and agreements, in one read.
//   requirement  whether admin accounts must use two-step sign-in (app_settings), and whether the
//                signed-in admin could turn it on now (two-step on, this session has the code, codes saved)
//   locks        sign-in pauses running now (an admin can clear one)
//   legal        clients who haven't accepted the current Terms and Privacy Policy, and from when the
//                portal shows them only the new terms
//   deletions    accounts scheduled for deletion, with their dates
// Every read is optional: before the trust migration runs, the section reports itself unavailable.
const sb = require('./supabase');
const mfa = require('./mfa');
const { acceptance, current } = require('./legal');

async function security(user, { db = sb.db, now = Date.now() } = {}) {
  const read = (path) => db('GET', path).then((r) => r || []).catch(() => null);
  const [locks, profiles, deletions, required, backupLeft] = await Promise.all([
    read(`auth_locks?select=lock_key,label,locked_until,level,locked_at&cleared_at=is.null&locked_until=gt.${encodeURIComponent(new Date(now).toISOString())}&order=locked_until.desc&limit=100`),
    read('profiles?select=id,email,business_name,plan_status,terms_version_accepted,privacy_version_accepted,legal_accepted_at,created_at&is_admin=eq.false&limit=5000'),
    read('deletion_requests?select=id,business_id,email,business_name,requested_at,plan_ends_at,export_until,delete_after,status,detail&status=eq.scheduled&order=delete_after.asc&limit=200'),
    mfa.adminMfaRequired({ db }),
    user && user.mfa_enrolled ? mfa.backupCodesLeft(user.id, { db }).catch(() => 0) : 0,
  ]);
  const legal = profiles == null ? null : profiles
    .map((p) => ({ id: p.id, business: p.business_name || '', email: p.email, plan_status: p.plan_status, accepted: { terms: p.terms_version_accepted, privacy: p.privacy_version_accepted, at: p.legal_accepted_at }, state: acceptance({ terms: p.terms_version_accepted, privacy: p.privacy_version_accepted }, new Date(now)) }))
    .filter((p) => p.state.needed)
    .sort((a, b) => a.business.localeCompare(b.business));
  return {
    available: locks != null && profiles != null,
    current: current(),
    requirement: {
      on: required,
      me: { enrolled: !!(user && user.mfa_enrolled), aal: user ? user.aal : null, backup_left: backupLeft },
      canTurnOn: !!(user && user.mfa_enrolled && user.aal === 'aal2' && backupLeft > 0),
    },
    locks: (locks || []).map((l) => ({ key: l.lock_key, who: l.label || (l.lock_key.startsWith('ip:') ? l.lock_key.slice(3) : 'unknown account'), kind: l.lock_key.startsWith('ip:') ? 'ip' : 'account', until: l.locked_until, level: l.level })),
    legal,
    deletions: deletions || [],
  };
}

module.exports = { security };
