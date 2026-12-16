// The client portal's numbers, gated by plan. GET /.netlify/functions/portal-data?view=<view>
//   home        this month at a glance: leads, phone leads, visitors, reviews; changes left this month;
//               the setup checklist; the newest leads; the latest report
//   leads       real leads (newest first) and, on a plan with follow-up, each lead's follow-up status
//   calls       Front Desk only: every answered call with its summary and full transcript
//   analytics   this month and last month: leads, phone leads (Front Desk), visitors, calls from Google,
//               reviews; and six months of leads
//   reports     the monthly reports ready to read
//   report      one report (&id=), with the same view the PDF uses
// Owner and staff of a business read their own business. An admin may add &as=<business id> to see
// exactly what that client sees (read-only: this function never writes).
//
// The plan decides what is sent at all, not just what is drawn (portal/lib/plan-core.js entitlements):
// a Lead Catch client's response has no follow-up fields and no calls; a client without an active plan gets
// only the plan, setup and billing basics. Numbers are counted from the raw rows each time.
const sb = require('../lib/supabase');
const { resolveBusiness } = require('../lib/access');
const { json, bearer } = require('../lib/http');
const numbers = require('../lib/client-numbers');
const P = require('../../portal/lib/plan-core.js');
const R = require('../../portal/lib/report-core.js');
const gbp = require('../lib/gbp');

const VIEWS = ['home', 'leads', 'calls', 'analytics', 'reports', 'report'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safe = (p) => p.catch(() => null);

function leadOut(l) {
  return { id: l.id, received_at: l.received_at, name: l.contact_name, email: l.email, phone: l.phone, service: l.service, message: l.message, source_page: l.source_page };
}

// Follow-up status for leads that went through Autopilot, by autopilot lead id.
async function followupStatus(ids) {
  if (!ids.length) return {};
  const list = ids.slice(0, 300).join(',');
  const [leads, sends] = await Promise.all([
    sb.db('GET', `autopilot_leads?select=id,status,status_at,replied_at,stop_reason,next_step,next_due_at&id=in.(${list})`).catch(() => []),
    sb.db('GET', `autopilot_sends?select=lead_id,kind,status,sent_at&lead_id=in.(${list})&limit=2000`).catch(() => []),
  ]);
  const out = {};
  for (const l of leads || []) out[l.id] = { status: l.status, status_at: l.status_at, replied_at: l.replied_at, stopped: l.stop_reason || null, next_step: l.next_step, next_due_at: l.next_due_at, sends: {} };
  for (const s of sends || []) if (out[s.lead_id]) out[s.lead_id].sends[s.kind] = { status: s.status, at: s.sent_at };
  return out;
}

async function setupState(profile) {
  const [setup, google, checks] = await Promise.all([
    safe(sb.db('GET', `client_setup?select=*&business_id=eq.${profile.id}`)),
    safe(sb.db('GET', `google_connections?select=ga4_status,gbp_status,ga4_property_id,gbp_location_id,last_pull_at&business_id=eq.${profile.id}`)),
    safe(sb.db('GET', `health_checks?select=ok,checked_at,url,response_ms&business_id=eq.${profile.id}&order=checked_at.desc&limit=1`)),
  ]);
  const s = (setup && setup[0]) || {}, g = (google && google[0]) || {};
  const lastCheck = (checks && checks[0]) || null;
  // The Google profile card: its status and the client's next step. Absent until the table exists.
  const card = P.isActive(profile) ? await gbp.clientView(profile).catch(() => ({ available: false })) : { available: false };
  return { checklist: P.setupChecklist({ profile, setup: s, google: g, lastCheck, gbpStatus: card.available ? card.status : undefined }), lastCheck,
    google: { ga4: g.ga4_status || 'not_connected', gbp: g.gbp_status || 'not_connected' }, gbp: card };
}

async function allowanceNow(profile) {
  const [reqs, overrides] = await Promise.all([
    sb.db('GET', `requests?select=id,type,title,status,created_at,updated_at,allowance_month,counts_toward_allowance&account_id=eq.${profile.id}&order=created_at.desc&limit=500`).catch(() => []),
    sb.db('GET', `plan_overrides?select=month,kind,amount,revoked_at&business_id=eq.${profile.id}&limit=500`).catch(() => []),
  ]);
  const a = P.allowance({ requests: reqs || [], overrides: overrides || [] });
  return { ...a, queued: a.queued.map((q) => ({ id: q.id, title: q.title, month: P.requestMonth(q) })), line: P.allowanceLine(a), nextMonth: P.addMonths(a.month, 1) };
}

// This month and last month, as the Home and Analytics views show them.
async function twoMonths(profile, ent) {
  const month = P.monthOf(), prev = P.addMonths(month, -1), months = [prev, month];
  const [leads, g, calls] = await Promise.all([
    numbers.leadRows(profile.id, months).catch(() => []),
    numbers.google(profile.id, months).catch(() => ({ connected: { ga4: false, gbp: false }, status: { ga4: 'not_connected', gbp: 'not_connected' }, by: {} })),
    ent.calls ? numbers.callRows(profile.id, months).catch(() => []) : Promise.resolve(null),
  ]);
  const lc = numbers.leadCounts(leads, months);
  const out = { month, prev, leads: { now: lc[month].real, prev: lc[prev].real, excluded: { test: lc[month].test, spam: lc[month].spam, duplicate: lc[month].duplicate } }, google: { connected: g.connected, status: g.status } };
  const gm = (m) => g.by[m] || {};
  out.google.visitors = { now: gm(month).visitors ?? null, prev: gm(prev).visitors ?? null };
  out.google.gbpCalls = { now: gm(month).gbp_calls ?? null, prev: gm(prev).gbp_calls ?? null };
  out.google.directions = { now: gm(month).gbp_directions ?? null, prev: gm(prev).gbp_directions ?? null };
  out.google.searches = { now: gm(month).gbp_searches ?? null, prev: gm(prev).gbp_searches ?? null };
  out.google.newReviews = { now: gm(month).new_reviews ?? null, prev: gm(prev).new_reviews ?? null };
  out.google.reviewsTotal = gm(month).reviews_total ?? gm(prev).reviews_total ?? null;
  out.google.rating = gm(month).rating ?? gm(prev).rating ?? null;
  out.google.pulledAt = gm(month).gbp_pulled_at || gm(month).ga4_pulled_at || null;
  if (calls) {
    const cc = numbers.callCounts(calls, months);
    out.calls = { now: cc[month].answered, prev: cc[prev].answered };
    out.phoneLeads = { now: cc[month].leads, prev: cc[prev].leads };
  }
  return out;
}

async function view(name, profile, ent, query) {
  if (name === 'home') {
    const [setup, allowance, nums, latest, report] = await Promise.all([
      setupState(profile),
      ent.changes ? allowanceNow(profile) : Promise.resolve(null),
      ent.leads ? twoMonths(profile, ent) : Promise.resolve(null),
      ent.leads ? sb.db('GET', `leads?select=id,received_at,contact_name,email,phone,service,message,source_page&business_id=eq.${profile.id}&classification=eq.real&order=received_at.desc&limit=5`).catch(() => []) : Promise.resolve([]),
      ent.reports ? sb.db('GET', `value_reports?select=id,month,status,generated_at&business_id=eq.${profile.id}&status=in.(ready,sent)&order=month.desc&limit=1`).catch(() => []) : Promise.resolve([]),
    ]);
    return { setup, allowance, numbers: nums, latestLeads: (latest || []).map(leadOut), latestReport: (report && report[0]) || null };
  }
  if (!ent.active) return { locked: true, reason: 'plan_inactive' };
  if (name === 'leads') {
    const since = new Date(Date.now() - 400 * 86400000).toISOString();
    const rows = (await sb.db('GET', `leads?select=*&business_id=eq.${profile.id}&classification=eq.real&received_at=gte.${encodeURIComponent(since)}&order=received_at.desc&limit=500`)) || [];
    const list = rows.map(leadOut);
    if (ent.followups) {
      const fu = await followupStatus(rows.map((r) => r.autopilot_lead_id).filter(Boolean));
      rows.forEach((r, i) => { list[i].followup = r.autopilot_lead_id && fu[r.autopilot_lead_id] ? fu[r.autopilot_lead_id] : null; });
    }
    const month = P.monthOf();
    const excluded = await numbers.leadRows(profile.id, [month]).then((x) => numbers.leadCounts(x, [month])[month]).catch(() => null);
    return { leads: list, followups: ent.followups, excluded: excluded ? { test: excluded.test, spam: excluded.spam, duplicate: excluded.duplicate } : null };
  }
  if (name === 'calls') {
    if (!ent.calls) return { locked: true, reason: 'plan', needs: 'front_desk' };
    const rows = (await sb.db('GET', `calls?select=id,started_at,created_at,duration_s,caller_name,caller_number,callback_number,caller_email,tag,is_lead,summary,transcript,ended_reason&business_id=eq.${profile.id}&order=created_at.desc&limit=300`)) || [];
    const setup = await safe(sb.db('GET', `client_setup?select=front_desk_status,front_desk_live_at&business_id=eq.${profile.id}`));
    return { calls: rows, line: (setup && setup[0]) || { front_desk_status: 'not_started' } };
  }
  if (name === 'analytics') {
    const nums = await twoMonths(profile, ent);
    const months = Array.from({ length: 6 }, (_, i) => P.addMonths(P.monthOf(), i - 5));
    const [leads, calls] = await Promise.all([
      numbers.leadRows(profile.id, months).catch(() => []),
      ent.calls ? numbers.callRows(profile.id, months).catch(() => []) : Promise.resolve(null),
    ]);
    const lc = numbers.leadCounts(leads, months);
    const cc = calls ? numbers.callCounts(calls, months) : null;
    const trend = months.map((m) => ({ month: m, leads: lc[m].real, phoneLeads: cc ? cc[m].leads : undefined }));
    return { numbers: nums, trend };
  }
  if (name === 'reports') {
    if (!ent.reports) return { locked: true, reason: 'plan' };
    const rows = (await sb.db('GET', `value_reports?select=id,month,status,generated_at,emailed_at,data&business_id=eq.${profile.id}&status=in.(ready,sent)&order=month.desc&limit=36`)) || [];
    return { reports: rows.map((r) => ({ id: r.id, month: r.month, generated_at: r.generated_at, emailed_at: r.emailed_at, leads: r.data && r.data.leads ? r.data.leads.real : null, phoneLeads: r.data && r.data.phoneLeads ? r.data.phoneLeads.count : null })) };
  }
  if (name === 'report') {
    if (!ent.reports) return { locked: true, reason: 'plan' };
    if (!UUID.test(query.id || '')) return { error: 'not_found' };
    const rows = await sb.db('GET', `value_reports?select=*&id=eq.${query.id}&business_id=eq.${profile.id}&status=in.(ready,sent)`);
    const r = rows && rows[0];
    if (!r) return { error: 'not_found' };
    return { report: { id: r.id, month: r.month, generated_at: r.generated_at }, view: R.view({ ...r.data, note: r.note || (r.data && r.data.note) }) };
  }
  return { error: 'unknown_view' };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });
  const qs = event.queryStringParameters || {};
  const name = qs.view;
  if (!VIEWS.includes(name)) return json(422, { error: 'Unknown view.' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const requested = qs.as && UUID.test(qs.as) ? qs.as : null;
  const access = await resolveBusiness(user, requested);
  if (!access) return json(403, { error: 'Not allowed.' });
  try {
    const profile = access.businessId === user.id ? access.profile : await sb.getProfile(access.businessId);
    if (!profile) return json(404, { error: 'We couldn\'t find that business.' });
    const ent = P.entitlements(profile);
    const body = await view(name, profile, ent, qs);
    if (body.error === 'not_found') return json(404, { error: 'That report isn\'t available.' });
    // A feature the plan doesn't include is refused outright: its data is never sent.
    if (body.locked) return json(403, { error: body.reason === 'plan_inactive' ? 'Your plan isn\'t active.' : 'This isn\'t part of your plan.', locked: true, reason: body.reason, plan: { key: ent.plan, name: ent.name, active: ent.active } });
    return json(200, { view: name, plan: { key: ent.plan, name: ent.name, active: ent.active }, entitlements: ent, viewingAs: access.role === 'admin' && requested ? { id: profile.id, business: profile.business_name } : null, ...body });
  } catch (e) {
    console.error('portal-data', name, e.message);
    return json(502, { error: 'We couldn\'t load this just now. Please try again in a moment.' });
  }
};

exports._internals = { view, followupStatus, leadOut };
