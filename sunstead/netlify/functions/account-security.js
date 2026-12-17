// Account security and agreements for the signed-in owner (portal Account -> Security, and the banners).
//
// GET  -> { email, mfa: { enrolled, factors, backup_left }, nudge: first|monthly|null, legal, deletion,
//           step_up: { method, until }, admin: { is_admin, mfa_required } }
//         Accepts a password-only session of an account with two-step sign-in (aal1) and then answers
//         only { mfa_challenge: true, factors }, so the portal knows to ask for the code.
// POST { action }
//   step_up { code, factor_id } | { password }  a fresh code (two-step accounts) or the password again
//   nudge_dismiss                                the 2FA offer: "Not now" (asked again in 30 days)
//   legal_accept { agree: true }                 the updated Terms and Privacy Policy (consent record)
//   password { password }                        needs a step-up
//   email { email }                              needs a step-up; Supabase confirms the new address
//   mfa_disable { factor_id }                    needs a code step-up; refused for admins once required
//   backup_regenerate                            needs a step-up; ten new codes, the old ones stop working
const gotrue = require('../lib/gotrue');
const guard = require('../lib/auth-guard');
const mfa = require('../lib/mfa');
const consent = require('../lib/consent');
const agreements = require('../lib/agreements');
const sb = require('../lib/supabase');
const { acceptance, current, CONSENT_TEXT, noticeKey } = require('../lib/legal');
const NOTICE = () => noticeKey();
const { audit } = require('../lib/audit');
const { notify } = require('../lib/security-email');
const { json, bearer, parseBody } = require('../lib/http');
const abuse = require('../lib/abuse');

const NUDGE_MS = 30 * 86400000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const enc = encodeURIComponent;

function nudgeFor(profile, user, now) {
  if (user.mfa_enrolled) return null;
  if (!profile.mfa_nudged_at) return 'first';
  return now - Date.parse(profile.mfa_nudged_at) > NUDGE_MS ? 'monthly' : null;
}

async function status(user, profile, db, now) {
  const [backupLeft, stepRows, deletions, required, notices] = await Promise.all([
    user.mfa_enrolled ? mfa.backupCodesLeft(user.id, { db }) : 0,
    db('GET', `auth_step_ups?select=method,until&user_id=eq.${enc(user.id)}&limit=1`).catch(() => []),
    db('GET', `deletion_requests?select=id,status,requested_at,plan_ends_at,export_until,delete_after&business_id=eq.${enc(user.id)}&status=eq.scheduled&limit=1`).catch(() => []),
    profile.is_admin ? mfa.adminMfaRequired({ db }) : false,
    // The notice of the current versions, if this client was sent one: the 30 days run from that email.
    db('GET', `legal_notices?select=sent_at&client_id=eq.${enc(user.id)}&notice=eq.${enc(NOTICE())}&order=sent_at.desc&limit=1`).catch(() => undefined),
  ]);
  // No table yet (before the migration): the clock runs from the publish date, as it always did. A table
  // with no row for this client: they have not been told yet, so the banner shows and nothing blocks.
  const noticeAt = notices === undefined ? undefined : notices && notices[0] ? notices[0].sent_at : null;
  const step = stepRows && stepRows[0];
  return {
    email: user.email,
    mfa: {
      enrolled: !!user.mfa_enrolled,
      factors: gotrue.verifiedFactors(user).map((f) => ({ id: f.id, friendly_name: f.friendly_name || 'Authenticator app', created_at: f.created_at })),
      backup_left: backupLeft,
    },
    nudge: nudgeFor(profile, user, now),
    legal: { ...acceptance({ terms: profile.terms_version_accepted, privacy: profile.privacy_version_accepted }, new Date(now), { noticeAt }), current: current() },
    deletion: (deletions && deletions[0]) || null,
    step_up: { method: mfa.stepUpMethod(user), until: step && Date.parse(step.until) > now && (step.method === 'totp' || !user.mfa_enrolled) ? step.until : null },
    admin: { is_admin: !!profile.is_admin, mfa_required: !!required },
  };
}

exports.handler = async (event, context, deps = {}) => {
  const token = bearer(event);
  const user = await (deps.userFromToken || sb.userFromToken)(token, { allowAal1: true });
  if (!user) return json(401, { error: 'signed_out' });
  const db = deps.db || sb.db;
  const now = deps.now || Date.now();
  const G = deps.gotrue || gotrue;
  const send = deps.notify || notify;

  if (user.mfa_enrolled && user.aal !== 'aal2') {
    // Password only, on an account with two-step sign-in: nothing but what the code screen needs.
    return json(event.httpMethod === 'GET' ? 200 : 403, { mfa_challenge: true, factors: gotrue.verifiedFactors(user).map((f) => ({ id: f.id, friendly_name: f.friendly_name || 'Authenticator app' })) });
  }
  const profile = await sb.getProfile(user.id);
  if (!profile) return json(404, { error: 'no_profile' });

  if (event.httpMethod === 'GET') return json(200, await status(user, profile, db, now));
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const b = parseBody(event) || {};
  const ip = guard.clientIp(event);
  const account = guard.accountKey(user.email);

  if (b.action === 'nudge_dismiss') {
    await db('PATCH', `profiles?id=eq.${enc(user.id)}`, { body: { mfa_nudged_at: new Date(now).toISOString() }, prefer: 'return=minimal' });
    return json(200, { ok: true });
  }

  if (b.action === 'legal_accept') {
    if (b.agree !== true) return json(400, { error: 'agree_required' });
    const versions = current();
    await consent.record({
      surface: 'reaccept', businessId: user.id, userId: user.id, email: user.email, text: CONSENT_TEXT.reaccept, versions,
      ip, userAgent: guard.userAgent(event), sourceRef: `reaccept:${user.id}:${versions.terms}:${versions.privacy}`,
    }, { db });
    await agreements.accepted({
      clientId: user.id, userId: user.id, email: user.email, method: 'portal', versions, detail: CONSENT_TEXT.reaccept,
      ip, userAgent: guard.userAgent(event), sourceRef: `reaccept:${user.id}:${versions.terms}:${versions.privacy}`, at: new Date(now).toISOString(),
    }, { db });
    await consent.markAccepted(user.id, versions, { db, now });
    await audit({ station: 'CONSENT', kind: 'consent.reaccept', outcome: 'done', actor: user.id, businessId: user.id, detail: `Terms ${versions.terms}, Privacy ${versions.privacy}` });
    return json(200, { ok: true, versions });
  }

  if (b.action === 'step_up') {
    const lock = await guard.check(db, { account, ip }, now);
    if (lock.locked) return json(429, { error: 'paused', until: lock.until, wait: guard.waitText(lock.until, now) });
    let ok = false;
    let session = null;
    if (user.mfa_enrolled) {
      const code = String(b.code || '').replace(/\s/g, '');
      const factor = gotrue.verifiedFactors(user).find((f) => f.id === b.factor_id) || gotrue.verifiedFactors(user)[0];
      if (!/^\d{6}$/.test(code) || !factor) return json(400, { error: 'code_format' });
      const r = await G.challengeAndVerify(token, factor.id, code);
      if (r.error && (r.status === 0 || r.status >= 500)) return json(502, { error: 'unavailable' });
      ok = !r.error;
      session = ok ? r.data : null;
    } else {
      const r = await G.passwordGrant(user.email, String(b.password || ''));
      if (r.error && !G.isBadCredentials(r)) return json(r.status === 429 ? 429 : 502, { error: r.status === 429 ? 'rate_limited' : 'unavailable' });
      ok = !r.error;
    }
    const out = await guard.record(db, { kind: 'step_up', account, userId: user.id, ip, ok, label: user.email }, now);
    if (!ok) {
      await audit({ station: 'AUTH', kind: 'auth.mfa_failed', outcome: 'refused', actor: user.id, businessId: user.id, target: ip, detail: `step-up: wrong ${user.mfa_enrolled ? 'code' : 'password'}` });
      if (out.locked) {
        const wait = guard.waitText(out.until, now);
        await audit({ station: 'AUTH', kind: 'auth.locked', outcome: 'held', actor: 'system', businessId: user.id, target: user.email, detail: `sign-in paused for ${wait} (level ${out.level}, ${out.scope})` });
        if (out.scope === 'account') await send(user.email, 'paused', { until: out.until, minutes: wait });
        return json(429, { error: 'paused', until: out.until, wait });
      }
      return json(401, { error: user.mfa_enrolled ? 'bad_code' : 'bad_password', remaining: out.remaining <= 2 ? out.remaining : null });
    }
    const method = mfa.stepUpMethod(user);
    await mfa.grantStepUp(user.id, method, { db, now });
    return json(200, { ok: true, method, until: new Date(now + mfa.STEP_UP_MS).toISOString(), session: session ? { access_token: session.access_token, refresh_token: session.refresh_token, expires_in: session.expires_in, expires_at: session.expires_at } : null });
  }

  // Everything below changes how the account signs in: a fresh step-up first.
  const gate = await mfa.stepUpGate(user, { db, now });
  if (gate) return json(403, gate);

  // Each of these sends an email (a confirmation to a new address, or a notice): a signed-in account
  // can't be used to fire them without end. Thresholds: netlify/lib/abuse.js.
  const limited = { password: 'account.password', email: 'account.email', mfa_disable: 'account.mfa', backup_regenerate: 'account.mfa' }[b.action];
  if (limited) {
    const stop = await (deps.abuse || abuse).gate(event, limited, { account: user.id, ip }, { db, now, failOpen: true, actor: user.id });
    if (stop) return stop;
  }

  if (b.action === 'password') {
    const password = String(b.password || '');
    if (password.length < 8) return json(400, { error: 'weak_password' });
    const r = await G.adminUpdateUser(user.id, { password });
    if (r.error) return json(/password/i.test(r.error) ? 400 : 502, { error: /password/i.test(r.error) ? 'weak_password' : 'unavailable' });
    await audit({ station: 'ACCOUNT', kind: 'password.changed', outcome: 'done', actor: user.id, businessId: user.id, target: user.email, detail: 'changed in the portal after a step-up' });
    await send(user.email, 'passwordChanged');
    return json(200, { ok: true });
  }

  if (b.action === 'email') {
    const email = String(b.email || '').trim().toLowerCase();
    if (!EMAIL.test(email) || email === String(user.email).toLowerCase()) return json(400, { error: 'bad_email' });
    const r = await G.updateUser(token, { email });
    if (r.error) return json(/already|registered|exists/i.test(r.error) ? 409 : 502, { error: /already|registered|exists/i.test(r.error) ? 'email_taken' : 'unavailable' });
    await audit({ station: 'ACCOUNT', kind: 'email.change_requested', outcome: 'done', actor: user.id, businessId: user.id, target: user.email, detail: 'new address awaits confirmation' });
    await send(user.email, 'emailChangeRequested', { to: email });
    return json(200, { ok: true, pending: email });
  }

  if (b.action === 'mfa_disable') {
    if (!user.mfa_enrolled) return json(400, { error: 'not_enrolled' });
    if (profile.is_admin && await mfa.adminMfaRequired({ db })) return json(409, { error: 'admin_requires_mfa' });
    const factors = gotrue.verifiedFactors(user);
    for (const f of factors) {
      const d = await G.adminDeleteFactor(user.id, f.id);
      if (d.error && d.status !== 404) return json(502, { error: 'unavailable' });
    }
    await mfa.deleteBackupCodes(user.id, { db });
    await db('DELETE', `auth_step_ups?user_id=eq.${enc(user.id)}`).catch(() => null);
    await audit({ station: 'ACCOUNT', kind: 'mfa.disabled', outcome: 'done', actor: user.id, businessId: user.id, target: user.email, detail: 'turned off in the portal after a code step-up' });
    await send(user.email, 'mfaOff');
    return json(200, { ok: true });
  }

  if (b.action === 'backup_regenerate') {
    if (!user.mfa_enrolled) return json(400, { error: 'not_enrolled' });
    const codes = await mfa.createBackupCodes(user.id, { db });
    await audit({ station: 'ACCOUNT', kind: 'mfa.backup_codes', outcome: 'done', actor: user.id, businessId: user.id, target: user.email, detail: `${codes.length} new backup codes; the old ones stopped working` });
    return json(200, { backup_codes: codes });
  }

  return json(400, { error: 'unknown_action' });
};
