// Consent records: one row per acceptance, written only by the server (the browser can't be trusted to
// say "agreed"). surface: signup (portal-signup), checkout (stripe-webhook, Stripe's Terms checkbox),
// reaccept (account-security, the portal's re-accept banner), form (lead-record, a client's quote form
// with its consent line). The wording is stored word for word with the document versions.
const sb = require('./supabase');
const { LEGAL, CONSENT_TEXT, current } = require('./legal');

const clip = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));

function row({ surface, businessId = null, userId = null, email = null, text, versions = current(), portfolioOk = null, ip = null, userAgent = null, sourceRef = null, at }) {
  if (!text) throw new Error('consent: the wording is required');
  return {
    ...(at ? { at } : {}),
    business_id: businessId,
    user_id: userId,
    email: clip(email, 320),
    surface,
    terms_version: versions.terms || null,
    privacy_version: versions.privacy || null,
    consent_text: clip(text, 1000),
    portfolio_ok: portfolioOk == null ? null : !!portfolioOk,
    ip: clip(ip, 64),
    user_agent: clip(userAgent, 300),
    source_ref: clip(sourceRef, 200),
  };
}

// Writes the record. A duplicate source_ref (Stripe retrying a webhook) is ignored, not an error.
async function record(input, { db = sb.db } = {}) {
  const body = row(input);
  await db('POST', 'consent_records?on_conflict=surface,source_ref', { body, prefer: 'resolution=ignore-duplicates,return=minimal' });
  return body;
}

// Marks the profile as having accepted these versions (only ever moves forward).
async function markAccepted(businessId, versions = current(), { db = sb.db, now = Date.now(), portfolioOk } = {}) {
  const patch = { terms_version_accepted: versions.terms, privacy_version_accepted: versions.privacy, legal_accepted_at: new Date(now).toISOString() };
  if (portfolioOk != null) patch.portfolio_ok = !!portfolioOk;
  if (!versions.privacy) delete patch.privacy_version_accepted;
  if (!versions.terms) delete patch.terms_version_accepted;
  await db('PATCH', `profiles?id=eq.${encodeURIComponent(businessId)}`, { body: patch, prefer: 'return=minimal' });
}

module.exports = { row, record, markAccepted, LEGAL, CONSENT_TEXT };
