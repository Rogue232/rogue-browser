// Limits on everything that can be made to send email, and the owner's block list, in one place.
//
// LIMITS is the one list of thresholds. The endpoints, the tests, the Security view and the report all
// read it, so a number is never typed twice. Each entry names who is counted:
//   ip       the connection the request came from
//   email    the address typed into the form (stored only as a SHA-256, never in the clear)
//   account  the signed-in account
//   key      something the caller names (a form, a link)
// and each rule is [how many, in how long].
//
//   const stop = await abuse.gate(event, 'auth.recover', { email }, { db });
//   if (stop) return stop;          // 403 blocked, 429 with Retry-After, or 503 when limits can't be read
//
// A request is counted only when every rule lets it through. What happens when the counts can't be read:
//   public senders (password reset, signup, the preview link)  refuse to run (fail closed). Password
//       reset alone carries on when the table doesn't exist yet (the Dec 13 migration not run), exactly
//       as it worked before the limits; nobody outside can cause that.
//   signed-in actions (password, email, two-step, export, delete, cancel, messages, requests, files)
//       carry on (fail open): the person is already known, and a database blip must not lock a client
//       out of their own account.
//   lead alerts  carry on: an alert is a client promise.
const rate = require('./rate-limit');
const guard = require('./auth-guard');
const { audit } = require('./audit');
const { OWNER } = require('./email');

const { HOUR, DAY } = rate;

const LIMITS = {
  'auth.recover': { label: 'Password reset emails', ip: [[5, HOUR], [20, DAY]], email: [[3, HOUR], [6, DAY]] },
  'auth.signup': { label: 'New accounts from the signup page (only while public signup is open)', ip: [[3, HOUR], [10, DAY]], email: [[3, DAY]] },
  'account.email': { label: 'Sign-in email changes (each one sends a confirmation)', account: [[3, HOUR], [6, DAY]] },
  'account.password': { label: 'Password changes (each one sends a notice)', account: [[5, HOUR], [10, DAY]] },
  'account.mfa': { label: 'Two-step changes: turning it off, new backup codes (each one sends a notice)', account: [[5, HOUR], [10, DAY]] },
  'account.export': { label: 'Data exports', account: [[5, HOUR], [20, DAY]], ip: [[30, HOUR]] },
  'account.delete': { label: 'Account deletion requests and take-backs', account: [[3, DAY]], ip: [[10, DAY]] },
  'plan.cancel': { label: 'Plan cancellations and take-backs', account: [[5, DAY]] },
  'client.message': { label: 'Messages from a client', account: [[20, HOUR], [60, DAY]] },
  'client.request': { label: 'Change requests from a client', account: [[10, HOUR], [30, DAY]] },
  'client.reply': { label: 'Replies and approvals on a change request', account: [[20, HOUR], [60, DAY]] },
  'client.files': { label: 'File uploads from a client', account: [[30, HOUR], [100, DAY]] },
  'client.gbp': { label: 'Google profile saves and "Manager added" notes from a client', account: [[15, HOUR], [40, DAY]] },
  'form.alert': { label: 'Lead alerts to one owner (the submission is always kept)', key: [[30, HOUR], [100, DAY]], sender: [[5, HOUR]] },
  'form.spam_note': { label: '"Held as spam" notes to the studio inbox, per form', key: [[10, HOUR]] },
  'signup.notice': { label: '"New signup" notes to the studio inbox', key: [[5, HOUR]] },
};

const BLOCKED_TEXT = `Requests from this connection are blocked. If that is a mistake, email ${OWNER}.`;

function windowWords(ms) { return ms === HOUR ? 'an hour' : ms === DAY ? 'a day' : `${Math.round(ms / 60000)} minutes`; }

// The rules for one request, from LIMITS and who is asking.
function rulesFor(bucket, who = {}) {
  const lim = LIMITS[bucket];
  if (!lim) throw new Error(`No limit is defined for "${bucket}"`);
  const out = [];
  for (const [max, win] of lim.ip || []) out.push(rate.byIp(who.ip, max, win));
  for (const [max, win] of lim.email || []) out.push(rate.byEmail(who.email, max, win));
  for (const [max, win] of lim.account || []) out.push(who.account ? rate.byKey(`acct:${who.account}`, max, win, 'this account') : null);
  for (const [max, win] of lim.key || []) out.push(who.key ? rate.byKey(`key:${who.key}`, max, win, who.keyWhat || 'this form') : null);
  for (const [max, win] of lim.sender || []) out.push(who.sender ? rate.byKey(`from:${rate.sha(who.sender)}`, max, win, 'one sender') : null);
  return out.filter(Boolean);
}

const respond = (statusCode, body, headers = {}) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }, body: JSON.stringify(body) });

// One audit row per limit per subject per hour, so a flood can't also flood the log.
async function noteRefusal(db, bucket, rule, { ip, now, actor }) {
  try {
    const first = await rate.check(db, 'refused', [rate.byKey(`${bucket}|${rule.key}`, 1, HOUR)], { now, failOpen: true });
    if (!first.ok || first.unavailable) return false;
    await audit({ station: 'ABUSE', kind: 'abuse.limited', actor: actor || 'system', target: ip || null, outcome: 'refused', detail: `${bucket}: more than ${rule.max} in ${windowWords(rule.windowMs)} from ${rule.what}` }, { timeoutMs: 1500 });
    return true;
  } catch (e) { return false; /* never changes the answer */ }
}

// The decision without the response: { ok } | { ok: false, blocked } | { ok: false, retryAfterSec, rule } | { ok: true, unavailable }.
async function decide(event, bucket, who = {}, { db, now = Date.now(), failOpen = false, missingOk = false, checkBlock = true, actor } = {}) {
  const ip = who.ip !== undefined ? who.ip : guard.clientIp(event || {});
  if (checkBlock && await rate.blocked(db, ip)) return { ok: false, blocked: true, ip };
  const r = await rate.check(db, bucket, rulesFor(bucket, { ...who, ip }), { now, failOpen, missingOk });
  // firstRefusal: true once an hour per limit and subject, so a caller can tell the owner once, not per request.
  const firstRefusal = r.ok ? false : await noteRefusal(db, bucket, r.rule, { ip, now, actor });
  return { ...r, ip, firstRefusal };
}

// null when the request may go on; otherwise the response to send back.
async function gate(event, bucket, who = {}, opts = {}) {
  let r;
  try { r = await decide(event, bucket, who, opts); } catch (e) {
    console.error('abuse.gate', bucket, e.message);
    return respond(503, { error: 'try_later', message: 'We can\'t take that right now. Please try again in a few minutes.' });
  }
  if (r.ok) return null;
  if (r.blocked) return respond(403, { error: 'blocked', message: BLOCKED_TEXT });
  const wait = rate.waitText(r.retryAfterSec);
  return respond(429, { error: 'rate_limited', wait, message: `That's a lot of requests from ${r.rule.what}. Try again in ${wait}.` }, { 'Retry-After': String(r.retryAfterSec) });
}

// Only the block list (sign-in, where the lockouts in auth-guard already count the tries).
async function blockedResponse(event, db) {
  return (await rate.blocked(db, guard.clientIp(event || {}))) ? respond(403, { error: 'blocked', message: BLOCKED_TEXT }) : null;
}

// What the owner's Security view and the report show: one row per limit, in words.
function describe() {
  const words = (rules, who) => (rules || []).map(([max, win]) => `${max} in ${windowWords(win)}${who ? ` per ${who}` : ''}`);
  return Object.entries(LIMITS).map(([bucket, l]) => ({
    bucket, label: l.label,
    rules: [...words(l.ip, 'connection'), ...words(l.email, 'email address'), ...words(l.account, 'account'), ...words(l.key, bucket.startsWith('form.') ? 'form' : ''), ...words(l.sender, 'sender')],
  }));
}

/* ---------------- the owner's block list ---------------- */
const IP_SHAPE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-fA-F:]{3,45})$/;
function cleanIp(v) {
  const ip = String(v || '').trim().toLowerCase();
  if (!IP_SHAPE.test(ip)) return null;
  if (ip.includes('.') && ip.split('.').some((n) => Number(n) > 255)) return null;
  return ip;
}

async function block(db, ip, { by, reason, now = new Date() }) {
  const row = { ip, reason: String(reason || '').trim().slice(0, 300) || null, blocked_at: now.toISOString(), blocked_by: by, lifted_at: null, lifted_by: null };
  await db('POST', 'ip_blocks?on_conflict=ip', { body: row, prefer: 'resolution=merge-duplicates,return=minimal' });
  return row;
}
async function unblock(db, ip, { by, now = new Date() }) {
  const rows = await db('PATCH', `ip_blocks?ip=eq.${encodeURIComponent(ip)}&lifted_at=is.null`, { body: { lifted_at: now.toISOString(), lifted_by: by }, prefer: 'return=representation' });
  return (rows || []).length > 0;
}

module.exports = { LIMITS, BLOCKED_TEXT, rulesFor, decide, gate, blockedResponse, describe, cleanIp, block, unblock, windowWords };
