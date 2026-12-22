// Shared page shell: <head>, header, footer and small HTML helpers.
import { brickPatch, squiggle, logoMark } from './art.mjs';

export const esc = (s = '') =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const isTodo = (v) => typeof v !== 'string' || v.trim() === '' || /^todo\b/i.test(v.trim());

// Real pixel sizes of the generated WebP files (see scripts/images.py). `w` is the
// widest file that exists, and it is never wider than the original photo: nothing is
// enlarged. Each photo's frame is capped at this width (see `cap`), so the page can
// never stretch a photo past its real size, however wide the screen is.
const PHOTOS = {
  'mural-wall': { w: 1024, h: 360, widths: [640, 1024] },
  'mural-phone': { w: 540, h: 360, widths: [390, 540] },
  'mural-street': { w: 1024, h: 512, widths: [640, 1024] },
  storefront: { w: 1200, h: 786, widths: [480, 800, 1200] },
  doors: { w: 1206, h: 1513, widths: [480, 800, 1206] },
  'mural-corner': { w: 961, h: 740, widths: [480, 961] },
  'display-table': { w: 1206, h: 1070, widths: [480, 800, 1206] },
  pastries: { w: 1090, h: 403, widths: [545, 1090] },
  'kids-shelves': { w: 540, h: 650, widths: [300, 540] },
  'latte-mural': { w: 335, h: 385, widths: [335] },
  'latte-shelves': { w: 335, h: 402, widths: [335] },
};

const srcset = (name) => PHOTOS[name].widths.map((w) => `/assets/img/${name}-${w}.webp ${w}w`).join(', ');

// Inline style for a photo's frame: the widest it may ever be shown, in CSS pixels.
// `scale` shrinks the cap for frames that crop the photo (object-fit: cover).
export function cap(name, scale = 1) {
  const p = PHOTOS[name];
  if (!p) throw new Error(`Unknown photo: ${name}`);
  return ` style="--native:${Math.floor(p.w * scale)}px"`;
}

export function img(name, alt, { sizes = '100vw', eager = false, cls = '' } = {}) {
  const p = PHOTOS[name];
  if (!p) throw new Error(`Unknown photo: ${name}`);
  const fallback = p.widths[Math.min(1, p.widths.length - 1)];
  return `<img src="/assets/img/${name}-${fallback}.webp" srcset="${srcset(name)}" sizes="${sizes}" width="${p.w}" height="${p.h}" alt="${esc(alt)}"${
    eager ? ' fetchpriority="high" decoding="sync"' : ' loading="lazy" decoding="async"'
  }${cls ? ` class="${cls}"` : ''}>`;
}

// The home hero swaps crops by screen width: on phones a closer crop of the doors,
// the arched window and the lamp; on anything wider, the whole painted wall.
export function heroPicture(alt) {
  const wide = PHOTOS['mural-wall'];
  const close = PHOTOS['mural-phone'];
  return `<picture>
      <source media="(max-width: 540px)" srcset="${srcset('mural-phone')}" sizes="100vw" width="${close.w}" height="${close.h}">
      <img src="/assets/img/mural-wall-1024.webp" srcset="${srcset('mural-wall')}" sizes="(min-width: 1100px) 1024px, 100vw" width="${wide.w}" height="${wide.h}" alt="${esc(alt)}" fetchpriority="high" decoding="sync">
    </picture>`;
}

// The logo lockup: the vector mark with the name set in the headline serif.
export function logoLockup({ cls = '' } = {}) {
  return `<span class="lockup ${cls}">${logoMark()}<span class="lockup__name" translate="no">sip and story</span></span>`;
}

// A visible "to come" note for gaps only the owner can fill. Hidden when
// preview.showOwnerNotes is false in content.json.
export function ownerNote(c, text) {
  if (!c.preview?.showOwnerNotes) return '';
  const clean = String(text).replace(/^todo[:\s]*/i, '');
  return `<p class="owner-note"><span class="owner-note__tag">${esc(c.labels.ownerNoteTag)}</span> ${esc(clean.charAt(0).toUpperCase() + clean.slice(1))}</p>`;
}

export const time12 = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 || 12;
  return m ? `${hour}:${String(m).padStart(2, '0')}${suffix}` : `${hour}${suffix}`;
};

export const longDate = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

export function addressLines(c) {
  const b = c.business;
  return `${esc(b.street)}, <span class="nw">${esc(b.suite)}</span><br>${esc(b.neighborhood)}, ${esc(b.city)}, ${esc(b.state)}${isTodo(b.postalCode) ? '' : ` ${esc(b.postalCode)}`}`;
}

function jsonLd(c) {
  const b = c.business;
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const data = {
    '@context': 'https://schema.org',
    '@type': ['BookStore', 'CafeOrCoffeeShop'],
    '@id': `${c.site.url}/#business`,
    name: c.site.name,
    description: c.site.description,
    url: `${c.site.url}/`,
    image: `${c.site.url}/assets/img/og-mural.jpg`,
    logo: `${c.site.url}/assets/img/logo-emblem.webp`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: `${b.street}, ${b.suite}`,
      addressLocality: b.city,
      addressRegion: b.state,
      ...(isTodo(b.postalCode) ? {} : { postalCode: b.postalCode }),
      addressCountry: 'US',
    },
    areaServed: `${b.neighborhood}, ${b.city}`,
    openingHoursSpecification: [
      { '@type': 'OpeningHoursSpecification', dayOfWeek: days, opens: b.hours.open, closes: b.hours.close },
    ],
    specialOpeningHoursSpecification: b.holidayHours.map((h) => ({
      '@type': 'OpeningHoursSpecification',
      validFrom: h.date,
      validThrough: h.date,
      ...(h.closed ? { opens: '00:00', closes: '00:00' } : { opens: h.open, closes: h.close }),
    })),
    foundingDate: b.opened,
    servesCuisine: 'Coffee',
    sameAs: [c.site.instagramUrl],
    ...(isTodo(b.phone) ? {} : { telephone: b.phone }),
    ...(isTodo(b.publicEmail) ? {} : { email: b.publicEmail }),
  };
  return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

function analytics(c) {
  const id = c.analytics?.ga4MeasurementId || '';
  if (!/^G-[A-Z0-9]{6,}$/.test(id) || /X{6,}/.test(id)) return '<!-- GA4: set analytics.ga4MeasurementId in content.json to switch tracking on -->';
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${id}');</script>`;
}

function header(c, current) {
  const links = c.nav
    .map((n) => {
      const here = n.href === current;
      return `<li><a href="${n.href}"${here ? ' aria-current="page"' : ''}>${esc(n.label)}${squiggle()}</a></li>`;
    })
    .join('');
  return `<a class="skip-link" href="#main">${esc(c.labels.skipLink)}</a>
<header class="site-header">
  <a class="brand" href="/"${current === '/' ? ' aria-current="page"' : ''} aria-label="${esc(c.site.name)}, home">
    ${logoMark()}
    <span translate="no">sip and story</span>
  </a>
  <button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-nav" data-open="${esc(c.labels.menuOpen)}" data-close="${esc(c.labels.menuClose)}">${esc(c.labels.menuOpen)}</button>
  <nav id="site-nav" class="site-nav" aria-label="${esc(c.labels.navMain)}">
    <ul>${links}</ul>
  </nav>
</header>`;
}

function footer(c) {
  const b = c.business;
  return `<footer class="site-footer">
  <div class="logo-band">
    ${logoLockup({ cls: 'logo-band__logo' })}
    <p class="logo-band__line">${esc(c.footer.line)}</p>
  </div>
  <div class="transom" aria-hidden="true"></div>
  <div class="site-footer__inner">
    <div>
      <h2 class="site-footer__h">${esc(c.labels.findUs)}</h2>
      <address>${addressLines(c)}</address>
      <p><a href="${esc(b.mapsUrl)}" rel="noopener">${esc(c.labels.directions)}</a></p>
    </div>
    <div>
      <h2 class="site-footer__h">${esc(c.labels.hours)}</h2>
      <p>${esc(b.hours.summary)}</p>
      <p><a href="/visit/#holiday-hours">${esc(c.labels.holidayHours)}</a></p>
    </div>
    <nav aria-label="${esc(c.labels.navFooter)}">
      <h2 class="site-footer__h">${esc(c.labels.theShop)}</h2>
      <ul>
        ${c.nav.map((n) => `<li><a href="${n.href}">${esc(n.label)}</a></li>`).join('')}
        <li><a href="${esc(c.site.instagramUrl)}" rel="noopener">instagram ${esc(c.site.instagramHandle)}</a></li>
      </ul>
    </nav>
  </div>
  <div class="site-footer__bricks" aria-hidden="true">${brickPatch({ w: 560, h: 132, shape: 'fromRight', seed: 88 })}</div>
  <p class="site-footer__credit"><a href="${esc(c.footer.credit.href)}" rel="noopener">${esc(c.footer.credit.label)}</a></p>
</footer>`;
}

export function page(c, { path, title, description, body, bodyClass = '', noindex = false, version = '' }) {
  const b = c.business;
  const url = `${c.site.url}${path}`;
  const shopData = {
    timeZone: b.timeZone,
    hours: b.hours,
    holidayHours: b.holidayHours,
    bannerThrough: c.banner.showThrough,
    status: c.status,
    forms: {
      sending: c.forms.sending,
      errorGeneric: c.forms.errorGeneric,
      errorEmail: c.forms.errorEmail,
      errorRequired: c.forms.errorRequired,
    },
  };
  return `<!doctype html>
<html lang="en" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(url)}">`}
<meta name="theme-color" content="#FAF3E7">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(c.site.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${c.site.url}/assets/img/og-mural.jpg">
<meta property="og:image:alt" content="${esc(c.photos.hero.alt)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/assets/fonts/fraunces-roman.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/source-sans-3.woff2" as="font" type="font/woff2" crossorigin>
<script>(function(d){var m=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;d.className='js'+(!m&&'IntersectionObserver'in window?' motion':'')})(document.documentElement)</script>
<link rel="stylesheet" href="/assets/styles.css?v=${version}">
${jsonLd(c)}
${analytics(c)}
</head>
<body class="${bodyClass}">
${header(c, path)}
<main id="main" tabindex="-1">
${body}
</main>
${footer(c)}
<script type="application/json" id="shop-data">${JSON.stringify(shopData).replace(/</g, '\\u003c')}</script>
<script src="/assets/main.js?v=${version}" defer></script>
</body>
</html>
`;
}
