// Sign-in cooldowns: wrong passwords and wrong codes pause sign-in, per account and per IP.
// A pause, not a lockout: nobody can shut an owner out of their portal for good by typing wrong
// passwords at their email. 5 misses in an hour pause the account for 15 minutes; the next pause
// within a day is 1 hour, then 4 hours. 30 misses from one IP (any accounts) pause that IP the same way.
// An admin can clear a pause (Admin -> Security). Every attempt is in auth_attempts (kept 30 days).
//
// Accounts are keyed by a SHA-256 of the lower-cased email, so an address with no account is limited
// the same way (no hint whether it exists) and what someone typed isn't stored.
//
// This counts what goes through Sunstead's own sign-in, code and step-up functions. A crafted request
// straight to Supabase Auth meets only Supabase's own per-IP rate limits (CLAUDE.md, Security).
const crypto = require('node:crypto');

const ACCOUNT_LIMIT = 5;
const IP_LIMIT = 30;
const WINDOW_MS = 60 * 60 * 1000;
const RESET_MS = 24 * 60 * 60 * 1000;
const STEPS_MIN = [15, 60, 240];

const accountKey = (email) => crypto.createHash('sha256').update(String(email || '').trim().toLowerCase()).digest('hex');
function header(event, name) {
  const h = (event && event.headers) || {};
  return h[name] || h[name.toLowerCase()] || '';
}
const clientIp = (event) => String(header(event, 'x-nf-client-connection-ip') || String(header(event, 'x-forwarded-for')).split(',')[0]).trim().slice(0, 64) || null;
const userAgent = (event) => String(header(event, 'user-agent') || '').slice(0, 300) || null;

const stepMs = (level) => STEPS_MIN[Math.min(Math.max(level, 1), STEPS_MIN.length) - 1] * 60000;
const ms = (iso) => (iso ? Date.parse(iso) : 0);

// Pure: given the misses since the window opened and the key's lock row, whether to pause now.
function decide({ failures, limit, lock, now }) {
  if (failures < limit) return { lock: false, remaining: limit - failures };
  const recent = lock && !lock.cleared_at && now - ms(lock.locked_until) < RESET_MS;
  const level = recent ? Math.min(lock.level + 1, 10) : 1;
  return { lock: true, level, until: new Date(now + stepMs(level)).toISOString() };
}

// Pure: misses count from the latest of: an hour ago, the last success, the end of the last pause.
function windowStart({ lastOk, lock, now }) {
  return new Date(Math.max(now - WINDOW_MS, ms(lastOk), lock ? ms(lock.locked_until) : 0, lock ? ms(lock.cleared_at) : 0)).toISOString();
}

const enc = encodeURIComponent;

// Is either key paused right now? { locked, until, scope }
async function check(db, { account, ip }, now = Date.now()) {
  const keys = [`acct:${account}`].concat(ip ? [`ip:${ip}`] : []);
  const rows = await db('GET', `auth_locks?select=lock_key,locked_until,level,cleared_at&lock_key=in.(${keys.map(enc).join(',')})`);
  const active = (rows || []).filter((r) => !r.cleared_at && ms(r.locked_until) > now)
    .sort((a, b) => ms(b.locked_until) - ms(a.locked_until))[0];
  if (!active) return { locked: false };
  return { locked: true, until: active.locked_until, scope: active.lock_key.startsWith('ip:') ? 'ip' : 'account' };
}

async function lockFor(db, key) {
  const rows = await db('GET', `auth_locks?select=*&lock_key=eq.${enc(key)}&limit=1`);
  return (rows && rows[0]) || null;
}

async function evaluate(db, { key, column, value, limit, label }, now) {
  const lock = await lockFor(db, key);
  const okRows = await db('GET', `auth_attempts?select=at&${column}=eq.${enc(value)}&ok=eq.true&order=at.desc&limit=1`);
  const start = windowStart({ lastOk: okRows && okRows[0] && okRows[0].at, lock, now });
  const misses = await db('GET', `auth_attempts?select=id&${column}=eq.${enc(value)}&ok=eq.false&at=gt.${enc(start)}&limit=${limit + 1}`);
  const d = decide({ failures: (misses || []).length, limit, lock, now });
  if (d.lock) {
    await db('POST', 'auth_locks?on_conflict=lock_key', {
      body: { lock_key: key, label: label || null, locked_until: d.until, level: d.level, locked_at: new Date(now).toISOString(), cleared_at: null, cleared_by: null },
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
  }
  return d;
}

// Records one attempt. On a miss, pauses the account (and the IP) when the limit is reached.
// Returns { locked, until, level, remaining }.
async function record(db, { kind, account, userId = null, ip = null, ok, label = null }, now = Date.now()) {
  await db('POST', 'auth_attempts', {
    body: { at: new Date(now).toISOString(), kind, account_key: account, user_id: userId, ip, ok: !!ok },
    prefer: 'return=minimal',
  });
  if (ok) return { locked: false };
  const acct = await evaluate(db, { key: `acct:${account}`, column: 'account_key', value: account, limit: ACCOUNT_LIMIT, label }, now);
  const byIp = ip ? await evaluate(db, { key: `ip:${ip}`, column: 'ip', value: ip, limit: IP_LIMIT, label: ip }, now) : { lock: false };
  if (acct.lock || byIp.lock) {
    const until = [acct.until, byIp.until].filter(Boolean).sort().pop();
    return { locked: true, until, level: acct.lock ? acct.level : byIp.level, scope: acct.lock ? 'account' : 'ip' };
  }
  return { locked: false, remaining: acct.remaining };
}

// Admin: end a pause now. The row stays (the audit trail), marked cleared.
async function clear(db, lockKey, by, now = Date.now()) {
  await db('PATCH', `auth_locks?lock_key=eq.${enc(lockKey)}`, { body: { cleared_at: new Date(now).toISOString(), cleared_by: by }, prefer: 'return=minimal' });
}

// "Try again in 15 minutes" from an ISO time.
function waitText(until, now = Date.now()) {
  const mins = Math.max(1, Math.ceil((ms(until) - now) / 60000));
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'}`;
  const h = Math.ceil(mins / 60);
  return `${h} hour${h === 1 ? '' : 's'}`;
}

module.exports = { ACCOUNT_LIMIT, IP_LIMIT, STEPS_MIN, accountKey, clientIp, userAgent, decide, windowStart, check, record, clear, waitText, stepMs };
