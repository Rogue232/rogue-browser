// Portal sign-in (email and password). The sign-in page posts here instead of straight to Supabase Auth
// so wrong passwords are counted: 5 misses pause the account for 15 minutes (then 1 hour, then 4 hours
// within a day), 30 misses from one IP pause that IP (netlify/lib/auth-guard.js). The owner of the
// account is emailed when a pause starts. Answers never say whether an email has an account.
//
// A correct password returns the Supabase session (aal1). If the account has two-step sign-in, the
// response says so and the page asks for the code next (auth-mfa); until then every server function
// and every table refuses the session.
const gotrue = require('../lib/gotrue');
const guard = require('../lib/auth-guard');
const sb = require('../lib/supabase');
const { audit } = require('../lib/audit');
const { notify } = require('../lib/security-email');
const { json, parseBody } = require('../lib/http');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sessionOut(d) {
  return { access_token: d.access_token, refresh_token: d.refresh_token, expires_in: d.expires_in, expires_at: d.expires_at, token_type: d.token_type };
}

async function accountByEmail(email) {
  const rows = await sb.db('GET', `profiles?select=id,email&email=ilike.${encodeURIComponent(email)}&limit=1`).catch(() => []);
  return (rows && rows[0]) || null;
}

exports.handler = async (event, context, deps = {}) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const b = parseBody(event);
  const email = String((b && b.email) || '').trim().toLowerCase().slice(0, 320);
  const password = String((b && b.password) || '');
  if (!EMAIL.test(email) || !password) return json(400, { error: 'missing' });

  const db = deps.db || sb.db;
  const now = deps.now || Date.now();
  const account = guard.accountKey(email);
  const ip = guard.clientIp(event);

  // A connection the owner has blocked (Owner view → Security) gets no sign-in at all.
  const blocked = await require('../lib/abuse').blockedResponse(event, db);
  if (blocked) return blocked;

  const lock = await guard.check(db, { account, ip }, now);
  if (lock.locked) return json(429, { error: 'paused', until: lock.until, wait: guard.waitText(lock.until, now) });

  const r = await (deps.passwordGrant || gotrue.passwordGrant)(email, password);
  if (!r.error) {
    const user = r.data.user || {};
    await guard.record(db, { kind: 'password', account, userId: user.id, ip, ok: true }, now);
    const factors = gotrue.verifiedFactors(user).map((f) => ({ id: f.id, friendly_name: f.friendly_name || 'Authenticator app' }));
    await audit({ station: 'AUTH', kind: 'auth.login', outcome: 'done', actor: user.id, businessId: user.id, target: ip, detail: `${factors.length ? 'password ok, code next' : 'signed in'} · ${guard.userAgent(event) || 'unknown browser'}`.slice(0, 300) });
    return json(200, { session: sessionOut(r.data), mfa: factors.length ? { required: true, factors } : { required: false } });
  }
  if (gotrue.isUnconfirmed(r)) return json(403, { error: 'unconfirmed' });
  if (!gotrue.isBadCredentials(r)) {
    if (r.status === 429) return json(429, { error: 'rate_limited' });
    console.error('auth-login', r.status, r.error);
    return json(502, { error: 'unavailable' });
  }

  const known = await accountByEmail(email);
  const out = await guard.record(db, { kind: 'password', account, userId: known && known.id, ip, ok: false, label: known ? known.email : null }, now);
  await audit({ station: 'AUTH', kind: 'auth.login_failed', outcome: 'refused', actor: known ? known.id : 'unknown', businessId: known ? known.id : null, target: ip, detail: 'wrong email or password' });
  if (out.locked) {
    const wait = guard.waitText(out.until, now);
    await audit({ station: 'AUTH', kind: 'auth.locked', outcome: 'held', actor: 'system', businessId: known ? known.id : null, target: out.scope === 'ip' ? ip : (known ? known.email : 'unknown account'), detail: `sign-in paused for ${wait} (level ${out.level}, ${out.scope})` });
    if (known && out.scope === 'account') await (deps.notify || notify)(known.email, 'paused', { until: out.until, minutes: wait });
    return json(429, { error: 'paused', until: out.until, wait });
  }
  return json(401, { error: 'bad_credentials', remaining: out.remaining <= 2 ? out.remaining : null });
};
