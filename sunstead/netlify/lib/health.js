// Website health: is it up, how fast, when do the SSL certificate and the domain expire.
// Every lookup fails soft — a missing number is null, never an exception.
const tls = require('tls');
const { normalizeDomain, registrableDomain } = require('./domain');

function withTimeout(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

async function checkHttp(url, fetchImpl = fetch) {
  const t = withTimeout(10000);
  const started = Date.now();
  try {
    // Only the answer matters here, so ask for the first 16 KB and drop the rest: a check that pulled a
    // whole page four times a day would be spending the site's own hosting allowance.
    const res = await fetchImpl(url, { method: 'GET', redirect: 'follow', signal: t.signal, headers: { 'User-Agent': 'SunsteadHealthCheck/1.0 (+uptime monitor)', Range: 'bytes=0-16383', 'Accept-Encoding': 'identity' } });
    const out = { ok: res.status < 400, status: res.status === 206 ? 200 : res.status, ms: Date.now() - started, error: null };
    try { if (res.body && typeof res.body.cancel === 'function') await res.body.cancel(); } catch (e) { /* nothing to drop */ }
    return out;
  } catch (e) {
    return { ok: false, status: null, ms: null, error: e.name === 'AbortError' ? 'Timed out after 10 seconds' : 'Could not connect' };
  } finally {
    t.done();
  }
}

function sslExpiry(host, port = 443) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
    try {
      const socket = tls.connect({ host, port, servername: host, timeout: 7000 }, () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        const d = cert && cert.valid_to ? new Date(cert.valid_to) : null;
        finish(d && !isNaN(d) ? d.toISOString() : null);
      });
      socket.on('timeout', () => { socket.destroy(); finish(null); });
      socket.on('error', () => finish(null));
    } catch {
      finish(null);
    }
  });
}

// RDAP (the registry's public record) → the domain's expiration date, or null.
function parseRdapExpiry(rdap) {
  if (!rdap || !Array.isArray(rdap.events)) return null;
  const e = rdap.events.find((x) => x && /expiration/i.test(x.eventAction || ''));
  if (!e || !e.eventDate) return null;
  const d = new Date(e.eventDate);
  return isNaN(d) ? null : d.toISOString();
}

async function domainExpiry(domain, fetchImpl = fetch) {
  const reg = registrableDomain(domain);
  if (!reg) return null;
  const t = withTimeout(8000);
  try {
    const res = await fetchImpl(`https://rdap.org/domain/${encodeURIComponent(reg)}`, { redirect: 'follow', signal: t.signal, headers: { Accept: 'application/rdap+json, application/json' } });
    if (!res.ok) return null;
    return parseRdapExpiry(await res.json());
  } catch {
    return null;
  } finally {
    t.done();
  }
}

function daysUntil(iso, now = Date.now()) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (isNaN(t)) return null;
  return Math.floor((t - now) / 86400000);
}

// Full check for a profile's domain. Returns a health_checks row (minus business_id), or null if no real domain.
async function checkSite(rawDomain, deps = {}) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return null;
  const url = `https://${domain}`;
  const [http, ssl, reg] = await Promise.all([
    checkHttp(url, deps.fetch),
    (deps.sslExpiry || sslExpiry)(domain),
    domainExpiry(domain, deps.fetch),
  ]);
  return {
    url,
    ok: http.ok,
    status_code: http.status,
    response_ms: http.ms,
    ssl_expires_at: ssl,
    domain_expires_at: reg,
    error: http.error || (http.status && http.status >= 400 ? `Returned HTTP ${http.status}` : null),
  };
}

module.exports = { checkSite, checkHttp, sslExpiry, domainExpiry, parseRdapExpiry, daysUntil };
