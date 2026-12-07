// The audit log (ORCHESTRA section 4, rule 5): every outbound action and gate decision writes one row,
// whatever happened. Append-only: the table refuses updates and deletes, and no code here tries.
// A row names the target (an address or a site id, never a secret), the outcome (done, held, gated,
// dry_run, refused, failed), a SHA-256 hash of the payload and a short detail. Writing the row never
// throws and never delays the action it records by more than a moment.
const crypto = require('node:crypto');
const sb = require('./supabase');

const OUTCOMES = ['done', 'held', 'gated', 'dry_run', 'refused', 'failed'];
// Field names whose values are never written to the log, even hashed into the detail.
const SECRET_KEY = /(secret|token|password|api[_-]?key|authorization|signature|card)/i;

function hash(payload) {
  if (payload == null) return null;
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, (k, v) => (k && SECRET_KEY.test(k) ? '[redacted]' : v));
  return crypto.createHash('sha256').update(text).digest('hex');
}

function clip(v, n) { return v == null ? null : String(v).slice(0, n); }

// row: { station, kind, outcome, item?, actor?, businessId?, target?, payload?, detail? }
function entry(row) {
  const outcome = OUTCOMES.includes(row.outcome) ? row.outcome : 'failed';
  return {
    station: clip(row.station || 'unknown', 40),
    item: clip(row.item, 120),
    kind: clip(row.kind || 'action', 80),
    actor: clip(row.actor || 'system', 160),
    business_id: row.businessId || null,
    target: clip(row.target, 240),
    outcome,
    payload_hash: hash(row.payload),
    detail: clip(row.detail, 500),
  };
}

async function audit(row, { timeoutMs = 2500 } = {}) {
  const body = entry(row);
  let t;
  try {
    await Promise.race([
      sb.db('POST', 'audit_log', { body, prefer: 'return=minimal' }),
      new Promise((_, reject) => { t = setTimeout(() => reject(new Error('audit write timed out')), timeoutMs); }),
    ]);
    return true;
  } catch (e) {
    console.error('[audit]', body.station, body.kind, body.outcome, e.message);
    return false;
  } finally { clearTimeout(t); }
}

module.exports = { audit, entry, hash, OUTCOMES };
