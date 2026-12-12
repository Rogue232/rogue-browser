// Retell (the AI phone line behind Front Desk and Sunstead's own demo line).
// The key is RETELL_API_KEY in the Netlify environment: never in code, logs or emails.
// Used by: retell-webhook (signature check, repeat-caller count), stripe-webhook (tearing a client's
// line down when Front Desk ends) and the monthly cost audit (lib/vendors.js).
const crypto = require('crypto');

const BASE = 'https://api.retellai.com';
const TIMEOUT_MS = 8000;

const apiKey = () => process.env.RETELL_API_KEY || '';
const configured = () => !!apiKey();

async function request(method, path, body, { timeoutMs = TIMEOUT_MS } = {}) {
  const key = apiKey();
  if (!key) { const e = new Error('RETELL_API_KEY is not set'); e.status = 0; throw e; }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = (data && (data.message || data.error_message || data.error)) || `Retell error ${res.status}`;
      const e = new Error(String(msg).slice(0, 300)); e.status = res.status; throw e;
    }
    return data;
  } catch (e) {
    if (e.name === 'AbortError') { const t = new Error('Retell did not answer in time'); t.status = 0; throw t; }
    throw e;
  } finally { clearTimeout(timer); }
}

/* ---------------- releasing a client's line ---------------- */
// A 404 means it is already gone, which is what we wanted.
async function release(kind, id) {
  const path = {
    phone_number: `/delete-phone-number/${encodeURIComponent(id)}`,
    agent: `/delete-agent/${encodeURIComponent(id)}`,
    llm: `/delete-retell-llm/${encodeURIComponent(id)}`,
  }[kind];
  if (!path) throw new Error(`Unknown Retell resource kind: ${kind}`);
  try {
    await request('DELETE', path);
    return { ok: true, result: 'deleted' };
  } catch (e) {
    if (e.status === 404) return { ok: true, result: 'already gone (404)' };
    throw e;
  }
}

/* ---------------- deleting a call's recording and transcript ---------------- */
// Privacy: recordings and full transcripts are deleted after 90 days (privacy-run). Retell's
// delete-call removes the call with its recording and transcript; a 404 means it is already gone.
async function deleteCall(callId) {
  try {
    await request('DELETE', `/v2/delete-call/${encodeURIComponent(callId)}`);
    return { ok: true, result: 'deleted' };
  } catch (e) {
    if (e.status === 404) return { ok: true, result: 'already gone (404)' };
    throw e;
  }
}

/* ---------------- listings (cost audit) ---------------- */
async function listPhoneNumbers() {
  const out = [];
  let key;
  for (let page = 0; page < 20; page += 1) {
    const q = new URLSearchParams({ limit: '1000' });
    if (key) q.set('pagination_key', key);
    const data = await request('GET', `/v2/list-phone-numbers?${q}`);
    const items = Array.isArray(data) ? data : (data && data.items) || [];
    out.push(...items);
    if (Array.isArray(data) || !data.has_more || !data.pagination_key) break;
    key = data.pagination_key;
  }
  return out;
}
async function listAgents() {
  const byId = new Map();
  let key;
  for (let page = 0; page < 20; page += 1) {
    const q = new URLSearchParams({ limit: '1000' });
    if (key) q.set('pagination_key', key);
    const data = await request('POST', `/v2/list-agents?${q}`, {});
    const items = Array.isArray(data) ? data : (data && data.items) || [];
    for (const a of items) if (a && a.agent_id && a.channel !== 'chat') byId.set(a.agent_id, a); // one row per agent, whatever its versions
    if (Array.isArray(data) || !data.has_more || !data.pagination_key) break;
    key = data.pagination_key;
  }
  return [...byId.values()];
}
async function listRecentCalls(limit = 100, opts) {
  const data = await request('POST', '/v3/list-calls', { limit, sort_order: 'descending' }, opts);
  return Array.isArray(data) ? data : (data && data.items) || [];
}

// One call, with its transcript and post-call analysis (the summary email's fallback when a webhook
// arrives without the transcript).
async function getCall(callId, opts) {
  return request('GET', `/v2/get-call/${encodeURIComponent(callId)}`, null, opts);
}

/* ---------------- webhook signatures ---------------- */
// Retell signs every webhook with the API key: header x-retell-signature = "v=<ms>,d=<hex>", where
// d = HMAC-SHA256(key, rawBody + ms). Five minutes of clock tolerance, like Retell's own SDK.
function sign(rawBody, key = apiKey(), ms = Date.now()) {
  const d = crypto.createHmac('sha256', key).update(`${rawBody}${ms}`, 'utf8').digest('hex');
  return `v=${ms},d=${d}`;
}
function verify(rawBody, header, key = apiKey(), nowMs = Date.now(), toleranceMs = 5 * 60 * 1000) {
  if (!key || !header) return false;
  const m = /^v=(\d+),d=([0-9a-f]{64})$/i.exec(String(header).trim());
  if (!m) return false;
  const ms = Number(m[1]);
  if (!Number.isSafeInteger(ms) || Math.abs(nowMs - ms) > toleranceMs) return false;
  const want = Buffer.from(crypto.createHmac('sha256', key).update(`${rawBody}${ms}`, 'utf8').digest('hex'));
  const got = Buffer.from(m[2].toLowerCase());
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// Sunstead's own Retell items (the demo line) carry "[house]" in their name or nickname. They are
// fixed overhead, not a per-client cost, so the audit leaves them alone.
const isHouse = (label) => /\[house\]/i.test(String(label || ''));

module.exports = { configured, request, release, deleteCall, listPhoneNumbers, listAgents, listRecentCalls, getCall, sign, verify, isHouse };
