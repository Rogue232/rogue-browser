// Pure helpers for the first-party analytics pipeline (no I/O here, so they're unit-tested).
const crypto = require('crypto');

const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|embedly|pingdom|uptime|monitor|curl|wget|python-requests|httpclient|axios|go-http-client|java\/|phantomjs|puppeteer|playwright/i;

function isBot(ua) {
  return !ua || BOT_RE.test(String(ua));
}

// Origins are compared exactly (scheme + host + port). 'https://Example.com/' → 'https://example.com'.
function normalizeOrigin(o) {
  if (!o || typeof o !== 'string') return null;
  try {
    const u = new URL(o.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

function originAllowed(origin, allowed) {
  const o = normalizeOrigin(origin);
  if (!o || !Array.isArray(allowed)) return false;
  return allowed.some((a) => normalizeOrigin(a) === o);
}

// The default allowlist for a domain: the bare and www. https origins.
function originsForDomain(domain) {
  if (!domain) return [];
  return [`https://${domain}`, `https://www.${domain}`];
}

// Path only — never the query string or hash, which can carry personal data.
function cleanPath(p) {
  if (typeof p !== 'string' || !p) return '/';
  let path = p.split(/[?#]/)[0].trim();
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/$/, '');
  return path.slice(0, 300);
}

// Referrer host only; same-site and unparseable referrers count as direct (null).
function refHost(referrer, ownHost) {
  if (!referrer || typeof referrer !== 'string') return null;
  try {
    const h = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '');
    const own = String(ownHost || '').toLowerCase().replace(/^www\./, '');
    if (!h || h === own) return null;
    return h.slice(0, 120);
  } catch {
    return null;
  }
}

function deviceClass(width) {
  const w = Number(width) || 0;
  if (w <= 0) return null;
  if (w < 768) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

function viewportBucket(width) {
  const w = Number(width) || 0;
  if (w <= 0) return null;
  if (w < 480) return 'xs';
  if (w < 768) return 'sm';
  if (w < 1024) return 'md';
  if (w < 1440) return 'lg';
  return 'xl';
}

const EVENT_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const KEY_RE = /^ss_[a-z0-9]{20}$/;

// Validates the tracker's beacon. Returns { ok, clean } or { ok: false, error }.
function validateBeacon(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad_body' };
  const key = String(body.k || '');
  if (!KEY_RE.test(key)) return { ok: false, error: 'bad_key' };
  if (body.t !== 'pv' && body.t !== 'ev') return { ok: false, error: 'bad_type' };
  let name = null;
  if (body.t === 'ev') {
    name = String(body.n || '').toLowerCase();
    if (!EVENT_RE.test(name)) return { ok: false, error: 'bad_event' };
  }
  return {
    ok: true,
    clean: {
      key,
      kind: body.t === 'pv' ? 'pageview' : 'event',
      path: cleanPath(body.p),
      referrer: body.t === 'pv' && typeof body.r === 'string' ? body.r.slice(0, 500) : null,
      width: Number(body.w) || 0,
      name,
    },
  };
}

// Auto-provision decision (pure): analytics turns itself on when a plan activates, as long as
// the account has a usable domain on file and no analytics site yet. Returns the domain to
// provision, or null when it should not happen (no plan, plan not active, no domain, already on).
function shouldProvisionAnalytics(profile, existingSite, normalizedDomain) {
  if (!profile || existingSite) return null;
  if (!profile.plan || profile.plan_status !== 'active') return null;
  return normalizedDomain || null;
}

function newSiteKey() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(20);
  let out = 'ss_';
  for (let i = 0; i < 20; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

// Daily visitor id. The salt is deleted after two days, so ids can't be linked across days.
function visitorId(salt, siteId, ip, ua) {
  return crypto.createHash('sha256').update(`${salt}|${siteId}|${ip || ''}|${ua || ''}`).digest('hex').slice(0, 24);
}

// Calendar day (YYYY-MM-DD) in a timezone.
function localDay(timeZone, date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function validTimeZone(tz) {
  if (typeof tz !== 'string' || !tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// Service-page patterns: '/services' style prefixes, at most 20, each under 80 chars.
function cleanPatterns(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const p = cleanPath(raw.trim());
    if (p === '/' || p.length > 80) continue;
    if (!out.includes(p)) out.push(p);
  }
  return out.slice(0, 20);
}

module.exports = {
  isBot, normalizeOrigin, originAllowed, originsForDomain, cleanPath, refHost, deviceClass,
  viewportBucket, validateBeacon, shouldProvisionAnalytics, newSiteKey, visitorId, localDay, validTimeZone, cleanPatterns, KEY_RE,
};
