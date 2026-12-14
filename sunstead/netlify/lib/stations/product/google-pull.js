// Google numbers per client (portal Analytics view, monthly report). Once a day, for every client whose
// GA4 property or Google Business Profile is on record (google_connections), pull this month and last
// month and store them in google_metrics:
//   GA4                visitors (active users) and quote-form conversions (key events)
//   Business Profile   calls, direction requests, times shown on Google (Search + Maps), review count,
//                      average rating, new reviews in the month
// A number that wasn't pulled stays null and the portal says "not available"; a real zero is stored as 0.
// Nothing is ever estimated.
//
// Access: the client adds Sunstead's Google account as a Viewer on their GA4 property and as a Manager
// on their Business Profile during onboarding. That account's OAuth refresh token is what this file
// uses. Built dark: until GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and
// GOOGLE_OAUTH_REFRESH_TOKEN are set in Netlify, it calls nothing and records `gated` in the audit log.
// Read-only toward Google: no write scope is ever requested.
const sb = require('../../supabase');
const { audit } = require('../../audit');
const P = require('../../../../portal/lib/plan-core.js');

const STATION = 'D8.0';
const QUOTE_EVENTS = ['generate_lead', 'form_submit', 'quote_request', 'submit_quote', 'contact_form_submit'];
const IMPRESSIONS = ['BUSINESS_IMPRESSIONS_DESKTOP_SEARCH', 'BUSINESS_IMPRESSIONS_MOBILE_SEARCH', 'BUSINESS_IMPRESSIONS_DESKTOP_MAPS', 'BUSINESS_IMPRESSIONS_MOBILE_MAPS'];

function configured(env = process.env) {
  return !!(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && env.GOOGLE_OAUTH_REFRESH_TOKEN);
}

async function accessToken({ fetchImpl = fetch, env = process.env } = {}) {
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: env.GOOGLE_OAUTH_CLIENT_ID, client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET, refresh_token: env.GOOGLE_OAUTH_REFRESH_TOKEN }).toString(),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw Object.assign(new Error(`Google sign-in failed (${res.status})`), { status: res.status });
  return body.access_token;
}

// First and last day of a month ('YYYY-MM-01'), with the last day capped at today for the current month.
function range(month, now = new Date()) {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  return { start: month, end: last < today ? last : today };
}

async function call(fetchImpl, token, url, init = {}) {
  const res = await fetchImpl(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (body && body.error && (body.error.message || body.error.status)) || `HTTP ${res.status}`;
    throw Object.assign(new Error(msg), { status: res.status });
  }
  return body;
}

async function ga4Month(propertyId, month, { token, fetchImpl = fetch, now } = {}) {
  const r = range(month, now);
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`;
  const users = await call(fetchImpl, token, url, { method: 'POST', body: JSON.stringify({ dateRanges: [{ startDate: r.start, endDate: r.end }], metrics: [{ name: 'activeUsers' }] }) });
  const visitors = users.rows && users.rows[0] ? Number(users.rows[0].metricValues[0].value) || 0 : 0;
  const ev = await call(fetchImpl, token, url, { method: 'POST', body: JSON.stringify({
    dateRanges: [{ startDate: r.start, endDate: r.end }], dimensions: [{ name: 'eventName' }], metrics: [{ name: 'keyEvents' }],
    dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: QUOTE_EVENTS } } },
  }) });
  const conversions = (ev.rows || []).reduce((s, row) => s + (Number(row.metricValues[0].value) || 0), 0);
  return { visitors, form_conversions: conversions };
}

function sumSeries(resp, names) {
  let total = 0;
  for (const multi of resp.multiDailyMetricTimeSeries || []) {
    for (const s of multi.dailyMetricTimeSeries || []) {
      if (!names.includes(s.dailyMetric)) continue;
      for (const dv of (s.timeSeries && s.timeSeries.datedValues) || []) total += Number(dv.value) || 0;
    }
  }
  return total;
}

async function gbpMonth(conn, month, { token, fetchImpl = fetch, now } = {}) {
  const r = range(month, now);
  const loc = String(conn.gbp_location_id).replace(/^.*?(locations\/[^/]+)$/, '$1');
  const [sy, sm, sd] = r.start.split('-').map(Number), [ey, em, ed] = r.end.split('-').map(Number);
  const qs = new URLSearchParams();
  ['CALL_CLICKS', 'BUSINESS_DIRECTION_REQUESTS', ...IMPRESSIONS].forEach((m) => qs.append('dailyMetrics', m));
  qs.set('dailyRange.startDate.year', sy); qs.set('dailyRange.startDate.month', sm); qs.set('dailyRange.startDate.day', sd);
  qs.set('dailyRange.endDate.year', ey); qs.set('dailyRange.endDate.month', em); qs.set('dailyRange.endDate.day', ed);
  const perf = await call(fetchImpl, token, `https://businessprofileperformance.googleapis.com/v1/${loc}:fetchMultiDailyMetricsTimeSeries?${qs}`);
  const out = { gbp_calls: sumSeries(perf, ['CALL_CLICKS']), gbp_directions: sumSeries(perf, ['BUSINESS_DIRECTION_REQUESTS']), gbp_searches: sumSeries(perf, IMPRESSIONS) };
  // Reviews need the account as well as the location (the v4 reviews endpoint). Without it, reviews stay null.
  if (conn.gbp_account_id) {
    const acct = String(conn.gbp_account_id).replace(/^.*?(accounts\/[^/]+)$/, '$1');
    let page = null, first = true, newInMonth = 0, done = false, guard = 0;
    while (!done && guard++ < 20) {
      const body = await call(fetchImpl, token, `https://mybusiness.googleapis.com/v4/${acct}/${loc}/reviews?pageSize=50&orderBy=updateTime%20desc${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
      if (first) { out.reviews_total = Number(body.totalReviewCount) || 0; out.rating = body.averageRating != null ? Math.round(Number(body.averageRating) * 10) / 10 : null; first = false; }
      for (const rv of body.reviews || []) {
        const day = String(rv.createTime || '').slice(0, 10);
        if (day >= r.start && day <= r.end) newInMonth++;
      }
      page = body.nextPageToken || null;
      const oldest = (body.reviews || []).map((x) => String(x.updateTime || x.createTime || '').slice(0, 10)).sort()[0];
      if (!page || (oldest && oldest < r.start)) done = true;
    }
    out.new_reviews = newInMonth;
  }
  return out;
}

// One business: pull GA4 and the Business Profile for each month, store, and update the connection state.
async function pullOne(conn, months, ctx) {
  const now = ctx.now || new Date();
  const patch = { updated_at: now.toISOString(), last_pull_at: now.toISOString(), last_error: null };
  const errors = [];
  for (const month of months) {
    const row = { business_id: conn.business_id, month };
    if (conn.ga4_property_id) {
      try { Object.assign(row, await ga4Month(conn.ga4_property_id, month, ctx), { ga4_pulled_at: now.toISOString() }); patch.ga4_status = 'connected'; if (!conn.ga4_connected_at) patch.ga4_connected_at = now.toISOString(); }
      catch (e) { errors.push(`GA4: ${e.message}`); if (e.status === 403 || e.status === 404) patch.ga4_status = 'error'; }
    }
    if (conn.gbp_location_id) {
      try { Object.assign(row, await gbpMonth(conn, month, ctx), { gbp_pulled_at: now.toISOString() }); patch.gbp_status = 'connected'; if (!conn.gbp_connected_at) patch.gbp_connected_at = now.toISOString(); }
      catch (e) { errors.push(`Business Profile: ${e.message}`); if (e.status === 403 || e.status === 404) patch.gbp_status = 'error'; }
    }
    if (row.ga4_pulled_at || row.gbp_pulled_at) {
      await sb.db('POST', 'google_metrics?on_conflict=business_id,month', { body: row, prefer: 'resolution=merge-duplicates,return=minimal' });
    }
  }
  if (errors.length) patch.last_error = errors.join(' · ').slice(0, 500);
  await sb.db('PATCH', `google_connections?business_id=eq.${conn.business_id}`, { body: patch, prefer: 'return=minimal' });
  await accessFlags(conn, patch, errors, now).catch((e) => console.error('[google-pull] flag', e.message));
  await audit({ station: STATION, kind: 'google.pull', businessId: conn.business_id, target: [conn.ga4_property_id && `ga4:${conn.ga4_property_id}`, conn.gbp_location_id].filter(Boolean).join(' '), outcome: errors.length ? 'failed' : 'done', detail: errors.length ? patch.last_error : months.join(', ') });
  return { ok: !errors.length, errors };
}

// Access that stops working (Google answers 403 or 404: the client removed us, or the ID is wrong) goes
// to the owner's exception queue, one open flag per client per service. The portal tells the client
// "Sunstead has been told", so this is what makes that true. A pull that works again closes the flag.
const SERVICES = { ga4: ['Google Analytics', 'GA4:'], gbp: ['Google Business Profile', 'Business Profile:'] };
async function accessFlags(conn, patch, errors, now) {
  for (const [key, [label, prefix]] of Object.entries(SERVICES)) {
    const status = patch[`${key}_status`];
    const source = `google:${conn.business_id}:${key}`;
    if (status === 'error') {
      const why = (errors.find((e) => e.startsWith(prefix)) || '').slice(prefix.length).trim();
      await sb.db('POST', 'risk_flags?on_conflict=kind,source_id', {
        body: { kind: 'other', source_id: source, business_id: conn.business_id, opened_at: now.toISOString(), resolved_at: null, resolved_by: null,
          title: `${label} access stopped working`,
          detail: `Google refused the daily pull${why ? ` ("${why.slice(0, 160)}")` : ''}. Their portal shows no ${key === 'ga4' ? 'visitor' : 'Business Profile'} numbers until access is back: ask the client to re-add the studio's Google account, or correct the ID in Owner view → client → Google.` },
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
    } else if (status === 'connected' && conn[`${key}_status`] === 'error') {
      await sb.db('PATCH', `risk_flags?kind=eq.other&source_id=eq.${encodeURIComponent(source)}&resolved_at=is.null`, { body: { resolved_at: now.toISOString(), resolved_by: 'the daily pull worked again' }, prefer: 'return=minimal' });
    }
  }
}

// The daily run. deps (tests): { fetchImpl, env, now }. Never throws.
async function runAll(deps = {}) {
  const env = deps.env || process.env, now = deps.now || new Date();
  if (!configured(env)) {
    await audit({ station: STATION, kind: 'google.pull', outcome: 'gated', detail: 'Google credentials are not set in Netlify; nothing pulled' });
    return { ran: false, reason: 'not configured' };
  }
  try {
    const conns = ((await sb.db('GET', 'google_connections?select=*&limit=1000')) || []).filter((c) => c.ga4_property_id || c.gbp_location_id);
    if (!conns || !conns.length) return { ran: true, pulled: 0 };
    const token = await accessToken({ fetchImpl: deps.fetchImpl || fetch, env });
    const months = [P.monthOf(now), P.addMonths(P.monthOf(now), -1)];
    let ok = 0, failed = 0;
    for (const c of conns) {
      const r = await pullOne(c, months, { token, fetchImpl: deps.fetchImpl || fetch, now }).catch((e) => ({ ok: false, errors: [e.message] }));
      if (r.ok) ok++; else failed++;
    }
    return { ran: true, pulled: ok, failed };
  } catch (e) {
    await audit({ station: STATION, kind: 'google.pull', outcome: 'failed', detail: e.message });
    return { ran: false, error: e.message };
  }
}

module.exports = { configured, accessToken, ga4Month, gbpMonth, pullOne, runAll, range, sumSeries, accessFlags, STATION, QUOTE_EVENTS };
