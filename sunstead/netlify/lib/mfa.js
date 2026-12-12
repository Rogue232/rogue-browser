// Two-step sign-in (TOTP through Supabase Auth MFA) and what Sunstead adds around it:
//   - backup codes: ten one-time codes made when an authenticator is first confirmed, shown once,
//     stored only as scrypt hashes (Supabase has no backup codes of its own);
//   - step-up: email change, password change, billing, export and deletion need a fresh code (accounts
//     with two-step) or the password again (accounts without) from the last 10 minutes;
//   - the admin requirement: app_settings.admin_mfa_required, 'off' until the owner turns it on.
const crypto = require('node:crypto');
const sb = require('./supabase');

const BACKUP_COUNT = 10;
const STEP_UP_MS = 10 * 60 * 1000;
// No 0/o, 1/l/i: a code read off paper is typed right the first time.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

const enc = encodeURIComponent;

function newCode() {
  const bytes = crypto.randomBytes(10);
  let s = '';
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}
const normalize = (code) => String(code || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function hashCode(code, salt = crypto.randomBytes(16)) {
  const h = crypto.scryptSync(normalize(code), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
function matches(code, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = crypto.scryptSync(normalize(code), Buffer.from(salt, 'base64'), want.length, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// Replaces any earlier codes with ten new ones. Returns the plain codes: shown once, never stored.
async function createBackupCodes(userId, { db = sb.db } = {}) {
  const codes = Array.from({ length: BACKUP_COUNT }, newCode);
  await db('DELETE', `mfa_backup_codes?user_id=eq.${enc(userId)}`);
  await db('POST', 'mfa_backup_codes', { body: codes.map((c) => ({ user_id: userId, code_hash: hashCode(c) })), prefer: 'return=minimal' });
  return codes;
}

async function backupCodesLeft(userId, { db = sb.db } = {}) {
  const rows = await db('GET', `mfa_backup_codes?select=id&user_id=eq.${enc(userId)}&used_at=is.null`);
  return (rows || []).length;
}

// Uses one code if it matches an unused one. true / false.
async function useBackupCode(userId, code, { db = sb.db, now = Date.now() } = {}) {
  if (normalize(code).length !== 10) return false;
  const rows = await db('GET', `mfa_backup_codes?select=id,code_hash&user_id=eq.${enc(userId)}&used_at=is.null`);
  const hit = (rows || []).find((r) => matches(code, r.code_hash));
  if (!hit) return false;
  await db('PATCH', `mfa_backup_codes?id=eq.${enc(hit.id)}&used_at=is.null`, { body: { used_at: new Date(now).toISOString() }, prefer: 'return=minimal' });
  return true;
}

async function deleteBackupCodes(userId, { db = sb.db } = {}) {
  await db('DELETE', `mfa_backup_codes?user_id=eq.${enc(userId)}`);
}

// ---- step-up
const stepUpMethod = (user) => (user && user.mfa_enrolled ? 'totp' : 'password');

async function grantStepUp(userId, method, { db = sb.db, now = Date.now() } = {}) {
  await db('POST', 'auth_step_ups?on_conflict=user_id', {
    body: { user_id: userId, method, until: new Date(now + STEP_UP_MS).toISOString() },
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

// A step-up counts only if it was made the way this account needs now (a password step-up made before
// two-step was turned on doesn't count for an account that now has it).
async function hasStepUp(user, { db = sb.db, now = Date.now() } = {}) {
  const rows = await db('GET', `auth_step_ups?select=method,until&user_id=eq.${enc(user.id)}&limit=1`);
  const r = rows && rows[0];
  return !!(r && Date.parse(r.until) > now && (r.method === 'totp' || stepUpMethod(user) === 'password'));
}

// For a function guarding a sensitive action: null when allowed, else the 403 body the portal reads
// to open the step-up sheet and retry.
async function stepUpGate(user, opts) {
  if (await hasStepUp(user, opts)) return null;
  return { error: 'step_up_required', step_up: stepUpMethod(user) };
}

// ---- the admin requirement
async function adminMfaRequired({ db = sb.db } = {}) {
  try {
    const rows = await db('GET', 'app_settings?select=value&key=eq.admin_mfa_required&limit=1');
    return !!(rows && rows[0] && rows[0].value === 'on');
  } catch (e) {
    // Before the trust migration the table doesn't exist (404): the requirement can't be on yet.
    // Any other failure keeps admin pages closed rather than guessing.
    return e && e.status === 404 ? false : true;
  }
}

// An admin session counts as admin: always when the requirement is off, only with the code when on.
async function adminSessionOk(user, opts) {
  return !!user && (user.aal === 'aal2' || !(await adminMfaRequired(opts)));
}

module.exports = {
  adminSessionOk,
  BACKUP_COUNT, STEP_UP_MS, newCode, normalize, hashCode, matches,
  createBackupCodes, backupCodesLeft, useBackupCode, deleteBackupCodes,
  stepUpMethod, grantStepUp, hasStepUp, stepUpGate, adminMfaRequired,
};
