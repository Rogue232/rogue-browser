// D6.3 · call-summary-routing. Retell posts `call_analyzed` for every call an agent answers. When the
// agent belongs to a client (a vendor_resources row: vendor retell, kind agent, with the client's
// account), the call is stored on the client's record (the Calls view and the monthly report read it)
// and the client is emailed the summary. A call tagged "New lead" is a phone lead: counted on its own,
// never added to form leads. Spam calls are stored and not emailed.
//
// Sunstead's own demo line is not a client agent, so it never reaches this file: retell-webhook keeps
// emailing hello@ exactly as before. If the agent can't be looked up, the webhook falls back to that
// same demo behaviour (nothing is lost, nothing goes to a client by mistake).
const sb = require('../../supabase');
const { audit } = require('../../audit');

const STATION = 'D6.3';

function withLimit(promise, ms) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timed out')), ms); })]).finally(() => clearTimeout(t));
}

// The client account an agent answers for, or null (the demo line, an unknown agent, or a lookup error).
async function clientForAgent(agentId, { timeoutMs = 2500 } = {}) {
  if (!agentId) return null;
  try {
    const rows = await withLimit(sb.db('GET', `vendor_resources?select=account_id,business_name,status&vendor=eq.retell&kind=eq.agent&external_id=eq.${encodeURIComponent(agentId)}&limit=1`), timeoutMs);
    const r = rows && rows[0];
    if (!r || !r.account_id || r.status !== 'active') return null;
    const profile = await withLimit(sb.getProfile(r.account_id), timeoutMs);
    return profile ? { profile, businessName: r.business_name || profile.business_name } : null;
  } catch (e) {
    console.error('[call-record] agent lookup failed', e.message);
    return null;
  }
}

// One calls row from the webhook's summary (retell-webhook summaryFrom) and the raw call.
function toRow(info, call, businessId) {
  const start = call.start_timestamp ? new Date(call.start_timestamp).toISOString() : null;
  const end = call.end_timestamp ? new Date(call.end_timestamp).toISOString() : null;
  const digits = (v) => String(v || '').replace(/\D/g, '').slice(-10);
  const gave = info.phone && digits(info.phone) !== digits(info.callerId) ? info.phone : null;
  return {
    business_id: businessId,
    retell_call_id: String(info.callId),
    agent_id: call.agent_id || null,
    started_at: start,
    ended_at: end,
    duration_s: Math.round((info.durationMs || 0) / 1000),
    caller_name: info.name,
    caller_number: info.callerId,
    callback_number: gave,
    caller_email: info.email,
    tag: info.tag,
    is_lead: info.tag === 'New lead',
    summary: info.summary || info.wanted || null,
    transcript: String(info.transcript || '').slice(0, 60000),
    ended_reason: info.ended,
  };
}

// Stores the call (once per call id) and emails the client unless it was spam or already emailed.
// deps.sendEmail / deps.templates are injected so tests never send. Returns what happened.
async function record({ info, call, client, deps }) {
  const businessId = client.profile.id;
  const row = toRow(info, call, businessId);
  let stored;
  try {
    const rows = await sb.db('POST', 'calls?on_conflict=retell_call_id', { body: row, prefer: 'resolution=merge-duplicates,return=representation' });
    stored = rows && rows[0];
  } catch (e) {
    await audit({ station: STATION, kind: 'call.stored', item: row.retell_call_id, businessId, outcome: 'failed', detail: e.message });
    throw e; // Retell retries the webhook
  }
  await audit({ station: STATION, kind: 'call.stored', item: row.retell_call_id, businessId, outcome: 'done', payload: row, detail: `${row.tag}, ${row.duration_s}s` });
  if (row.tag === 'Spam') return { stored: true, emailed: false, reason: 'spam' };
  if (stored && stored.emailed_at) return { stored: true, emailed: false, reason: 'already emailed' };
  const to = client.profile.email;
  try {
    const res = await deps.sendEmail({ to, ...deps.templates.clientCallSummary({ ...info, business: client.businessName, first: client.profile.owner_first_name }) });
    const held = !!(res && res.held);
    await sb.db('PATCH', `calls?retell_call_id=eq.${encodeURIComponent(row.retell_call_id)}`, { body: { emailed_at: new Date().toISOString() }, prefer: 'return=minimal' }).catch(() => {});
    await audit({ station: STATION, kind: 'call.summary_email', item: row.retell_call_id, businessId, target: to, outcome: held ? 'held' : 'done' });
    return { stored: true, emailed: !held, held };
  } catch (e) {
    await audit({ station: STATION, kind: 'call.summary_email', item: row.retell_call_id, businessId, target: to, outcome: 'failed', detail: e.message });
    return { stored: true, emailed: false, error: e.message };
  }
}

module.exports = { clientForAgent, toRow, record, STATION };
