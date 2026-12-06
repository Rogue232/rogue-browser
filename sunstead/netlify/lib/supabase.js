// Thin wrappers over Supabase REST and Auth endpoints. Uses the service role on the server only.

function cfg() {
  const url = process.env.SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !service || !anon) throw new Error('Supabase environment variables are not set');
  return { url: url.replace(/\/$/, ''), service, anon };
}

async function db(method, path, { body, prefer } = {}) {
  const { url, service } = cfg();
  const headers = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${url}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error((json && (json.message || json.hint)) || `Database error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

// Returns the Supabase user for a bearer token, or null.
async function userFromToken(token) {
  if (!token) return null;
  const { url, anon } = cfg();
  const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  return res.json();
}

async function getProfile(id) {
  const rows = await db('GET', `profiles?id=eq.${encodeURIComponent(id)}&select=*`);
  return rows && rows[0] ? rows[0] : null;
}

async function updateProfile(id, patch) {
  const rows = await db('PATCH', `profiles?id=eq.${encodeURIComponent(id)}`, { body: patch, prefer: 'return=representation' });
  return rows && rows[0];
}

// Admin: create an invited user. Supabase emails them a set-password link.
async function inviteUser(email, data, redirectTo) {
  const { url, service } = cfg();
  const res = await fetch(`${url}/auth/v1/invite`, {
    method: 'POST',
    headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, data, redirect_to: redirectTo }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json.msg || json.message || json.error_description || `Invite failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return json;
}

module.exports = { db, userFromToken, getProfile, updateProfile, inviteUser };
