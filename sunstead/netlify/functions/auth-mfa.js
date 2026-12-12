// Two-step sign-in codes. Takes a password-only session (aal1), so it's the one place besides
// account-security's status read that accepts one. Every wrong code counts toward the same cooldown as
// wrong passwords (netlify/lib/auth-guard.js).
//
// POST { action: 'verify', factor_id, code, purpose }   purpose: signin | enroll | step_up
//   -> { session }   the upgraded (aal2) session. The first confirmed code of a new authenticator turns
//      two-step sign-in on and returns { backup_codes } once: ten one-time codes, stored only hashed.
// POST { action: 'backup', code }
//   -> { reenroll: true }   a backup code signs in without the phone: it removes the lost authenticator
//      and the portal walks the owner through setting up a new one straight away.
const gotrue = require('../lib/gotrue');
const guard = require('../lib/auth-guard');
const mfa = require('../lib/mfa');
const sb = require('../lib/supabase');
const { audit } = require('../lib/audit');
const { notify } = require('../lib/security-email');
const { json, bearer, parseBody } = require('../lib/http');

const CODE = /^\d{6}$/;

function sessionOut(d) {
  return { access_token: d.access_token, refresh_token: d.refresh_token, expires_in: d.expires_in, expires_at: d.expires_at, token_type: d.token_type };
}

async function miss(db, ctx, kind, now) {
  const out = await guard.record(db, { kind, account: ctx.account, userId: ctx.user.id, ip: ctx.ip, ok: false, label: ctx.user.email }, now);
  await audit({ station: 'AUTH', kind: 'auth.mfa_failed', outcome: 'refused', actor: ctx.user.id, businessId: ctx.user.id, target: ctx.ip, detail: kind === 'backup' ? 'wrong backup code' : 'wrong code' });
  if (out.locked) {
    const wait = guard.waitText(out.until, now);
    await audit({ station: 'AUTH', kind: 'auth.locked', outcome: 'held', actor: 'system', businessId: ctx.user.id, target: ctx.user.email, detail: `sign-in paused for ${wait} (level ${out.level}, ${out.scope})` });
    if (out.scope === 'account') await ctx.notify(ctx.user.email, 'paused', { until: out.until, minutes: wait });
    return json(429, { error: 'paused', until: out.until, wait });
  }
  return json(401, { error: kind === 'backup' ? 'bad_backup_code' : 'bad_code', remaining: out.remaining <= 2 ? out.remaining : null });
}

exports.handler = async (event, context, deps = {}) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const token = bearer(event);
  const user = await (deps.userFromToken || sb.userFromToken)(token, { allowAal1: true });
  if (!user) return json(401, { error: 'signed_out' });
  const b = parseBody(event) || {};
  const db = deps.db || sb.db;
  const now = deps.now || Date.now();
  const G = deps.gotrue || gotrue;
  const ctx = { user, account: guard.accountKey(user.email), ip: guard.clientIp(event), notify: deps.notify || notify };

  const lock = await guard.check(db, { account: ctx.account, ip: ctx.ip }, now);
  if (lock.locked) return json(429, { error: 'paused', until: lock.until, wait: guard.waitText(lock.until, now) });

  if (b.action === 'verify') {
    const code = String(b.code || '').replace(/\s/g, '');
    const factor = (user.factors || []).find((f) => f.id === b.factor_id && (f.factor_type || 'totp') === 'totp');
    if (!factor) return json(400, { error: 'unknown_factor' });
    if (!CODE.test(code)) return json(400, { error: 'code_format' });
    const enrolling = factor.status !== 'verified';
    const r = await G.challengeAndVerify(token, factor.id, code);
    if (r.error) {
      if (r.status === 429) return json(429, { error: 'rate_limited' });
      if (r.status >= 500 || r.status === 0) return json(502, { error: 'unavailable' });
      return miss(db, ctx, b.purpose === 'step_up' ? 'step_up' : 'totp', now);
    }
    await guard.record(db, { kind: b.purpose === 'step_up' ? 'step_up' : 'totp', account: ctx.account, userId: user.id, ip: ctx.ip, ok: true }, now);
    await audit({ station: 'AUTH', kind: 'auth.mfa_verified', outcome: 'done', actor: user.id, businessId: user.id, target: ctx.ip, detail: enrolling ? 'enroll' : (b.purpose || 'signin') });
    const out = { session: sessionOut(r.data) };
    if (enrolling) {
      out.backup_codes = await mfa.createBackupCodes(user.id, { db });
      await audit({ station: 'ACCOUNT', kind: 'mfa.enrolled', outcome: 'done', actor: user.id, businessId: user.id, target: user.email, detail: `two-step sign-in on (${factor.friendly_name || 'authenticator app'}); ${mfa.BACKUP_COUNT} backup codes issued` });
      await ctx.notify(user.email, 'mfaOn');
    }
    if (b.purpose === 'step_up' || enrolling) await mfa.grantStepUp(user.id, 'totp', { db, now });
    return json(200, out);
  }

  if (b.action === 'backup') {
    if (!user.mfa_enrolled) return json(400, { error: 'not_enrolled' });
    const ok = await mfa.useBackupCode(user.id, b.code, { db, now });
    if (!ok) return miss(db, ctx, 'backup', now);
    await guard.record(db, { kind: 'backup', account: ctx.account, userId: user.id, ip: ctx.ip, ok: true }, now);
    const listed = await G.adminListFactors(user.id);
    const factors = (listed.data && (listed.data.factors || listed.data)) || user.factors || [];
    for (const f of [].concat(factors)) {
      if ((f.factor_type || 'totp') !== 'totp') continue;
      const d = await G.adminDeleteFactor(user.id, f.id);
      if (d.error && d.status !== 404) {
        await audit({ station: 'ACCOUNT', kind: 'mfa.recovered', outcome: 'failed', actor: user.id, businessId: user.id, target: user.email, detail: `backup code used; removing the authenticator failed: ${d.error}` });
        return json(502, { error: 'unavailable' });
      }
    }
    await mfa.deleteBackupCodes(user.id, { db });
    // The portal walks them through a new authenticator now; if they leave first, the offer comes back
    // at the next sign-in instead of in a month.
    await db('PATCH', `profiles?id=eq.${encodeURIComponent(user.id)}`, { body: { mfa_nudged_at: null }, prefer: 'return=minimal' }).catch(() => null);
    await audit({ station: 'ACCOUNT', kind: 'mfa.recovered', outcome: 'done', actor: user.id, businessId: user.id, target: user.email, detail: 'backup code used; authenticator removed; new setup required' });
    await ctx.notify(user.email, 'backupUsed', { left: 0 });
    return json(200, { reenroll: true });
  }

  return json(400, { error: 'unknown_action' });
};
