// Lead Catch: everything a Lead Catch site has, whatever the trade. A template draws the page; these
// functions supply the working parts, each from the client's own file.
//
//   quote form + alert   formOpen / honeypot / consent  (Netlify Forms, form name "<slug>-quote";
//                        the alert email is sent by Sunstead's form-forward function)
//   tap-to-call          callHref (every phone link on the site is this one link)
//   GA4                  ga4Head (live only) + kit.js (phone_click, generate_lead)
//   Google markup        jsonLd (LocalBusiness, from the same fields the Google profile uses)
//   sitemap / robots     sitemap, robotsTxt, robotsMeta (preview: noindex and disallow)
//   privacy page         privacyBody
//   footer credit        credit
//   leads log            nothing to build on the site: form-forward stores every submission in the
//                        `leads` table (see README.md)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc, CC, CREDIT_URL, CREDIT_TEXT, hoursSpec } from '../../scripts/client-kit/lib/core.mjs';

export const name = 'lead_catch';
export const KIT_JS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'kit.js');
export const KIT_CSS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'kit.css');

// The fields a quote form may carry and the order they are stored in. A template decides how each looks.
export const DEFAULT_FIELDS = ['name', 'phone', 'email', 'service', 'message', 'preferred_time'];
// The date the privacy wording below last changed. Change it when the wording changes.
export const PRIVACY_UPDATED = 'December 18, 2026';
export const PREFERRED_TIMES = ['Any time', 'Morning', 'Afternoon', 'Evening'];

export const formName = (site) => `${site.slug}-quote`;
export const callHref = (site) => `tel:${site.b.phone.e164}`;

// <form …> with what Netlify Forms needs. A plain POST (no JavaScript) lands on /thanks/, with the
// browser's own checks on the required fields; the template's script takes those over when it runs.
export function formOpen(site, { id = 'quote-form', cls = '', attrs = '' } = {}) {
  return `<form${cls ? ` class="${cls}"` : ''} id="${id}" name="${formName(site)}" method="POST" action="/thanks/" data-netlify="true" netlify-honeypot="company_website"${attrs ? ` ${attrs}` : ''}>
<input type="hidden" name="form-name" value="${formName(site)}">
${honeypot()}`;
}
// Hidden from people and from screen readers: no visible label, out of the tab order, not announced.
export const honeypot = () => '<div hidden aria-hidden="true"><input type="text" name="company_website" tabindex="-1" autocomplete="off"></div>';

// The consent line sits with the send button (above it or beside it, where each template had its privacy hint). The same sentence, without the link, is what
// the owner saves as "Consent line on the form" in Owner view → client → Lead form routes.
export const consentText = (site) => `By submitting, you agree ${site.name} may contact you about your request.`;
export const consent = (site, cls = 'form-consent') => `<p class="${cls}">${esc(consentText(site))} <a href="/privacy/">Privacy policy</a></p>`;

export const credit = (attrs = '') => `<a href="${CREDIT_URL}" rel="noopener"${attrs ? ` ${attrs}` : ''}>${CREDIT_TEXT}</a>`;

// ---- Head ----
export const robotsMeta = (site) => (site.isLive ? '' : '<meta name="robots" content="noindex, nofollow">');

// One GA4 property per client, on the live site only. A preview carries no tag at all.
export function ga4Head(site) {
  const id = site.isLive && site.client.google && site.client.google.ga4_measurement_id;
  if (!id) return '';
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${id}');</script>`;
}

// LocalBusiness markup from the fields the Google profile is filled from. No rating, no review count:
// a business marking up its own reviews is against Google's rules, and the numbers go stale.
export function jsonLdData(site, schemaType) {
  const b = site.b;
  const g = site.client.google || {};
  const address = { '@type': 'PostalAddress', addressLocality: b.city, addressRegion: b.state, addressCountry: 'US' };
  if (b.zip) address.postalCode = b.zip;
  // A service-area business never shows a street address.
  if (!b.service_area_business && b.address && b.address.street) address.streetAddress = b.address.street;
  const data = { '@context': 'https://schema.org', '@type': schemaType || 'LocalBusiness', name: b.display_name };
  if (b.legal_name && b.legal_name !== b.display_name) data.legalName = b.legal_name;
  data.telephone = b.phone.e164;
  if (b.email_public) data.email = b.email_public;
  if (site.origin) data.url = `${site.origin}/`;
  data.address = address;
  if (b.service_area_line) data.areaServed = b.service_area_line;
  const spec = hoursSpec(b.hours);
  if (spec.length) data.openingHoursSpecification = spec;
  if (b.year_founded) data.foundingDate = String(b.year_founded);
  if (g.gbp_url) data.sameAs = [g.gbp_url];
  if (site.heroImage && site.origin) data.image = `${site.origin}${site.heroImage}`;
  return data;
}
export const jsonLd = (site, schemaType) => `<script type="application/ld+json">${JSON.stringify(jsonLdData(site, schemaType), null, 2).replace(/</g, '\\u003c')}</script>`;

// ---- Preview ----
// A small tag so nobody mistakes a preview for the finished site. With an Approve bar on the page
// (preview.bar_token) the bar says it instead.
export function previewBanner(site) {
  if (site.isLive) return '';
  const token = site.client.preview && site.client.preview.bar_token;
  if (token) return '';
  return `<aside class="kit-preview" aria-label="Preview notice">Preview for ${esc(site.name)}${site.sample ? ' <span class="kit-long">(SAMPLE, made-up business)</span><span class="kit-short">(SAMPLE)</span>' : ''}</aside>`;
}
export function previewBar(site) {
  const token = !site.isLive && site.client.preview && site.client.preview.bar_token;
  return token ? `<script src="https://sunsteadstudio.com/preview-bar.js" data-preview="${esc(token)}" defer></script>` : '';
}

export const scripts = (site) => `<script src="/assets/kit.js" defer></script>${previewBar(site)}`;

// ---- Files at the site root ----
export function sitemap(site, pages) {
  if (!site.isLive) return null; // a preview has no sitemap
  const urls = pages.filter((p) => p.index !== false).map((p) => `  <url><loc>${site.origin}${p.path}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
export const robotsTxt = (site) => (site.isLive
  ? `User-agent: *\nAllow: /\n\nSitemap: ${site.origin}/sitemap.xml\n`
  : 'User-agent: *\nDisallow: /\n');
export function headers(site) {
  const lines = ['/*', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: strict-origin-when-cross-origin', '  X-Frame-Options: SAMEORIGIN'];
  if (!site.isLive) lines.push('  X-Robots-Tag: noindex, nofollow');
  lines.push('', '/assets/*', '  Cache-Control: public, max-age=604800', '', '/img/*', '  Cache-Control: public, max-age=604800', '');
  return lines.join('\n');
}

// ---- Privacy page ----
// The same data rules as Sunstead's own policy, in the client's name (client-site-kit/privacy-page-template.html
// is where the wording comes from). Lead Catch has no phone assistant, so there is no "Phone calls" part.
// A starting point for a small service business, not legal advice.
export function privacyBody(site) {
  const b = site.b;
  const mail = b.email_public ? `email <a href="mailto:${esc(b.email_public)}">${esc(b.email_public)}</a>` : null;
  const call = `call <a href="${callHref(site)}">${esc(b.phone.display)}</a>`;
  const reach = mail ? `${mail} or ${call}` : call;
  const Reach = reach.charAt(0).toUpperCase() + reach.slice(1);
  const ga = site.isLive && site.client.google && site.client.google.ga4_measurement_id;
  return `<p>This page explains what ${esc(b.display_name)} does with the details you send us through this website. Questions: ${reach}.</p>

<h2>What you send us</h2>
<p>When you fill out the request form, we get what you type: your name, phone number, email address, and the details of the job. We use them to answer your request: to call or email you back, give you a quote, and schedule the work.</p>

<h2>Who else handles it</h2>
<p>Our website is built and run by Sunstead Studio. Sunstead stores the requests sent through this site and passes them to us, using these services to do it:</p>
<ul>
  <li>Netlify, which hosts the website and receives the form</li>
  <li>Supabase, which stores requests</li>
  <li>Resend, which sends us the email about each request</li>${ga ? '\n  <li>Google Analytics, which counts visits to the site</li>' : ''}
</ul>
<p>They handle your details only to provide those services to us. We don’t sell your details, and we don’t share them with anyone for their own marketing.</p>
${ga ? `
<h2>Website visits</h2>
<p>This site uses Google Analytics to count visits and see which pages people use. It sets cookies and records things like the pages you view, roughly where you are (city level) and the kind of device you use. It doesn’t tell us who you are. Google keeps this data for 14 months. You can turn it off with your browser’s privacy settings or <a href="https://tools.google.com/dlpage/gaoptout" rel="noopener">Google’s opt-out add-on</a>.</p>
` : ''}
<h2>How long we keep it</h2>
<p>We keep your request for as long as we need it to do the job and keep our business records. Ask us and we’ll delete it, unless we have to keep it by law (for example, an invoice).</p>

<h2>Your choices</h2>
<p>You can ask to see the details we have about you, correct them, or have them deleted. ${Reach}, and we’ll answer within 30 days.</p>

<h2>Changes</h2>
<p>If we change this page, the date at the top changes too.</p>

<p>${esc(b.display_name)}, ${esc(b.city)}, ${esc(b.state)}</p>`;
}

// What the build report says about alerts. The copy to the studio is fixed, never read from the file.
export const alertPlan = (site) => ({
  form: formName(site),
  to: site.isLive ? ((site.client.lead_alerts && site.client.lead_alerts.alert_emails) || []) : [CC],
  cc: site.isLive ? CC : null,
  note: site.isLive ? 'Each real request goes to the owner at once, with a copy to the studio.' : 'Preview: every request goes to the studio inbox only.',
});
