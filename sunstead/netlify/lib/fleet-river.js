// Fleet → Activity. The river is the audit log, newest first: every send, gate decision, check,
// payment event and admin change, as it was written at the time.
//
// Append-only, three ways: the table refuses updates and deletes (trigger audit_log_append_only),
// no function writes to it except by adding a row, and this module only ever reads. There is no edit
// or delete anywhere in the screen that shows it.
const sb = require('./supabase');

const enc = encodeURIComponent;
// What a row is about, by the first part of its kind. Used for the filter and the small label.
const SOURCES = {
  checks: { label: 'Checks', kinds: ['pod', 'incident', 'google', 'health', 'vuln'] },
  leads: { label: 'Leads', kinds: ['lead', 'autopilot', 'form'] },
  money: { label: 'Money', kinds: ['billing', 'preview', 'checkout', 'plan', 'golive', 'refund'] },
  email: { label: 'Email', kinds: ['email', 'report'] },
  accounts: { label: 'Accounts', kinds: ['auth', 'mfa', 'account', 'consent', 'request', 'gbp'] },
  admin: { label: 'Your actions', kinds: ['admin', 'fleet', 'override', 'security'] },
};
const KIND_WORDS = {
  'pod.problem': 'Check found a problem', 'pod.failed': 'Check broke', 'pod.recovered': 'Check passed again', 'pod.drill': 'Drill', 'pod.stop': 'Check stopped', 'pod.resume': 'Check resumed', 'pod.run': 'Check run by hand',
  'lead.recorded': 'Lead stored', 'billing.invoice_paid': 'Payment received', 'billing.invoice_failed': 'Payment failed', 'billing.refund': 'Refund', 'billing.dispute': 'Dispute', 'billing.charge_held': 'First charge held',
  'report.generated': 'Report built', 'report.email': 'Report email', 'report.run': 'Monthly report run', 'google.pull': 'Google pull', 'incident.opened': 'Site down', 'incident.closed': 'Site back up',
  'preview.approved': 'Preview approved', 'preview.paid': 'Preview paid', 'preview.changes_requested': 'Changes requested', 'request.submitted': 'Change request', 'consent.signup': 'Terms accepted',
  'fleet.pause': 'Fleet paused', 'fleet.resume': 'Fleet resumed', 'email.held': 'Email held', 'email.sent': 'Email sent', 'autopilot.stop': 'Autopilot stopped', 'autopilot.resume': 'Autopilot resumed', 'autopilot.activation': 'Autopilot test',
  'vuln.filed': 'Vulnerability filed', 'vuln.fix_claimed': 'Fix applied', 'vuln.verified': 'Fix verified', 'review.approved': 'Review reply approved', 'review.skipped': 'Review reply skipped', 'spam.rescued': 'Rescued from spam', 'spam.kept': 'Confirmed spam',
};
const sourceOf = (kind) => { const head = String(kind || '').split('.')[0]; for (const [k, s] of Object.entries(SOURCES)) if (s.kinds.includes(head)) return k; return 'other'; };
function words(kind) {
  if (KIND_WORDS[kind]) return KIND_WORDS[kind];
  const s = String(kind || 'action').replace(/[._]/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// { rows, older, unavailable }. before: the id to read older than. client: a business id. source: a key above.
async function river({ db = sb.db, limit = 50, before = null, client = null, source = null, names = {} } = {}) {
  const n = Math.min(Math.max(Number(limit) || 50, 1), 100);
  let q = 'audit_log?select=id,at,station,item,kind,actor,business_id,target,outcome,detail';
  if (before && /^\d+$/.test(String(before))) q += `&id=lt.${before}`;
  if (client && /^[0-9a-f-]{36}$/i.test(String(client))) q += `&business_id=eq.${client}`;
  if (source && SOURCES[source]) q += `&or=(${SOURCES[source].kinds.map((k) => `kind.like.${enc(k)}.*`).join(',')})`;
  let rows;
  try { rows = (await db('GET', `${q}&order=id.desc&limit=${n + 1}`)) || []; }
  catch (e) { return { rows: [], older: null, unavailable: true }; }
  const more = rows.length > n;
  const page = rows.slice(0, n);
  return {
    rows: page.map((r) => ({
      id: r.id, at: r.at, kind: r.kind, label: words(r.kind), source: sourceOf(r.kind), outcome: r.outcome, detail: r.detail || '',
      // An admin's address is shown as "you" or "an admin" by the screen; a client's account id is never printed.
      actor: /@/.test(String(r.actor || '')) ? r.actor : (/^[0-9a-f-]{36}$/i.test(String(r.actor || '')) ? 'the client' : (r.actor || 'system')),
      businessId: r.business_id || null, business: r.business_id ? (names[r.business_id] || null) : null, station: r.station,
    })),
    older: more ? page[page.length - 1].id : null,
    unavailable: false,
  };
}

module.exports = { river, SOURCES, sourceOf, words };
