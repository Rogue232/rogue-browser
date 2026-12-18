// Shared pieces for every public page: the head, header, footer, schema and image tags.
// Prices are read from netlify/lib/catalog.js (the same file the checkout and the webhook use), so a
// price printed on the site can never drift from the price the backend knows.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const catalog = require(path.join(ROOT, 'netlify/lib/catalog.js'));
export const siteConfig = require(path.join(ROOT, 'netlify/lib/site-config.js'));

export const ORIGIN = 'https://sunsteadstudio.com';
export const EMAIL = 'hello@sunsteadstudio.com';
export const INSTAGRAM = 'https://www.instagram.com/sunsteadstudio/';
export const GA_ID = 'G-FQL6ZLLMZ0';
export const YEAR = 2026;

// ---------------------------------------------------------------- prices
// Every name and number below is read from the catalog. Nothing here, and nothing in a page, types a price.
const { PLANS, BUILDS, EXTRAS, QUOTED_BUILDS, dollars } = catalog;
const LC = PLANS.core, FD = PLANS.front_desk, RR = PLANS.revenue_recovery;
export const P = {
  onePager: dollars(BUILDS.one_pager_launch.cents),
  website: dollars(BUILDS.website_launch.cents),
  extraPage: dollars(EXTRAS.extra_page.cents),
  phoneSetup: dollars(EXTRAS.phone_setup.cents),
  leadCatch: dollars(LC.cents),
  frontDesk: dollars(FD.cents),
  revenueRecovery: dollars(RR.cents),
  revenueSetup: dollars(catalog.setupCents('revenue_recovery')),
  // Annual billing: 10x the monthly rate, Lead Catch only.
  leadCatchYear: dollars(LC.cents * catalog.ANNUAL_MULTIPLE),
  // A build without a plan: design and files only (owner's prices, Dec 11, 2026).
  onePagerNoPlan: dollars(BUILDS.one_pager_launch.noPlanCents),
  websiteNoPlan: dollars(BUILDS.website_launch.noPlanCents),
};
// Plan names, as the catalog has them.
export const N = { leadCatch: LC.name, frontDesk: FD.name, revenueRecovery: RR.name };
export const TAG = { leadCatch: LC.tagline, frontDesk: FD.tagline, revenueRecovery: RR.tagline };
// The Ambitious Build: custom scope, no fixed price, quoted free from the quote form.
export const AMBITIOUS = QUOTED_BUILDS.ambitious;
// Pages in a website build (the one-pager plus five extra pages: $950 + 5 × $200 = $1,950).
export const WEBSITE_PAGES = BUILDS.website_launch.pages;
export const REVIEW_DAYS = { onePager: BUILDS.one_pager_launch.reviewDays, website: BUILDS.website_launch.reviewDays };
// The order of events and the money dates, in the owner's words (Dec 13, 2026). Every page that states
// one of these facts uses the same sentence, so the site, the FAQ and the emails can't disagree.
// Code reads both money dates from one timestamp (trial_ends_at, set at go-live); 'about day 31' is
// the plain-language version and is never computed.
export const FREE_PREVIEW = 'Your preview is free. We build it first — $0, no card required. Nothing is charged until you approve the preview. On approval, you pay the build fee and start your plan. Request changes or walk away before approval and you owe nothing.';
export const FIRST_CHARGE = 'Your first month is free. Your first monthly charge lands about day 31 after your site goes live — we’ll email you the exact date a few days before. Cancel before that date and the build fee is refunded.';
export const FIRST_CHARGE_PLANS = FIRST_CHARGE.replace('Your first month is free.', `On ${LC.name}, your first month is free.`);
export const FIRST_CHARGE_SHORT = 'First month free. Your first monthly charge lands about day 31 after your site goes live.';
// Site files (owner, Dec 16, 2026): they unlock when the build-only price has been paid in total. The
// numbers behind it are catalog.filesUnlockMonths / filesBalance; the table is catalog.filesTable().
export const FILES_RULE = `Your site files unlock once you’ve paid the build-only price in total. Your build fee and your paid plan months count toward it; free months and setup fees don’t. Leave sooner and you can pay the remaining balance and take your files, within ${catalog.FILES_WINDOW_DAYS} days of cancelling. After that we may delete them. Your domain is always yours and is never held.`;
export const FILES_RULE_SHORT = 'Your site files unlock once you’ve paid the build-only price in total, counting your build fee and your paid plan months.';
export const FILES_TABLE = catalog.filesTable();
// The files table, as it is printed on Plans and in the FAQ. An extra page adds its price to both sides.
export const filesTable = () => `<div class="files-wrap"><table class="files-table">
  <caption>Paid plan months until your site files unlock</caption>
  <thead><tr><th scope="col">Plan</th><th scope="col">One-pager</th><th scope="col">Website</th></tr></thead>
  <tbody>${FILES_TABLE.map((r) => `<tr><th scope="row">${r.name}</th><td>${r.onePager} paid ${r.onePager === 1 ? 'month' : 'months'}</td><td>${r.website} paid ${r.website === 1 ? 'month' : 'months'}</td></tr>`).join('')}</tbody>
</table></div>
<p class="small muted files-note">The build-only price is ${P.onePagerNoPlan} for a one-pager and ${P.websiteNoPlan} for a website. An extra page adds ${P.extraPage} to both sides, so the months stay the same. An annual ${LC.name} payment counts in full the day it’s paid.</p>`;
export const ANNUAL = `${LC.name} may be billed annually: ${P.leadCatchYear} a year, which is 10× the monthly rate, charged about day 31 after go-live for the first year, then yearly. Your rate is grandfathered at the rate you signed up under. Monthly plans are month-to-month; annual plans renew yearly and can be cancelled anytime before renewal. ${FD.name} and ${RR.name} are monthly only.`;
// Cancelling, in the words of the Terms (/terms/#cancelling): the FAQ, Plans and the trade pages say this and nothing else.
export const CANCEL_RULE = `Cancel anytime from your account or by email. Cancelling stops the next charge, and service runs to the end of the period you paid for, with no refunds for partial months. Cancel within 30 days of go-live and we refund your build fee. Yearly ${LC.name} runs to the end of the paid year, and unused months are not refunded. Your site stays up to the end of the period you paid for, then goes offline. Your domain stays yours.`;
export const LEADS_FORWARD = 'Quote requests from your site are emailed to you as they come in.';
export const BUILD_ONLY = 'Build-only: design and files only. Your preview is free, same as plan builds — nothing charged until you approve it. On approval you pay the build-only fee and we deliver the finished site and complete files. Hosting, updates, lead alerts, and phone answering are not included without a monthly plan.';
// What "Pilot" means, said once beside the label. No claim that a client line is running.
export const PILOT_NOTE = `Pilot means it’s new. Our own demo line runs on it, and the first client lines come next.`;
// The owner's wording (Dec 17, 2026): the price is stated flat, "while in pilot". Never "from".
export const RR_PRICE_LINE = `${P.revenueRecovery} a month ${RR.priceNote}, plus ${P.revenueSetup} setup. Ask us.`;
// The public mailing address. No personal name beside it.
export const ADDRESS = { name: 'Sunstead Studio', street: '26246 Wesley Chapel Blvd, Unit #270', city: 'Lutz', region: 'FL', zip: '33559' };
export const ADDRESS_LINE = `${ADDRESS.name}, ${ADDRESS.street}, ${ADDRESS.city}, ${ADDRESS.region} ${ADDRESS.zip}`;
// Ownership (FAQ, plans fine print, About, the five local pages).
export const OWN_WEBSITE = `Your domain is 100% yours, forever — we register the one you pick, in your name, and if you ever leave it transfers back to you free. On a plan, the website is built and run as part of it — that’s how the price works. ${FILES_RULE} Don’t want a plan at all? Buy the build design-and-files-only (${P.onePagerNoPlan} for a one-pager, ${P.websiteNoPlan} for a website) and the complete site files are delivered to you when the build is done.`;

// ---------------------------------------------------------------- html
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const html = (strings, ...vals) => strings.reduce((out, s, i) => out + s + (i < vals.length ? (Array.isArray(vals[i]) ? vals[i].join('') : (vals[i] ?? '')) : ''), '');

// ---------------------------------------------------------------- images
// Reads a WebP's pixel size so every <img> carries width and height (no layout shift).
function webpSize(file) {
  const b = readFileSync(file);
  const fmt = b.toString('ascii', 12, 16);
  if (fmt === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (fmt === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (fmt === 'VP8L') { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
  throw new Error('Not a WebP: ' + file);
}
// img('welder-sparks-fabrication-website', 'alt', { sizes, eager }) → a responsive <img> with both sizes.
// widths: the smaller copies beside the full file (img/<name>-<w>.webp); most photos have one, at 640.
export function img(name, alt, { sizes = '(min-width: 960px) 50vw, 100vw', eager = false, cls = '', widths = [640] } = {}) {
  const big = webpSize(path.join(ROOT, 'img', name + '.webp'));
  const set = widths.map((w) => `/img/${name}-${w}.webp ${webpSize(path.join(ROOT, 'img', `${name}-${w}.webp`)).w}w`);
  const load = eager ? 'fetchpriority="high"' : 'loading="lazy" decoding="async"';
  return `<img src="/img/${name}.webp" srcset="${[...set, `/img/${name}.webp ${big.w}w`].join(', ')}" sizes="${sizes}" width="${big.w}" height="${big.h}" alt="${esc(alt)}" ${load}${cls ? ` class="${cls}"` : ''}>`;
}

// ---------------------------------------------------------------- icons
// The half-sun mark from the Dec 14, 2026 logo kit (sunstead-mark-on-light.svg), paths unchanged. Its horizon
// line is the kit's ink on light grounds; on the dark footer it takes the kit's cream (.foot-brand .mark-line).
export const LOGO = '<svg class="mark" viewBox="0 0 586 247" aria-hidden="true" focusable="false"><path fill="#2CA6BE" d="M293 0H293A230 230 0 0 1 434.27 48.5H151.73A230 230 0 0 1 293 0Z"/><path fill="#2FB3A1" d="M137.53 60.5H448.47A230 230 0 0 1 488.6 109H97.4A230 230 0 0 1 137.53 60.5Z"/><path fill="#F2C230" d="M90.47 121H495.53A230 230 0 0 1 514.9 169.5H71.1A230 230 0 0 1 90.47 121Z"/><path fill="#E86A2C" d="M68.17 181.5H517.83A230 230 0 0 1 523 230H63A230 230 0 0 1 68.17 181.5Z"/><path class="mark-line" d="M3 244H583" stroke="#1a1714" stroke-width="6" stroke-linecap="round" fill="none"/></svg>';
export const CHEVRON = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M5 2.5 9.5 7 5 11.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_MENU = '<svg class="i-open" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3 6h14M3 14h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const ICON_PHONE = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M6.6 2.9 4.4 3.3c-.8.2-1.3.9-1.2 1.7.6 6 5.8 11.2 11.8 11.8.8.1 1.5-.4 1.7-1.2l.4-2.2c.1-.6-.2-1.2-.8-1.4l-2.4-1c-.5-.2-1.1-.1-1.5.3l-.8.9c-1.9-.9-3.4-2.4-4.3-4.3l.9-.8c.4-.4.5-1 .3-1.5l-1-2.4c-.2-.6-.8-.9-1.4-.8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
// The demo line's number: only when netlify/lib/site-config.js has one (set, and cleared to go public).
// Returns { href: 'tel:+1…', shown: '(xxx) xxx-xxxx' }, or null, and then no call button is printed
// anywhere: no icon, no placeholder. The header button and the home hero's button both use it.
export function demoLine() {
  const shown = String(siteConfig.SALES_PHONE || '').trim();
  const tel = shown.replace(/\D/g, '');
  return tel.length === 10 ? { href: `tel:+1${tel}`, shown } : null;
}
function callLink(cls, label) {
  const line = demoLine();
  if (!line) return '';
  return `<a class="${cls}" href="${line.href}" aria-label="Call the demo line, ${line.shown}">${ICON_PHONE}${label || 'Call the demo line'}</a>`;
}
// The demo line as a plain text link with the phone glyph (Home: the hero and the Front Desk price line).
// The visible words come first in the accessible name, and the name always says it is the Front Desk demo.
export function demoLink(label, cls = 'text-link demo-link') {
  const line = demoLine();
  if (!line) return '';
  return `<a class="${cls}" href="${line.href}" aria-label="${esc(label)}: call the Front Desk demo line, ${line.shown}">${ICON_PHONE}${esc(label)}</a>`;
}
// The same call as a secondary button (home hero). The label keeps the visible words first, so a voice
// command of "Call the demo line" still finds it.
export function callButton() {
  const line = demoLine();
  if (!line) return '';
  return `<a class="btn btn--secondary btn--call" href="${line.href}" aria-label="Call the demo line, ${line.shown}">${ICON_PHONE}Call the demo line</a>`;
}
const ICON_CLOSE = '<svg class="i-close" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
export const glyph = (n) => `<span class="glyph" data-n="${n}" aria-hidden="true"><i></i><i></i><i></i></span>`;

// Buttons say what they do: a verb and an object.
export const btn = (href, label, kind = 'primary', extra = '') =>
  `<a class="btn btn--${kind}${extra ? ' ' + extra : ''}" href="${href}">${esc(label)}${kind === 'primary' ? CHEVRON : ''}</a>`;
// The one call to action (owner, Dec 16, 2026): the same words everywhere, and each one says where on the
// page it sits (data-cta), so GA4's cta_click event can tell the hero's button from the sticky bar's.
export const PREVIEW_CTA = 'See your free preview';
export const previewCta = (location, extra = '') => `<a class="btn btn--primary${extra ? ' ' + extra : ''}" href="/contact/?need=preview" data-cta="${location}">${PREVIEW_CTA}${CHEVRON}</a>`;
// Phones only: a bar that follows the scroll once the page's first block has gone. assets/site.js shows
// and hides it (never over the first block, an inline preview button, a form or the footer). It starts
// hidden and stays hidden without JavaScript.
const stickyBar = () => `<div class="sticky-cta" data-sticky-cta hidden><div class="wrap">${previewCta('sticky', 'btn--full')}</div></div>`;
export const CTA_CHECK = () => btn('/contact/?need=check', 'Get your free site check');
export const CTA_BUILD = (need = 'build-website', label = 'Start your build') => btn(`/contact/?need=${need}`, label, 'secondary');

// ---------------------------------------------------------------- navigation
export const NAV = [
  { href: '/plans/', label: 'Plans' },
  { href: '/how-it-works/', label: 'How it works' },
  { href: '/faq/', label: 'FAQ' },
  { href: '/about/', label: 'About' },
];

export const SEO_PAGES = [
  { href: '/barbershop-websites-tampa/', label: 'Barbershop websites in Tampa' },
  { href: '/tattoo-shop-websites-tampa/', label: 'Tattoo shop websites in Tampa' },
  { href: '/pressure-washing-websites-tampa/', label: 'Pressure washing websites in Tampa Bay' },
  { href: '/small-business-websites-st-petersburg/', label: 'Small business websites in St. Petersburg' },
  { href: '/website-management-tampa/', label: 'Website management in Tampa' },
];

function header(current) {
  const links = NAV.map((n) => `<li><a href="${n.href}"${n.href === current ? ' aria-current="page"' : ''}>${n.label}</a></li>`).join('');
  // One row. Desktop: the logo and the links on the left; on the right exactly three things, the demo line
  // (a quiet pill, only while the line is live), Client sign-in (a text link) and the one teal button.
  // Narrower: the logo, the teal button and the menu button; everything else lives in the menu.
  // The phone button sits before the menu button in the source, so the tab order follows the row.
  return html`<a class="skip" href="#main">Skip to content</a>
<header class="site-head">
  <div class="wrap head-row">
    <a class="brand" href="/"${current === '/' ? ' aria-current="page"' : ''}>${LOGO}<span translate="no">Sunstead Studio</span></a>
    <a class="btn btn--primary btn--sm head-cta--m" href="/contact/?need=check"><span class="cta-long">Get your free site check</span><span class="cta-short">Free site check</span></a>
    <button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-menu">${ICON_MENU}${ICON_CLOSE}<span class="menu-btn__label">Menu</span></button>
    <nav class="site-nav" id="site-menu" aria-label="Main">
      <div class="wrap">
        <ul>${links}</ul>
        <div class="nav-extra">
          ${btn('/contact/?need=check', 'Get your free site check')}
          ${callLink('btn btn--secondary btn--call', 'Call the demo line')}
          <a class="btn btn--secondary" href="/portal/">Client sign-in</a>
        </div>
      </div>
    </nav>
    <div class="head-actions">
      ${callLink('head-call')}
      <a class="signin" href="/portal/">Client sign-in</a>
      <a class="btn btn--primary btn--sm head-cta" href="/contact/?need=check"><span class="cta-long">Get your free site check</span><span class="cta-short">Free site check</span></a>
    </div>
  </div>
</header>`;
}

function footer(local = false) {
  const pages = [{ href: '/', label: 'Home' }, ...NAV, { href: '/contact/', label: 'Contact' }];
  return html`<footer class="site-foot">
  <div class="wrap">
    <div class="foot-grid">
      <div class="foot-brand">
        <a class="brand" href="/">${LOGO}<span translate="no">Sunstead Studio</span></a>
        <p>${local ? 'Websites for Tampa Bay service businesses, built once and kept working.' : 'Websites for service businesses, built once and kept working. Based in Tampa Bay, building for businesses across the US.'}</p>
        <ul class="small" style="margin-top:1rem">
          <li><a href="mailto:${EMAIL}">${EMAIL}</a></li>
          <li><a href="${INSTAGRAM}" rel="noopener">Instagram: @sunsteadstudio</a></li>
          <li><address>${ADDRESS.name}<br>${ADDRESS.street}<br>${ADDRESS.city}, ${ADDRESS.region} ${ADDRESS.zip}</address></li>
          <li><span>Replies within one business day.</span></li>
        </ul>
      </div>
      <nav aria-label="Pages">
        <h2>Pages</h2>
        <ul>${pages.map((p) => `<li><a href="${p.href}">${p.label}</a></li>`)}<li><a href="/portal/">Client sign-in</a></li></ul>
      </nav>
      <div>
        <h2>Prices</h2>
        <ul class="foot-prices">
          <li><a href="/plans/#builds">One-pager</a><span>${P.onePager} one-time, with a plan</span></li>
          <li><a href="/plans/#builds">Website</a><span>${P.website} one-time, with a plan</span></li>
          <li><a href="/plans/#builds">${AMBITIOUS.name}</a><span>Free quote</span></li>
          ${SHOWN.map((p) => `<li><a href="/plans/#${p.id}">${p.name}</a><span>${p.price}/mo${p.note ? ` ${p.note}` : ''}</span></li>`)}
        </ul>
      </div>
      <nav aria-label="Websites by trade">
        <h2>Websites by trade</h2>
        <ul>${SEO_PAGES.filter((p) => !p.href.includes('st-petersburg')).map((p) => `<li><a href="${p.href}">${p.label}</a></li>`)}</ul>
      </nav>
    </div>
    <div class="foot-base">
      <p>© ${YEAR} Sunstead Studio</p>
      <ul>
        <li><a href="/privacy/">Privacy</a></li>
        <li><a href="/terms/">Terms</a></li>
        <li><a href="/cancel/">Cancelling</a></li>
      </ul>
    </div>
  </div>
</footer>`;
}

// The registry form: Netlify reads the fields of "sunstead-inquiry" from the HTML at deploy time. Every
// page carries the full field list once, hidden, so a field is never dropped whichever page Netlify
// reads first. Field names are the live ones plus the new quote-form fields; do not rename them.
export const FORM_FIELDS = ['need', 'business', 'name', 'email', 'phone', 'services', 'industry', 'towns', 'domain', 'link', 'gbp', 'details', 'source', 'city', 'contact', 'website', 'plan'];
const registryForm = () => `<form name="sunstead-inquiry" data-netlify="true" netlify-honeypot="bot-field" hidden aria-hidden="true">${FORM_FIELDS.map((f) => `<input type="hidden" name="${f}">`).join('')}<input type="hidden" name="bot-field"></form>`;

// ---------------------------------------------------------------- schema
// Sunstead is based in Tampa Bay and builds for service businesses anywhere in the US. The five local
// SEO pages (page({ local: true })) keep the Tampa Bay description and city list; every other page says US.
export const AREAS = ['Tampa', 'St. Petersburg', 'Clearwater', 'Brandon', 'Riverview', 'Largo', 'Wesley Chapel', 'Seminole', 'Pinellas Park', 'Gulfport'];
export const BUSINESS = {
  '@type': 'ProfessionalService',
  '@id': ORIGIN + '/#business',
  name: 'Sunstead Studio',
  url: ORIGIN + '/',
  email: EMAIL,
  logo: ORIGIN + '/favicon-192.png',
  image: ORIGIN + '/og-image.jpg',
  description: 'Websites for Tampa Bay service businesses: a one-pager or a website built once, then a monthly plan that keeps it working and emails quote requests to the owner.',
  address: { '@type': 'PostalAddress', streetAddress: ADDRESS.street, addressLocality: ADDRESS.city, addressRegion: ADDRESS.region, postalCode: ADDRESS.zip, addressCountry: 'US' },
  areaServed: AREAS.map((name) => ({ '@type': 'City', name })),
  priceRange: `${P.onePager}–${P.website} one-time (custom builds quoted); plans from ${P.leadCatch}/mo`,
  sameAs: [INSTAGRAM],
};
export const BUSINESS_US = {
  ...BUSINESS,
  description: 'Websites for service businesses anywhere in the United States, built in Tampa Bay: a one-pager or a website built once, then a monthly plan that keeps it working and emails quote requests to the owner.',
  areaServed: { '@type': 'Country', name: 'United States' },
};
const ldScript = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
export const breadcrumb = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: ORIGIN + it.path })),
});

// ---------------------------------------------------------------- page
const cssHash = () => crypto.createHash('sha1').update(readFileSync(path.join(ROOT, 'assets/site.css'))).digest('hex').slice(0, 8);
const jsHash = () => crypto.createHash('sha1').update(readFileSync(path.join(ROOT, 'assets/site.js'))).digest('hex').slice(0, 8);

// "one-time" never breaks at its hyphen at the end of a line ("$950 one-" / "time"): in visible text it is
// wrapped in a no-wrap span. Tags, attributes and the text of script, style, option and textarea are left alone.
function keepTogether(markup) {
  let skip = null;
  return markup.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      const m = part.match(/^<(\/?)(script|style|option|textarea|title)\b/i);
      if (m) skip = m[1] ? null : m[2].toLowerCase();
      return part;
    }
    return skip ? part : part.replace(/\bone-time\b/g, '<span class="nowrap">one-time</span>');
  }).join('');
}

// page({ path, title, description, body, current, schema: [], noindex, image, preload, local, ogTitle, ogDescription, sticky })
// sticky: the phone-only "See your free preview" bar (Home, Plans).
// ogTitle / ogDescription: share text when it differs from the page's title and meta description (Home only).
// tokenInUrl: the page's address carries a private link token (/preview/?p=...). It gets no Google tag
// at all (the tag reports the query string whatever page_location it is given), and a link clicked from
// the page passes on the site's origin only.
// The share card (og-image.jpg, owner-approved Dec 14, 2026): what it shows, for og:image:alt.
const OG_ALT = 'Sunstead Studio. Customers are searching right now. Can they find you? Websites for service businesses, free preview before you pay, from ${P.onePager} with a plan. Beside it, a phone showing a Sunstead concept site for a card shop.';
export function page({ path: p, title, description, body, current = p, schema = [], noindex = false, image = '/og-image.jpg', preload = '', local = false, tokenInUrl = false, ogTitle = title, ogDescription = description, mainClass = '', sticky = false }) {
  body = keepTogether(body);
  if (!title || title.length > 70) throw new Error(`Title missing or too long (${title?.length}) on ${p}: ${title}`);
  if (!description || description.length > 165) throw new Error(`Description missing or too long (${description?.length}) on ${p}`);
  const url = ORIGIN + p;
  const graph = { '@context': 'https://schema.org', '@graph': [local ? BUSINESS : BUSINESS_US, ...schema] };
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}${tokenInUrl ? '<meta name="referrer" content="origin">\n' : ''}<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Sunstead Studio">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(ogDescription)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${ORIGIN}${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(OG_ALT)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${ORIGIN}${image}">
<meta name="theme-color" content="#faf3e3">
<link rel="icon" href="/favicon.ico?v=2" sizes="any">
<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png?v=2">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
<link rel="preload" href="/assets/fonts/hanken-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin>
${preload}<link rel="stylesheet" href="/assets/site.css?v=${cssHash()}">
<script>document.documentElement.classList.add('js')</script>
${tokenInUrl ? '' : `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID}',/[?&]ga_debug=1/.test(location.search)?{debug_mode:true}:{});</script>
`}${ldScript(graph)}
</head>
<body>
${header(current)}
<main id="main" tabindex="-1"${mainClass ? ` class="${mainClass}"` : ''}>
${body}
</main>
${footer(local)}
${sticky ? stickyBar() + '\n' : ''}${registryForm()}
<script src="/assets/site.js?v=${jsHash()}" defer></script>
</body>
</html>
`;
}

// ---------------------------------------------------------------- shared blocks
export function closeBand({ title = 'Get your free site check', text = 'Send your website address and we’ll tell you what’s working and what needs fixing. No website yet? Ask for a free preview instead. Nick replies within one business day.', build = 'build-website', preview = false } = {}) {
  // preview: the page's one call to action is the free preview (Plans), with the site check beside it.
  return html`<section class="section section--ink close-band" aria-labelledby="close-h">
  <div class="wrap close-grid">
    <div class="stack-4">
      <h2 id="close-h">${title}</h2>
      <p>${text}</p>
    </div>
    <div class="btn-row">${preview ? previewCta('close') + btn('/contact/?need=check', 'Get your free site check', 'secondary') : CTA_CHECK() + CTA_BUILD(build)}</div>
  </div>
</section>`;
}

// The three plans the site shows, straight from the catalog: name, label, price words, bullets.
// Plan cards link to their section on /plans/, never to a checkout.
export const PLAN_CARDS = catalog.SHOWN_PLANS.map((k, i) => {
  const p = PLANS[k];
  return {
    key: p.key, id: p.id, n: i + 1, name: p.name, label: p.label || '', tag: p.tagline, pick: p.pick, scope: p.scope || '', carry: p.carry || '',
    price: dollars(p.cents), note: p.priceNote || '', askOnly: !!p.askOnly, ask: p.ask || '', setup: catalog.setupCents(k) ? dollars(catalog.setupCents(k)) : '',
    bullets: p.bullets, items: p.perks,
    terms: k === 'core' ? FIRST_CHARGE_SHORT
      : k === 'front_desk' ? `Plus ${P.phoneSetup} one-time phone setup. No free month: billing starts the day your phone line goes live.`
        : `Plus ${P.revenueSetup} one-time setup. ${p.label}: ask us, and Nick replies with what it would take.`,
  };
});
const SHOWN = PLAN_CARDS;
// A plan's label ("Pilot", "Limited pilot"): plain small words beside the name, never a badge that shouts.
export const planLabel = (p) => (p.label ? ` <span class="plan-label">${p.label}</span>` : '');
// Revenue Recovery is asked for, never bought: its only action opens the contact form.
export const askLink = (p, cls = 'text-link') => `<a class="${cls}" href="/contact/?need=${p.ask}"${/\bbtn\b/.test(cls) ? ` data-card-cta="${p.id}"` : ''}>Ask us<span class="visually-hidden"> about ${p.name}</span></a>`;
// A button under each price (owner, Dec 18, 2026: "like previous version"): it opens the quote form with that
// plan or build already picked. It is never a checkout link, and it is the quiet button: "See your free preview"
// stays the page's one filled button.
export const planCta = (p, cls = 'btn btn--secondary') => (p.askOnly ? askLink(p, cls)
  : `<a class="${cls}" href="/contact/?need=preview&amp;plan=${p.id}" data-card-cta="${p.id}">Start with ${p.name}</a>`);
export const buildCta = (b, cls = 'btn btn--secondary') => `<a class="${cls}" href="/contact/?need=${b.need}" data-card-cta="${b.need}">${b.cta}</a>`;

export function planCards({ link = true, headingLevel = 3 } = {}) {
  const h = `h${headingLevel}`;
  return `<div class="plans">${PLAN_CARDS.map((p) => html`
  <article class="plan" aria-labelledby="plan-${p.id}">
    <div class="plan__top"><${h} class="plan__name" id="plan-${p.id}">${p.name}${planLabel(p)}</${h}>${glyph(p.n)}</div>
    <p class="plan__tag">${p.tag}</p>
    <div>
      <p class="price"><span class="price__n">${p.price}</span><span class="price__unit">a month${p.note ? ` ${p.note}` : ''}</span></p>
    </div>
    <p class="plan__terms">${p.terms}</p>
    <ul class="checks">${p.carry ? `<li class="is-carry">${p.carry}</li>` : ''}${p.items.map((i) => `<li>${i}</li>`)}</ul>
    ${link ? `<p class="plan__foot"><a class="text-link" href="/plans/#${p.id}">See what’s in ${p.name}</a></p>` : ''}
  </article>`).join('')}
</div>`;
}

export const BUILD_CARDS = [
  {
    need: 'build-onepager', name: 'One-pager', price: P.onePager, noPlan: P.onePagerNoPlan, cta: 'Start your one-pager',
    what: 'One page that says what you do, where you work and how to reach you, with a quote form that emails requests to you as they come in.',
    items: ['Free preview first: nothing charged until you approve it', 'Your services and the towns you serve', 'A quote form and tap-to-call', `Finished site ready for your review within ${REVIEW_DAYS.onePager} business days of getting your details`, 'Two revision rounds'],
  },
  {
    need: 'build-website', name: 'Website', price: P.website, noPlan: P.websiteNoPlan, cta: 'Start your website',
    what: 'Up to 6 pages: Home, Services, Gallery, About, Contact, and one page for the area you serve.',
    items: ['Free preview first: nothing charged until you approve it', `Extra pages are ${P.extraPage} each`, 'A quote form and tap-to-call on every page', `Finished site ready for your review within ${REVIEW_DAYS.website} business days of getting your details`, 'Two revision rounds'],
  },
  {
    need: AMBITIOUS.need, name: AMBITIOUS.name, price: 'Free quote', unit: 'custom scope, then your plan', cta: 'Fill out the form for a free quote', quoted: true,
    what: 'For a bigger site, or one that has to do more. Tell us what it needs and Nick quotes it, free, before any work starts.',
    items: AMBITIOUS.scope,
  },
];

export function buildCards({ headingLevel = 3 } = {}) {
  const h = `h${headingLevel}`;
  return `<div class="grid builds">${BUILD_CARDS.map((b, i) => html`
  <article class="card${b.quoted ? ' card--quoted' : ''}" aria-labelledby="build-${b.need}">
    <${h} id="build-${b.need}">${b.name}</${h}>
    <p class="price"><span class="price__n">${b.price}</span><span class="price__unit">${b.unit || 'one-time, then your plan'}</span>${b.noPlan ? `<span class="price__unit price__alt">or ${b.noPlan} without a&nbsp;plan — <span class="nowrap">design and files only</span></span>` : ''}</p>
    <p>${b.what}</p>
    <ul class="checks">${b.items.map((x) => `<li>${x}</li>`)}</ul>
    <div class="card__foot">${buildCta(b)}</div>
  </article>`).join('')}
</div>
<p class="small muted" style="margin-top:1.5rem">Need a client portal? <a href="/contact/?need=portal">Ask us</a>.</p>`;
}

// Each question carries an id made from its words, so one answer can be linked to (site.js opens it).
const faqId = (q) => 'q-' + q.replace(/<[^>]+>|&[a-z#0-9]+;/gi, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
export function faqList(items) {
  return `<div class="faq">${items.map((q) => html`
  <details id="${faqId(q.q)}">
    <summary>${q.q}</summary>
    <div class="answer">${q.a.map((p) => `<p>${p}</p>`)}${q.extra || ''}</div>
  </details>`).join('')}
</div>`;
}
export const faqSchema = (items) => ({
  '@type': 'FAQPage',
  mainEntity: items.map((q) => ({ '@type': 'Question', name: q.q.replace(/<[^>]+>/g, ''), acceptedAnswer: { '@type': 'Answer', text: q.a.join(' ').replace(/<[^>]+>/g, '') } })),
});
