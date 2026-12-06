// Fleet: the data the owner's HQ app pushes in, the Fleet Pause switch, and the outbox that holds
// emails while the fleet is paused. Used by fleet-sync, fleet-control, fleet-outbox-run and
// lib/email.js. Secrets come from the environment only (FLEET_SYNC_SECRET, FLEET_OWNER_EMAIL).
const crypto = require('crypto');
const sb = require('./supabase');

/* ---------------- HQ payload: what each collection accepts ---------------- */
// type: text | int | ts | date | uuid. Unknown fields are kept in `raw` so nothing HQ sends is lost.
const COLLECTIONS = {
  clients: {
    table: 'fleet_clients', key: 'id',
    fields: { id: 'text', business_name: 'text', plan: 'text', status: 'text', pod: 'text', site_url: 'text', profile_id: 'uuid', health: 'text', last_check_at: 'ts', leads_30d: 'int', phone_leads_30d: 'int', mrr_cents: 'int', updated_at: 'ts' },
  },
  pods: {
    table: 'fleet_pods', key: 'id',
    fields: { id: 'text', name: 'text', kind: 'text', status: 'text', client_count: 'int', capacity: 'int', last_heartbeat_at: 'ts', updated_at: 'ts' },
  },
  queue: {
    table: 'fleet_queue', key: 'id',
    fields: { id: 'text', kind: 'text', client_id: 'text', status: 'text', scheduled_for: 'ts', attempts: 'int', last_error: 'text', created_at: 'ts', updated_at: 'ts' },
  },
  money: {
    table: 'fleet_money', key: 'day',
    fields: { day: 'date', mrr_cents: 'int', collected_cents: 'int', costs_cents: 'int', failed_payments: 'int' },
  },
  risks: {
    table: 'fleet_risks', key: 'id',
    fields: { id: 'text', client_id: 'text', severity: 'text', title: 'text', detail: 'text', opened_at: 'ts', resolved_at: 'ts' },
  },
};
const MAX_ROWS = 5000; // per collection, per push
const MAX_TEXT = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function coerce(type, v) {
  if (v === undefined || v === null || v === '') return null;
  if (type === 'text') return String(v).slice(0, MAX_TEXT);
  if (type === 'int') { const n = Number(v); return Number.isFinite(n) ? Math.round(n) : null; }
  if (type === 'ts') { const t = Date.parse(v); return Number.isNaN(t) ? null : new Date(t).toISOString(); }
  if (type === 'date') { const s = String(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null; }
  if (type === 'uuid') return UUID.test(String(v)) ? String(v).toLowerCase() : null;
  return null;
}

// Turns one HQ item into a table row, or null when it has no usable key.
function toRow(name, item, syncedAt) {
  const spec = COLLECTIONS[name];
  if (!spec || !item || typeof item !== 'object' || Array.isArray(item)) return null;
  const row = {};
  for (const [field, type] of Object.entries(spec.fields)) row[field] = coerce(type, item[field]);
  if (row[spec.key] === null) return null;
  row.raw = item;
  row.synced_at = syncedAt;
  return row;
}

// Validates a whole push. Returns { rows: { clients: [...] }, full: Set, source, problems: [...] }.
function readPayload(body, syncedAt = new Date().toISOString()) {
  const problems = [];
  const rows = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { rows, full: new Set(), source: 'hq', problems: ['The body must be a JSON object.'] };
  for (const name of Object.keys(COLLECTIONS)) {
    if (!(name in body)) continue;
    const items = body[name];
    if (!Array.isArray(items)) { problems.push(`${name} must be a list.`); continue; }
    if (items.length > MAX_ROWS) { problems.push(`${name} has more than ${MAX_ROWS} rows.`); continue; }
    const seen = new Map();
    items.forEach((item, i) => {
      const row = toRow(name, item, syncedAt);
      if (!row) { problems.push(`${name}[${i}] has no ${COLLECTIONS[name].key}.`); return; }
      seen.set(row[COLLECTIONS[name].key], row); // last one wins, so one push never upserts a key twice
    });
    rows[name] = [...seen.values()];
  }
  let full = new Set();
  if (body.full === true) full = new Set(Object.keys(rows));
  else if (Array.isArray(body.full)) full = new Set(body.full.filter((n) => n in rows));
  const source = typeof body.source === 'string' && body.source.trim() ? body.source.trim().slice(0, 60) : 'hq';
  return { rows, full, source, problems };
}

/* ---------------- signatures (same scheme as Stripe's webhooks) ---------------- */
// Header: X-Fleet-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">
function sign(rawBody, secret, t = Math.floor(Date.now() / 1000)) {
  const v1 = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex');
  return `t=${t},v1=${v1}`;
}
function verify(rawBody, header, secret, toleranceSeconds = 300, now = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = String(header).split(',').map((p) => p.trim());
  const t = Number((parts.find((p) => p.startsWith('t=')) || '').slice(2));
  const sigs = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!t || !sigs.length || Math.abs(now - t) > toleranceSeconds) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex');
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

/* ---------------- Fleet Pause ---------------- */
const OWNER_DEFAULT = 'hello@sunsteadstudio.com';
const ownerEmail = () => (process.env.FLEET_OWNER_EMAIL || OWNER_DEFAULT).trim().toLowerCase();
const isOwner = (profile) => !!(profile && profile.is_admin && String(profile.email || '').trim().toLowerCase() === ownerEmail());

let cache = { at: 0, state: null };
const CACHE_MS = 15000;

async function readControls() {
  const rows = await sb.db('GET', 'fleet_controls?id=eq.1&select=*');
  return (rows && rows[0]) || { id: 1, paused: false };
}
// Pause state, cached briefly per function instance. Throws when it can't be read (callers decide).
async function pauseState({ fresh = false } = {}) {
  if (!fresh && cache.state && Date.now() - cache.at < CACHE_MS) return cache.state;
  const state = await readControls();
  cache = { at: Date.now(), state };
  return state;
}
async function setPause(paused, by, reason) {
  const nowIso = new Date().toISOString();
  const patch = paused
    ? { id: 1, paused: true, paused_at: nowIso, paused_by: by, paused_reason: reason ? String(reason).slice(0, 300) : null, updated_at: nowIso }
    : { id: 1, paused: false, resumed_at: nowIso, resumed_by: by, updated_at: nowIso };
  const rows = await sb.db('POST', 'fleet_controls?on_conflict=id', { body: patch, prefer: 'resolution=merge-duplicates,return=representation' });
  cache = { at: Date.now(), state: (rows && rows[0]) || patch };
  return cache.state;
}

/* ---------------- which emails the pause holds ---------------- */
const addr = (s) => { const m = String(s || '').match(/<([^>]+)>/); return (m ? m[1] : String(s || '')).trim().toLowerCase(); };
// Never held: alerts to the owner (monitoring keeps running) and form-lead alerts to a business
// owner, which send from the alerts address (lead alerts keep working exactly as they do today).
// Autopilot emails to leads (msg.autopilot) are always held: they send from the alerts address too,
// but they are outbound mail to the public, not alerts.
function isExempt(msg, { owner, alertFrom }) {
  if (msg && msg.autopilot) return false;
  const to = (Array.isArray(msg.to) ? msg.to : [msg.to]).filter(Boolean).map(addr);
  if (to.length && to.every((a) => a === addr(owner))) return true;
  if (alertFrom && msg.from && addr(msg.from) === addr(alertFrom)) return true;
  return false;
}

async function hold(msg) {
  const rows = await sb.db('POST', 'outbox', {
    body: {
      to_addresses: (Array.isArray(msg.to) ? msg.to : [msg.to]).filter(Boolean).map(String),
      subject: String(msg.subject || ''), body: String(msg.text || ''),
      reply_to: Array.isArray(msg.replyTo) ? msg.replyTo.join(', ') : (msg.replyTo || null), from_address: msg.from || null, status: 'held',
    },
    prefer: 'return=representation',
  });
  return rows && rows[0];
}

// Sends held emails in the order they were held. Stops if the fleet is paused again mid-run.
// Each row is claimed (held -> sending) before it is sent, so two runs never send one email twice.
async function flushOutbox({ deliver, limit = 50 } = {}) {
  const result = { sent: 0, failed: 0, skipped: false };
  if ((await pauseState({ fresh: true })).paused) { result.skipped = true; return result; }
  const stale = new Date(Date.now() - 15 * 60000).toISOString();
  await sb.db('PATCH', `outbox?status=eq.sending&created_at=lt.${encodeURIComponent(stale)}`, { body: { status: 'held' } }).catch(() => {});
  const held = await sb.db('GET', `outbox?status=eq.held&select=*&order=created_at.asc&limit=${Math.min(Math.max(limit, 1), 200)}`);
  for (const row of held || []) {
    if ((await pauseState()).paused) { result.skipped = true; break; }
    const claimed = await sb.db('PATCH', `outbox?id=eq.${row.id}&status=eq.held`, { body: { status: 'sending' }, prefer: 'return=representation' });
    if (!claimed || !claimed.length) continue;
    try {
      const replyTo = row.reply_to && row.reply_to.includes(',') ? row.reply_to.split(',').map((a) => a.trim()).filter(Boolean) : (row.reply_to || undefined);
      await deliver({ to: row.to_addresses, subject: row.subject, text: row.body, replyTo, from: row.from_address || undefined });
      await sb.db('PATCH', `outbox?id=eq.${row.id}`, { body: { status: 'sent', sent_at: new Date().toISOString(), attempts: (row.attempts || 0) + 1, error: null } });
      result.sent += 1;
    } catch (e) {
      const attempts = (row.attempts || 0) + 1;
      await sb.db('PATCH', `outbox?id=eq.${row.id}`, { body: { status: attempts >= 5 ? 'failed' : 'held', attempts, error: String(e.message || e).slice(0, 300) } }).catch(() => {});
      result.failed += 1;
    }
  }
  return result;
}

module.exports = { COLLECTIONS, readPayload, toRow, sign, verify, ownerEmail, isOwner, pauseState, setPause, isExempt, hold, flushOutbox, _reset: () => { cache = { at: 0, state: null }; } };
