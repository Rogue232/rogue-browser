// Admin -> Security: what the owner needs to see about sign-in and agreements, in one read.
//   requirement  whether admin accounts must use two-step sign-in (app_settings), and whether the
//                signed-in admin could turn it on now (two-step on, this session has the code, codes saved)
//   locks        sign-in pauses running now (an admin can clear one)
//   legal        clients who haven't accepted the current Terms and Privacy Policy, and from when the
//                portal shows them only the new terms
//   documents    every published version of the legal documents with its fingerprint
//   notice       the terms-change notice: who has been sent it and who is still waiting (netlify/lib/legal-notice.js)
//   deletions    accounts scheduled for deletion, with their dates
//   abuse        the block list, the limits in words (netlify/lib/abuse.js), the limits hit in the last
//                24 hours, and new accounts waiting for a check (netlify/lib/fake-account.js)
// Every read is optional: before the trust migration runs, the section reports itself unavailable.
const sb = require('./supabase');
const mfa = require('./mfa');
const { acceptance, current, VERSIONS } = require('./legal');
const legalNotice = require('./legal-notice');
const abuse = require('./abuse');

async function security(user, { db = sb.db, now = Date.now() } = {}) {
  const read = (path) => db('GET', path).then((r) => r || []).catch(() => null);
  const [locks, profiles, deletions, required, backupLeft] = await Promise.all([
    read(`auth_locks?select=lock_key,label,locked_until,level,locked_at&cleared_at=is.null&locked_until=gt.${encodeURIComponent(new Date(now).toISOString())}&order=locked_until.desc&limit=100`),
    read('profiles?select=id,email,business_name,plan_status,terms_version_accepted,privacy_version_accepted,legal_accepted_at,created_at&is_admin=eq.false&limit=5000'),
    read('deletion_requests?select=id,business_id,email,business_name,requested_at,plan_ends_at,export_until,delete_after,status,detail&status=eq.scheduled&order=delete_after.asc&limit=200'),
    mfa.adminMfaRequired({ db }),
    user && user.mfa_enrolled ? mfa.backupCodesLeft(user.id, { db }).catch(() => 0) : 0,
  ]);
  const dayAgo = encodeURIComponent(new Date(now - 24 * 3600 * 1000).toISOString());
  const [blocks, limited, flags] = await Promise.all([
    read('ip_blocks?select=ip,reason,blocked_at,blocked_by&lifted_at=is.null&order=blocked_at.desc&limit=200'),
    read(`audit_log?select=at,target,detail&kind=eq.abuse.limited&at=gt.${dayAgo}&order=at.desc&limit=50`),
    read('risk_flags?select=id,source_id,business_id,detail,opened_at&kind=eq.other&resolved_at=is.null&source_id=ilike.fake:*&order=opened_at.asc&limit=100'),
  ]);
  const byId = new Map((profiles || []).map((p) => [p.id, p]));
  const notice = await legalNotice.state({ db, now }).catch(() => null);
  // A client's 30 days run from the day their notice was sent; no notice yet means nobody is blocked.
  const noticeAt = (id) => (!notice || !notice.available ? undefined : (notice.sentAt[id] || null));
  const suspects = (flags || []).map((f) => {
    const p = byId.get(f.business_id) || {};
    return { id: f.business_id, email: p.email || '', business: p.business_name || '', created_at: p.created_at || f.opened_at, why: String(f.detail || '').replace(/\s*No welcome email was sent\..*$/, ''), gone: !p.email };
  });
  const legal = profiles == null ? null : profiles
    .map((p) => ({ id: p.id, business: p.business_name || '', email: p.email, plan_status: p.plan_status, accepted: { terms: p.terms_version_accepted, privacy: p.privacy_version_accepted, at: p.legal_accepted_at }, state: acceptance({ terms: p.terms_version_accepted, privacy: p.privacy_version_accepted }, new Date(now), { noticeAt: noticeAt(p.id) }) }))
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
    documents: VERSIONS,
    notice: notice ? { available: notice.available, key: notice.key, version: notice.version, sent: notice.sent, waiting: notice.waiting, effectiveIfSentToday: notice.effectiveIfSentToday } : null,
    deletions: deletions || [],
    abuse: {
      // false until the Dec 13 migration has run (no block list or counts to read yet)
      available: blocks != null,
      blocks: blocks || [],
      limits: abuse.describe(),
      limited: (limited || []).map((r) => ({ at: r.at, ip: abuse.cleanIp(r.target), detail: r.detail })),
      suspects,
    },
  };
}

module.exports = { security };
