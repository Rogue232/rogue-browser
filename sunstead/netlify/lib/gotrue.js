// Supabase Auth (GoTrue) calls the sign-in, two-step and account functions make on a person's behalf.
// Public calls use the anon key; admin calls use the service role and run on the server only.
// Every call takes an optional fetch (tests pass a stub). Errors come back as { error, status, code },
// never thrown, so callers can count a wrong password without a try/catch.

function cfg() {
  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) throw new Error('Supabase environment variables are not set');
  return { url: url.replace(/\/$/, ''), anon, service };
}

async function call(path, { method = 'GET', token, admin = false, body, fetchImpl = fetch } = {}) {
  const { url, anon, service } = cfg();
  const key = admin ? service : anon;
  const headers = { apikey: key, Authorization: `Bearer ${admin ? service : (token || anon)}`, 'Content-Type': 'application/json' };
  let res;
  try {
    res = await fetchImpl(`${url}/auth/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    return { error: 'Auth service unreachable', status: 0, code: 'network' };
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const d = data || {};
    return { error: d.msg || d.message || d.error_description || d.error || `Auth error ${res.status}`, status: res.status, code: d.error_code || d.code || d.error || null };
  }
  return { data, status: res.status };
}

// The claims of an access token. GoTrue has already checked the signature by the time this runs
// (userFromToken calls /auth/v1/user first), so this only reads them.
function claims(token) {
  try {
    const part = String(token || '').split('.')[1];
    return part ? JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) : {};
  } catch { return {}; }
}

// A wrong email or password: GoTrue answers 400 invalid_grant / invalid_credentials.
function isBadCredentials(r) {
  return r && r.status === 400 && /invalid_grant|invalid_credentials|Invalid login credentials/i.test(`${r.code} ${r.error}`);
}
function isUnconfirmed(r) {
  return r && /email_not_confirmed|Email not confirmed/i.test(`${r.code} ${r.error}`);
}

const passwordGrant = (email, password, o = {}) => call('token?grant_type=password', { method: 'POST', body: { email, password }, ...o });
const signUp = ({ email, password, data, redirectTo }, o = {}) =>
  call(`signup${redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : ''}`, { method: 'POST', body: { email, password, data }, ...o });
// The reset email, sent by Supabase with its own template. Called only from auth-recover, behind its limits.
const recover = (email, redirectTo, o = {}) =>
  call(`recover${redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : ''}`, { method: 'POST', body: { email }, ...o });
const getUser = (token, o = {}) => call('user', { token, ...o });
const updateUser = (token, body, o = {}) => call('user', { method: 'PUT', token, body, ...o });
const challenge = (token, factorId, o = {}) => call(`factors/${encodeURIComponent(factorId)}/challenge`, { method: 'POST', token, body: {}, ...o });
const verify = (token, factorId, challengeId, code, o = {}) =>
  call(`factors/${encodeURIComponent(factorId)}/verify`, { method: 'POST', token, body: { challenge_id: challengeId, code }, ...o });
const logout = (token, o = {}) => call('logout?scope=global', { method: 'POST', token, ...o });

// Admin (service role)
const adminGetUser = (id, o = {}) => call(`admin/users/${encodeURIComponent(id)}`, { admin: true, ...o });
// Admin: an invite (creates the user) or a magic link for an existing user, without Supabase sending
// any email: the caller emails the returned action_link itself. body: { type, email, data, redirect_to }.
const adminGenerateLink = (body, o = {}) => call('admin/generate_link', { method: 'POST', admin: true, body, ...o });
const adminUpdateUser = (id, body, o = {}) => call(`admin/users/${encodeURIComponent(id)}`, { method: 'PUT', admin: true, body, ...o });
const adminDeleteUser = (id, o = {}) => call(`admin/users/${encodeURIComponent(id)}`, { method: 'DELETE', admin: true, ...o });
const adminListFactors = (id, o = {}) => call(`admin/users/${encodeURIComponent(id)}/factors`, { admin: true, ...o });
const adminDeleteFactor = (id, factorId, o = {}) =>
  call(`admin/users/${encodeURIComponent(id)}/factors/${encodeURIComponent(factorId)}`, { method: 'DELETE', admin: true, ...o });

// Challenge then verify in one go (the same server makes both calls, so the IP check GoTrue applies
// to a challenge always matches). Returns the new aal2 session, or the error.
async function challengeAndVerify(token, factorId, code, o = {}) {
  const c = await challenge(token, factorId, o);
  if (c.error) return c;
  return verify(token, factorId, c.data && c.data.id, code, o);
}

const verifiedFactors = (user) => ((user && user.factors) || []).filter((f) => f.status === 'verified' && (f.factor_type || 'totp') === 'totp');

module.exports = {
  cfg, call, claims, isBadCredentials, isUnconfirmed,
  passwordGrant, signUp, recover, getUser, updateUser, challenge, verify, challengeAndVerify, logout,
  adminGetUser, adminUpdateUser, adminGenerateLink, adminDeleteUser, adminListFactors, adminDeleteFactor, verifiedFactors,
};
