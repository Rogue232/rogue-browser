// Request limits for public endpoints that send email or start a payment, and the owner's IP block list.
// Every counted request is one row in rate_events (bucket = the endpoint, key = who). Rows are removed
// after 30 days (privacy_purge). Keys never hold an email address, only its SHA-256.
//
//   const r = await rate.check(db, 'preview.changes', [rate.byIp(ip, 10, HOUR), rate.byKey('tok:' + id, 5, HOUR)]);
//   if (!r.ok) return 429 with r.retryAfterSec
//
// A request is counted only when every rule allows it. With { failOpen: true } an unreadable table lets
// the request through and says so in the result; without it the error is thrown, so an endpoint that
// must be limited refuses to run unlimited. { missingOk: true } is the narrow case in between: only a
// table that doesn't exist yet (the Dec 13 migration not run) lets the request through, as it did
// before the limits existed; any other failure still refuses. Nobody outside can make a table vanish.
const crypto = require('node:crypto');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const enc = encodeURIComponent;

const sha = (v) => crypto.createHash('sha256').update(String(v || '').trim().toLowerCase()).digest('hex');
const byIp = (ip, max, windowMs) => (ip ? { key: `ip:${ip}`, max, windowMs, what: 'this connection' } : null);
const byEmail = (email, max, windowMs) => (email ? { key: `email:${sha(email)}`, max, windowMs, what: 'this email address' } : null);
const byKey = (key, max, windowMs, what = 'this link') => (key ? { key, max, windowMs, what } : null);

// Pure: given the times already counted inside the window (oldest first), is one more allowed?
function decide(times, { max, windowMs }, now) {
  const inWindow = (times || []).map((t) => Date.parse(t)).filter((t) => Number.isFinite(t) && t > now - windowMs).sort((a, b) => a - b);
  if (inWindow.length < max) return { ok: true, remaining: max - inWindow.length - 1 };
  // The window frees a slot when its oldest counted request ages out.
  const freeAt = inWindow[inWindow.length - max] + windowMs;
  return { ok: false, retryAfterSec: Math.max(1, Math.ceil((freeAt - now) / 1000)) };
}

function missingTable(e) {
  const text = `${(e && (e.message || e.body)) || ''} ${JSON.stringify((e && e.data) || '')}`;
  return !!e && (e.status === 404 || /PGRST205|42P01|does not exist|Could not find the table/i.test(text));
}

async function check(db, bucket, rules, { now = Date.now(), failOpen = false, missingOk = false, record = true } = {}) {
  const list = (rules || []).filter(Boolean);
  try {
    for (const rule of list) {
      const since = new Date(now - rule.windowMs).toISOString();
      const rows = await db('GET', `rate_events?select=at&bucket=eq.${enc(bucket)}&key=eq.${enc(rule.key)}&at=gt.${enc(since)}&order=at.desc&limit=${rule.max + 1}`);
      const d = decide((rows || []).map((r) => r.at), rule, now);
      if (!d.ok) return { ok: false, retryAfterSec: d.retryAfterSec, rule: { key: rule.key, max: rule.max, windowMs: rule.windowMs, what: rule.what } };
    }
    if (record && list.length) {
      const at = new Date(now).toISOString();
      const keys = [...new Set(list.map((r) => r.key))];
      await db('POST', 'rate_events', { body: keys.map((key) => ({ at, bucket, key })), prefer: 'return=minimal' });
    }
    return { ok: true };
  } catch (e) {
    if (!failOpen && !(missingOk && missingTable(e))) throw e;
    console.error('rate-limit unavailable', bucket, e.message);
    return { ok: true, unavailable: true };
  }
}

// Is this address on the owner's block list? Reads fail open: a database blip must not lock everyone out.
async function blocked(db, ip) {
  if (!ip) return false;
  try {
    const rows = await db('GET', `ip_blocks?select=ip&ip=eq.${enc(ip)}&lifted_at=is.null&limit=1`);
    return !!(rows && rows[0]);
  } catch (e) {
    return false;
  }
}

// "Try again in 12 minutes."
function waitText(sec) {
  if (sec < 90) return 'a minute';
  const mins = Math.ceil(sec / 60);
  if (mins < 60) return `${mins} minutes`;
  const hours = Math.ceil(mins / 60);
  return hours === 1 ? 'an hour' : `${hours} hours`;
}

module.exports = { MINUTE, HOUR, DAY, sha, byIp, byEmail, byKey, decide, check, blocked, waitText, missingTable };
