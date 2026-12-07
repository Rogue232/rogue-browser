// Sunstead's demo phone line (Retell). Two webhooks land here, both signed by Retell with the API key
// (header x-retell-signature). Anything unsigned or wrongly signed is refused with 401 before it is read.
//
//   call_inbound   (the number's inbound webhook, before the agent answers)
//                  -> how many times this caller has rung the line today (America/New_York), and
//                     whether they're an existing Sunstead client. The agent reads these as dynamic
//                     variables: a third call in one day gets "take a message and end" (after the
//                     opening, which is the same on every call).
//   call_analyzed  (the agent's webhook, after the call and Retell's post-call analysis)
//                  -> a CLIENT's Front Desk agent (D6.3, Dec 7, 2026): the call is stored on the client's
//                     record (portal Calls view, monthly report) and the client is emailed the summary
//                     (netlify/lib/stations/frontdesk/call-record.js). Spam calls are stored, not emailed.
//                  -> any other agent (Sunstead's demo line): an email to hello@ for every completed call: caller name, phone, email, what they
//                     wanted, the tag (New lead / Existing customer / Complaint / Spam), duration, Retell's
//                     summary and the full transcript (fetched from Retell if the webhook lacks it).
//
// The key is RETELL_API_KEY in Netlify (never in code). DEMO_LINE_TEST_CALLERS (optional, numbers
// separated by commas) are Sunstead's own test numbers: the repeat-caller rule doesn't count them.
const retell = require('../lib/retell');
const sb = require('../lib/supabase');
const { sendEmail, templates, OWNER } = require('../lib/email');
const { json } = require('../lib/http');
const callRecord = require('../lib/stations/frontdesk/call-record');

const TZ = 'America/New_York';
const REPEAT_AT = 3; // the third call from one number in one day

const digits10 = (s) => String(s || '').replace(/\D/g, '').slice(-10);
const dayIn = (ms, tz = TZ) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
function withTimeout(promise, ms, fallback) {
  let t;
  return Promise.race([promise.catch(() => fallback), new Promise((resolve) => { t = setTimeout(() => resolve(fallback), ms); })]).finally(() => clearTimeout(t));
}
function header(event, name) {
  const h = event.headers || {};
  const k = Object.keys(h).find((x) => x.toLowerCase() === name);
  return k ? h[k] : undefined;
}

// Earlier calls today from this number to this line, not counting this one. Only calls that came in
// count (when the line dials out to test itself, that outgoing leg isn't a call from a caller).
function callsToday(calls, { from, to, callId, now = Date.now() }) {
  const today = dayIn(now);
  return (calls || []).filter((c) => c && c.from_number === from && (!to || c.to_number === to) && c.call_id !== callId
    && (!c.direction || c.direction === 'inbound')
    && c.start_timestamp && dayIn(c.start_timestamp) === today).length;
}

async function onInbound(ci, now = Date.now()) {
  const from = ci.from_number || '';
  const vars = { calls_today: '0', repeat_caller: 'no', known_customer: '' };
  const testers = new Set(String(process.env.DEMO_LINE_TEST_CALLERS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const [recent, profiles] = await Promise.all([
    testers.has(from) ? Promise.resolve([]) : withTimeout(retell.listRecentCalls(100, { timeoutMs: 2500 }), 3000, []),
    from ? withTimeout(sb.db('GET', 'profiles?select=business_name,phone,is_admin&phone=not.is.null&limit=5000'), 2500, []) : Promise.resolve([]),
  ]);
  const earlier = callsToday(recent, { from, to: ci.to_number, callId: ci.call_id, now });
  vars.calls_today = String(earlier + 1);
  vars.repeat_caller = earlier + 1 >= REPEAT_AT ? 'yes' : 'no';
  const match = digits10(from).length === 10 && (profiles || []).find((p) => !p.is_admin && digits10(p.phone) === digits10(from));
  if (match) vars.known_customer = String(match.business_name || 'an existing client').slice(0, 80);
  return { call_inbound: { dynamic_variables: vars } };
}

const TAGS = ['New lead', 'Existing customer', 'Complaint', 'Spam'];
function summaryFrom(call) {
  const a = (call.call_analysis && call.call_analysis.custom_analysis_data) || {};
  const pick = (k) => (a[k] == null || a[k] === '' ? null : String(a[k]).trim());
  const tag = TAGS.find((t) => t.toLowerCase() === String(a.tag || '').trim().toLowerCase()) || 'Untagged';
  const durationMs = call.duration_ms || (call.end_timestamp && call.start_timestamp ? call.end_timestamp - call.start_timestamp : 0);
  return {
    callId: call.call_id,
    tag,
    name: pick('caller_name'),
    phone: pick('caller_phone'),
    callerId: call.from_number || null,
    email: pick('caller_email'),
    emailConfirmed: a.email_confirmed === true || String(a.email_confirmed).toLowerCase() === 'true',
    wanted: pick('wanted') || (call.call_analysis && call.call_analysis.call_summary) || null,
    interest: pick('interest'),
    trade: pick('trade'),
    town: pick('town'),
    hasWebsite: pick('has_website'),
    missedPerWeek: pick('missed_per_week'),
    jobValue: pick('job_value'),
    planDiscussed: pick('plan_discussed'),
    summary: (call.call_analysis && call.call_analysis.call_summary) || null,
    durationMs,
    ended: call.disconnection_reason || null,
    transcriptUrl: call.call_id ? `https://dashboard.retellai.com/call-history?history=${encodeURIComponent(call.call_id)}` : null,
    transcript: call.transcript || '',
    agentName: call.agent_name || null,
  };
}

// The webhook normally carries the transcript; if it doesn't, ask Retell for the call once (a few
// seconds at most) so the email still has it. Any failure: send what we have.
async function withTranscript(call) {
  if (call.transcript || !call.call_id || !retell.configured()) return call;
  try {
    const full = await retell.getCall(call.call_id, { timeoutMs: 4000 });
    if (!full || typeof full !== 'object') return call;
    return { ...call, transcript: full.transcript || '', call_analysis: call.call_analysis || full.call_analysis,
      duration_ms: call.duration_ms || full.duration_ms, disconnection_reason: call.disconnection_reason || full.disconnection_reason };
  } catch (e) {
    console.error('[retell-webhook] transcript fetch failed for', call.call_id, e.message);
    return call;
  }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
  if (!retell.verify(raw, header(event, 'x-retell-signature'))) return json(401, { error: 'Unauthorized' });

  let body;
  try { body = JSON.parse(raw); } catch { return json(400, { error: 'Bad payload' }); }
  if (!body || typeof body !== 'object') return json(400, { error: 'Bad payload' });

  if (body.event === 'call_inbound' && body.call_inbound) {
    return json(200, await onInbound(body.call_inbound));
  }
  if (body.event === 'call_analyzed' && body.call) {
    const full = await withTranscript(body.call);
    const info = summaryFrom(full);
    const client = await callRecord.clientForAgent(body.call.agent_id);
    if (client) {
      try {
        const r = await callRecord.record({ info, call: full, client, deps: { sendEmail, templates } });
        console.log(`[retell-webhook] client call ${info.callId} stored (${info.tag})${r.emailed ? ', client emailed' : ''}`);
        return json(200, { received: true, stored: true, emailed: !!r.emailed, tag: info.tag });
      } catch (e) {
        console.error('[retell-webhook] client call not stored', info.callId, e.message);
        return json(500, { error: 'Store failed' }); // Retell retries
      }
    }
    try {
      await sendEmail({ to: OWNER, ...templates.demoCallSummary(info) });
    } catch (e) {
      console.error('[retell-webhook] summary email failed for', info.callId, e.message);
      return json(500, { error: 'Email failed' }); // Retell retries
    }
    console.log(`[retell-webhook] summary sent for ${info.callId} (${info.tag})`);
    return json(200, { received: true, emailed: true, tag: info.tag });
  }
  return json(200, { received: true, ignored: body.event || null });
};

exports._internals = { callsToday, summaryFrom, onInbound, dayIn, withTranscript };
