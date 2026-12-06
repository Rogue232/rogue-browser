// Receives page views and call/quote clicks from the tracking snippet (/ss.js) on client websites.
// Privacy: no cookies, no IP stored, path only (no query string), referrer host only.
// Checks: valid payload, known site key, origin on the site's allowlist, bots and Do Not Track dropped;
// rate limits and the daily cap are enforced in the database (analytics_ingest).
// Never returns a 500: the tracker ignores responses, and a failure here must not affect the client's site.
const sb = require('../lib/supabase');
const { json } = require('../lib/http');
const A = require('../lib/analytics');

const SITE_TTL = 5 * 60 * 1000;
const MISS_TTL = 60 * 1000;
const sites = new Map(); // site_key -> { site, at }
const salts = new Map(); // YYYY-MM-DD -> salt

function noContent(origin) {
  const headers = { 'Cache-Control': 'no-store' };
  if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers.Vary = 'Origin'; }
  return { statusCode: 204, headers, body: '' };
}

async function findSite(key) {
  const hit = sites.get(key);
  if (hit && Date.now() - hit.at < (hit.site ? SITE_TTL : MISS_TTL)) return hit.site;
  const rows = await sb.db('GET', `analytics_sites?select=id,allowed_origins,timezone,daily_cap&site_key=eq.${encodeURIComponent(key)}`);
  const site = rows && rows[0] ? rows[0] : null;
  sites.set(key, { site, at: Date.now() });
  return site;
}

async function saltFor(day) {
  if (salts.has(day)) return salts.get(day);
  const salt = await sb.db('POST', 'rpc/analytics_salt', { body: { p_day: day } });
  if (typeof salt !== 'string' || !salt) throw new Error('no salt');
  if (salts.size > 4) salts.clear();
  salts.set(day, salt);
  return salt;
}

function header(event, name) {
  const h = event.headers || {};
  return h[name] || h[name.toLowerCase()] || '';
}

exports.handler = async (event) => {
  const origin = header(event, 'origin');
  if (event.httpMethod === 'OPTIONS') return noContent(null);
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
    if (raw.length > 2048) return json(413, { error: 'Payload too large' });
    let body;
    try { body = JSON.parse(raw); } catch { return json(400, { error: 'Bad payload' }); }

    const check = A.validateBeacon(body);
    if (!check.ok) return json(400, { error: check.error });

    const ua = header(event, 'user-agent');
    if (A.isBot(ua) || header(event, 'dnt') === '1' || header(event, 'sec-gpc') === '1') return noContent(null);

    const site = await findSite(check.clean.key);
    if (!site) return json(404, { error: 'unknown_site' });
    if (!A.originAllowed(origin, site.allowed_origins)) return json(403, { error: 'origin_not_allowed' });

    const ip = header(event, 'x-nf-client-connection-ip') || String(header(event, 'x-forwarded-for')).split(',')[0].trim();
    const day = A.localDay(site.timezone);
    const salt = await saltFor(day);
    const ownHost = new URL(origin).hostname;

    const result = await sb.db('POST', 'rpc/analytics_ingest', {
      body: {
        p_site: site.id,
        p_cap: site.daily_cap,
        p_kind: check.clean.kind,
        p_path: check.clean.path,
        p_ref: A.refHost(check.clean.referrer, ownHost),
        p_device: A.deviceClass(check.clean.width),
        p_vp: A.viewportBucket(check.clean.width),
        p_name: check.clean.name,
        p_visitor: A.visitorId(salt, site.id, ip, ua),
      },
    });
    if (result === 'rate_limited' || result === 'capped') return json(429, { error: result });
    return noContent(origin);
  } catch (e) {
    console.error('collect', e.message);
    return json(202, { ok: false, error: 'not_recorded' });
  }
};
