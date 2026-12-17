// The agreement log (table `agreements`, supabase/migration-legal-dec17.sql): who agreed to which
// document, which version and the SHA-256 of its text, when, how, from which connection, and the
// checkout session. A cancellation is logged here too, against the Cancellation page as it read that day.
// Written only by the server, append-only, one row per event (document + kind + source_ref).
//
// method is one of three, the owner's list: 'checkout checkbox' (Stripe's Terms box), 'portal' (the
// client's own press in their account) and 'email reply' (the client emailed; an admin recorded it).
// consent_records keeps its own row as before; this log is the one the owner exports for a client.
const sb = require('./supabase');
const { LEGAL, published } = require('./legal');

// The owner's three (Dec 17, 2026), plus 'owner action' for the one thing none of them covers: the owner
// cancelling a plan for non-payment. A client's own agreement is never recorded as 'owner action'.
const METHODS = ['checkout checkbox', 'portal', 'email reply', 'owner action'];
const KINDS = ['agreed', 'cancelled', 'cancel_withdrawn'];
const DOCUMENTS = ['terms', 'privacy', 'cancellation'];
const clip = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));
const enc = encodeURIComponent;

function row({ clientId = null, userId = null, email = null, kind = 'agreed', document, version, method, ip = null, userAgent = null, checkoutSessionId = null, detail = null, recordedBy = 'client', sourceRef, at }) {
  if (!DOCUMENTS.includes(document)) throw new Error(`agreements: unknown document ${document}`);
  if (!METHODS.includes(method)) throw new Error(`agreements: unknown method ${method}`);
  if (!KINDS.includes(kind)) throw new Error(`agreements: unknown kind ${kind}`);
  if (!sourceRef) throw new Error('agreements: a source_ref is required (one row per event)');
  const v = version || LEGAL[document].version;
  const pub = published(document, v);
  return {
    ...(at ? { agreed_at: at } : {}),
    client_id: clientId, user_id: userId, email: clip(email, 320),
    kind, document, version: v, hash: pub ? pub.sha256 : null, method,
    ip: clip(ip, 64), user_agent: clip(userAgent, 300), checkout_session_id: clip(checkoutSessionId, 200),
    detail: clip(detail, 2000), recorded_by: clip(recordedBy, 320), source_ref: clip(sourceRef, 200),
  };
}

// Writes rows. A repeat of the same event (Stripe retrying, a double press) is ignored, not an error.
// Never throws: the thing being recorded (a payment, a cancellation) has already happened, and
// consent_records and the audit log hold it too. Returns { written, skipped }.
async function record(input, { db = sb.db } = {}) {
  const rows = [].concat(input).map(row);
  try {
    await db('POST', 'agreements?on_conflict=document,kind,source_ref', { body: rows, prefer: 'resolution=ignore-duplicates,return=minimal' });
    return { written: rows.length, rows };
  } catch (e) {
    // Before the migration has run the table isn't there: say so once in the log and carry on.
    console.error('agreements: not recorded:', e.message);
    return { written: 0, skipped: e.message, rows };
  }
}

// An acceptance of the Terms and the Privacy Policy together (one checkbox covers both).
function accepted({ versions = {}, ...rest }, opts) {
  const docs = ['terms', 'privacy'].filter((d) => versions[d] !== null);
  return record(docs.map((document) => ({ ...rest, kind: 'agreed', document, version: versions[document] })), opts);
}

// A cancellation, or one taken back: logged against the Cancellation page in force that day.
function cancelled(input, opts) {
  return record({ ...input, kind: input.kind || 'cancelled', document: 'cancellation' }, opts);
}

// One client's full history, oldest first, with the notices they were sent.
async function history(clientId, { db = sb.db } = {}) {
  const [rows, notices] = await Promise.all([
    db('GET', `agreements?select=*&client_id=eq.${enc(clientId)}&order=agreed_at.asc&limit=2000`),
    db('GET', `legal_notices?select=*&client_id=eq.${enc(clientId)}&order=sent_at.asc&limit=500`).catch(() => []),
  ]);
  return { agreements: rows || [], notices: notices || [] };
}

module.exports = { METHODS, KINDS, DOCUMENTS, row, record, accepted, cancelled, history };
