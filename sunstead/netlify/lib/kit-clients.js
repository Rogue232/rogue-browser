// Client-kit clients, as Sunstead's own functions see them.
//
// The facts come from ONE generated file, clients.generated.json, which the kit writes from every
// clients/<slug>/client.json (npm run client:build, and npm run build). A client's alert address and
// GA4 tag are typed once, in their own client.json, and read from here: form-owners.js gets the form
// rows, client-sites.js gets the site rows. Nothing in this file is typed per client.
//
//   live client     → form row with the owner's alert addresses and the domain; a site row with the tag.
//   preview, sample → form row with NO alert address: the studio inbox only, stored as a test, never
//                     counted. No site row (a preview carries no Google tag).
let data = { clients: [] };
try { data = require('./clients.generated.json'); } catch { /* no kit clients yet */ }
const clients = Array.isArray(data.clients) ? data.clients : [];
const isLive = (c) => c.stage === 'live' && !c.sample;

function formRows(list = clients) {
  const rows = {};
  for (const c of list) {
    const emails = isLive(c) ? (c.alert_emails || []).filter(Boolean) : [];
    rows[c.form] = isLive(c)
      ? { business: c.business, ownerEmail: emails.length > 1 ? emails : (emails[0] || null), domains: c.domain ? [c.domain, `www.${c.domain}`] : [], kit: true, slug: c.slug }
      : { business: c.business, ownerEmail: null, domains: [], kit: true, slug: c.slug, preview: true, test: true };
  }
  return rows;
}

function siteRows(list = clients) {
  const rows = {};
  for (const c of list) {
    if (!isLive(c) || !c.domain || !c.ga4) continue;
    rows[c.slug] = { business: c.business, kit: true, origin: `https://${c.domain}`, ga4: c.ga4, forms: [c.form], pages: c.pages || ['/'] };
  }
  return rows;
}

// One short line for a subject: no line breaks, no runs of spaces, capped.
const tidy = (s, max) => String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max);
// "New quote request: <service> - <name>". A part the customer left out is left out, never guessed.
function alertSubject({ service, name } = {}) {
  const parts = [tidy(service, 60), tidy(name, 60)].filter(Boolean);
  return parts.length ? `New quote request: ${parts.join(' - ')}` : 'New quote request';
}
const SERVICE_KEYS = ['service', 'need', 'service_needed', 'project_type', 'job_type'];
function serviceOf(fields) {
  for (const k of SERVICE_KEYS) if (fields && typeof fields[k] === 'string' && fields[k].trim()) return fields[k];
  return null;
}

module.exports = { clients, formRows, siteRows, alertSubject, serviceOf };
