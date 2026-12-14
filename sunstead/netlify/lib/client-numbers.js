// One client's numbers for any month, counted from the raw rows every time (ORCHESTRA D0.15: reports are
// recounted, never carried forward). Used by the portal (Home, Analytics) and the monthly report.
//   leads        real form leads (tests, spam and duplicates never count), and the classification totals
//   phone leads  Front Desk calls tagged "New lead" (counted separately, never added to form leads)
//   calls        Front Desk calls answered (spam left out)
//   google       the stored GA4 / Business Profile numbers, and whether access is connected
//   follow-up    Autopilot sends and won/lost marks for this business's leads
//   work         updates and fixes made live, site checks run
// Months are calendar months in America/New_York ('YYYY-MM-01').
const sb = require('./supabase');
const P = require('../../portal/lib/plan-core.js');

// The UTC instant a month starts in New York: EDT (UTC-4) from April to November, EST (UTC-5) otherwise.
function monthStartUtc(month) {
  const m = Number(month.slice(5, 7));
  const off = m >= 4 && m <= 11 ? 4 : 5;
  return `${month}T0${off}:00:00.000Z`;
}
function span(months) {
  const sorted = months.slice().sort();
  return { from: monthStartUtc(sorted[0]), to: monthStartUtc(P.addMonths(sorted[sorted.length - 1], 1)) };
}
const q = (s) => encodeURIComponent(s);

async function leadRows(businessId, months, fields = 'id,received_at,classification,service') {
  const { from, to } = span(months);
  return (await sb.db('GET', `leads?select=${fields}&business_id=eq.${businessId}&received_at=gte.${q(from)}&received_at=lt.${q(to)}&order=received_at.desc&limit=5000`)) || [];
}
async function callRows(businessId, months, fields = 'id,started_at,created_at,tag,is_lead') {
  const { from, to } = span(months);
  return (await sb.db('GET', `calls?select=${fields}&business_id=eq.${businessId}&created_at=gte.${q(from)}&created_at=lt.${q(to)}&order=created_at.desc&limit=5000`)) || [];
}

function leadCounts(rows, months) {
  const out = Object.fromEntries(months.map((m) => [m, { real: 0, test: 0, spam: 0, duplicate: 0, services: {} }]));
  for (const r of rows) {
    const m = P.monthOf(r.received_at);
    if (!out[m]) continue;
    out[m][r.classification] = (out[m][r.classification] || 0) + 1;
    if (r.classification === 'real' && r.service) out[m].services[r.service] = (out[m].services[r.service] || 0) + 1;
  }
  return out;
}
function callCounts(rows, months) {
  const out = Object.fromEntries(months.map((m) => [m, { answered: 0, leads: 0 }]));
  for (const r of rows) {
    const m = P.monthOf(r.started_at || r.created_at);
    if (!out[m] || r.tag === 'Spam') continue;
    out[m].answered++;
    if (r.is_lead) out[m].leads++;
  }
  return out;
}

async function google(businessId, months) {
  const [conn, rows] = await Promise.all([
    sb.db('GET', `google_connections?select=*&business_id=eq.${businessId}`).then((r) => (r && r[0]) || null).catch(() => null),
    sb.db('GET', `google_metrics?select=*&business_id=eq.${businessId}&month=in.(${months.join(',')})`).catch(() => []),
  ]);
  const by = Object.fromEntries((rows || []).map((r) => [String(r.month).slice(0, 10), r]));
  // Connected means access was granted and at least one pull worked (status connected).
  const connected = { ga4: !!(conn && conn.ga4_status === 'connected'), gbp: !!(conn && conn.gbp_status === 'connected') };
  // not_connected | pending (ID saved, no pull has worked yet) | connected | error (access stopped working)
  const status = { ga4: (conn && conn.ga4_status) || 'not_connected', gbp: (conn && conn.gbp_status) || 'not_connected' };
  return { conn, connected, status, by };
}

// Autopilot follow-up for this business: its leads link to autopilot_leads (leads.autopilot_lead_id).
async function followups(businessId, months) {
  const { from, to } = span(months);
  const links = (await sb.db('GET', `leads?select=autopilot_lead_id&business_id=eq.${businessId}&autopilot_lead_id=not.is.null&limit=5000`).catch(() => [])) || [];
  const ids = [...new Set(links.map((l) => l.autopilot_lead_id))];
  const out = Object.fromEntries(months.map((m) => [m, { instant: 0, followups: 0, reviews: 0, won: 0, lost: 0 }]));
  if (!ids.length) return out;
  const list = ids.slice(0, 500).join(',');
  const [sends, events] = await Promise.all([
    sb.db('GET', `autopilot_sends?select=kind,status,sent_at,created_at&lead_id=in.(${list})&status=eq.sent&created_at=gte.${q(from)}&created_at=lt.${q(to)}&limit=5000`).catch(() => []),
    sb.db('GET', `autopilot_events?select=kind,created_at&lead_id=in.(${list})&created_at=gte.${q(from)}&created_at=lt.${q(to)}&limit=5000`).catch(() => []),
  ]);
  for (const s of sends || []) {
    const m = P.monthOf(s.sent_at || s.created_at);
    if (!out[m]) continue;
    if (s.kind === 'instant') out[m].instant++;
    else if (s.kind === 'day2' || s.kind === 'day7') out[m].followups++;
    else if (s.kind === 'review') out[m].reviews++;
  }
  for (const e of events || []) {
    const m = P.monthOf(e.created_at);
    if (out[m] && (e.kind === 'won' || e.kind === 'lost')) out[m][e.kind]++;
  }
  return out;
}

async function work(businessId, month) {
  const { from, to } = span([month]);
  const [reqs, checks] = await Promise.all([
    sb.db('GET', `requests?select=type,status,updated_at&account_id=eq.${businessId}&status=eq.done&updated_at=gte.${q(from)}&updated_at=lt.${q(to)}&limit=1000`).catch(() => []),
    sb.db('GET', `health_checks?select=ok&business_id=eq.${businessId}&checked_at=gte.${q(from)}&checked_at=lt.${q(to)}&limit=2000`).catch(() => []),
  ]);
  const fixes = (reqs || []).filter((r) => r.type === 'fix_request').length;
  return { updates: (reqs || []).length - fixes, fixes, checks: (checks || []).length, checksOk: (checks || []).filter((c) => c.ok).length };
}

// The report's data for one month (value_reports.data). profile: the client's profile row.
async function monthData(profile, month) {
  const ent = P.entitlements({ ...profile, plan_status: 'active' }); // what the plan includes, for the month reported
  const prev = P.addMonths(month, -1);
  const months = [prev, month];
  const [leads, g, w, calls, fu] = await Promise.all([
    leadRows(profile.id, months),
    google(profile.id, months),
    work(profile.id, month),
    ent.calls ? callRows(profile.id, months) : Promise.resolve(null),
    ent.followups ? followups(profile.id, [month]) : Promise.resolve(null),
  ]);
  const lc = leadCounts(leads, months);
  const cur = g.by[month] || {}, before = g.by[prev] || {};
  const data = {
    version: 1, month, business: profile.business_name || '', plan: ent.plan, planName: ent.name,
    leads: {
      real: lc[month].real, prev: lc[prev].real, excluded: { test: lc[month].test, spam: lc[month].spam, duplicate: lc[month].duplicate },
      byService: Object.entries(lc[month].services).sort((a, b) => b[1] - a[1]).slice(0, 5),
    },
    google: {
      connected: g.connected,
      visitors: cur.visitors ?? null, visitorsPrev: before.visitors ?? null, formConversions: cur.form_conversions ?? null,
      gbpCalls: cur.gbp_calls ?? null, gbpCallsPrev: before.gbp_calls ?? null, directions: cur.gbp_directions ?? null, searches: cur.gbp_searches ?? null,
      reviewsTotal: cur.reviews_total ?? null, rating: cur.rating == null ? null : Number(cur.rating), newReviews: cur.new_reviews ?? null,
    },
    work: w,
  };
  if (calls) {
    const cc = callCounts(calls, months);
    data.calls = { answered: cc[month].answered, prev: cc[prev].answered };
    data.phoneLeads = { count: cc[month].leads, prev: cc[prev].leads };
  }
  if (fu) data.followups = fu[month];
  return data;
}

module.exports = { monthStartUtc, span, leadRows, callRows, leadCounts, callCounts, google, followups, work, monthData };
