// Domain helpers shared by analytics, health checks and (later) domain verification.

const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

// Bare lowercase domain ('example.com') from whatever the client typed, or null.
function normalizeDomain(input) {
  if (typeof input !== 'string' || !input) return null;
  let d = input.trim().toLowerCase();
  d = d.replace(/^https?:\/\//, '');
  d = d.split(/[/?#]/)[0];
  d = d.replace(/:\d+$/, '');
  d = d.replace(/^www\./, '');
  d = d.replace(/\.$/, '');
  if (d === 'none yet' || d === 'none') return null;
  if (!d.includes('.') || !DOMAIN_RE.test(d)) return null;
  return d;
}

// Second-level public suffixes common for small businesses (co.uk, com.au, …).
const TWO_LEVEL = new Set(['co', 'com', 'net', 'org', 'gov', 'ac', 'edu']);

// The registrable domain used for registry (RDAP) lookups: shop.example.co.uk → example.co.uk.
function registrableDomain(domain) {
  const d = normalizeDomain(domain);
  if (!d) return null;
  const parts = d.split('.');
  if (parts.length <= 2) return d;
  const tld = parts[parts.length - 1];
  const sld = parts[parts.length - 2];
  const keep = tld.length === 2 && TWO_LEVEL.has(sld) ? 3 : 2;
  return parts.slice(-keep).join('.');
}

module.exports = { normalizeDomain, registrableDomain };
