// Lincoln Welding & Fabrication — static site build.
// node build.mjs  →  dist/  (deploy dist/ to Netlify project "lincolnfabfl")
import fs from 'node:fs';
import path from 'node:path';

// GA4 slot: Lincoln's GA4 measurement ID goes here ("G-…"). Left empty on purpose:
// no ID is on file, so no tag is emitted on any page.
const GA4_ID = '';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist');
const SITE = 'https://lincolnfabfl.com';
const YEAR = 2026;
const NAME = 'Lincoln Welding & Fabrication';
const TEL = 'tel:+18139271210';
const PHONE = '(813) 927-1210';
const imgMeta = JSON.parse(fs.readFileSync(path.join(SRC, 'img-meta.json'), 'utf8'));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const telLink = (cls = 'tlink tel', text = PHONE) => `<a class="${cls}" href="${TEL}">${esc(text)}</a>`;

/* ---------------- photos ---------------- */
const PHOTOS = {
  'job-midbuild-sheeting': { alt: 'Large metal building under construction, grey wall panels going onto the red-iron frame with a boom lift parked in front', pos: '40% 55%' },
  'job-shop-green': { alt: 'Dark green metal shop building with two open bays, equipment parked inside and a boom lift beside it', pos: '55% 60%' },
  'job-roof-white': { alt: 'Finished white metal panel roof on a long commercial building, seen from up on the roof', pos: '50% 62%' },
  'job-warehouse-charcoal': { alt: 'Finished charcoal-grey metal warehouse with a gravel yard in front, under a blue sky', pos: '50% 45%' },
  'steel-frame': { alt: 'Red-iron frame and roof purlins going up beside an existing tan building, with a telehandler in the yard', pos: '30% 50%' },
  'job-interior-insulated': { alt: 'Inside a large, nearly finished metal building: steel frames and insulated roof panels over an open concrete floor', pos: '50% 30%' },
};
function img(name, { sizes = '100vw', eager = false, cls = '', pos = true } = {}) {
  const m = imgMeta[name]; const p = PHOTOS[name];
  if (!m || !p) throw new Error('unknown photo ' + name);
  const largest = m.sizes[m.sizes.length - 1];
  const srcset = m.sizes.map((w) => `/img/${name}-${w}.webp ${w}w`).join(', ');
  const h = Math.round((m.h * largest) / m.w);
  return `<img src="/img/${name}-${largest}.webp" srcset="${srcset}" sizes="${sizes}" width="${largest}" height="${h}" alt="${esc(p.alt)}"${cls ? ` class="${cls}"` : ''}${pos ? ` style="object-position:${p.pos}"` : ''} ${eager ? 'fetchpriority="high" decoding="async"' : 'loading="lazy" decoding="async"'} data-photo="${name}">`;
}

/* ---------------- shared chrome ---------------- */
const NAV = [['/services/', 'Services'], ['/work/', 'Work'], ['/about/', 'About'], ['/contact/', 'Contact']];
function header(current) {
  const links = NAV.map(([href, label]) => `<a href="${href}"${current === href ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const sheetLinks = NAV.map(([href, label]) => `<a href="${href}"${current === href ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return `<a class="skip" href="#main">Skip to content</a>
<header class="site-header on-photo">
  <div class="wrap bar">
    <a class="brand" href="/" aria-label="${esc(NAME)}, home"><span class="brand-name" translate="no"><b>Lincoln</b><span>Welding &amp; Fabrication</span></span></a>
    <nav class="nav" aria-label="Main">${links}</nav>
    <a class="bar-phone" href="${TEL}">${PHONE}</a>
    <button class="menu-btn" type="button" aria-expanded="false" aria-controls="menu"><span class="menu-label">Menu</span><span class="bars" aria-hidden="true"></span></button>
  </div>
</header>
<div class="sheet" id="menu">
  <nav aria-label="Main, mobile">${sheetLinks}<a class="minor" href="/contact/crew/">Join the Crew</a><a class="minor" href="/contact/subcontractors/">Subcontractor Network</a></nav>
  <a class="call tel" href="${TEL}">${PHONE}</a>
</div>`;
}
const footer = () => `<footer class="site-footer ink">
  <div class="wrap">
    <div class="foot">
      <div>
        <p class="foot-mark d2" translate="no">Lincoln<span>Welding &amp; Fabrication</span></p>
        <a class="call tel" href="${TEL}">${PHONE}</a>
      </div>
      <nav aria-label="Footer">
        <h2>Pages</h2>
        <ul><li><a href="/">Home</a></li><li><a href="/services/">Services</a></li><li><a href="/work/">Work</a></li><li><a href="/about/">About</a></li><li><a href="/contact/">Request a quote</a></li><li><a href="/contact/crew/">Join the Crew</a></li><li><a href="/contact/subcontractors/">Subcontractor Network</a></li></ul>
      </nav>
      <div>
        <h2>Service area</h2>
        <ul><li>Hillsborough County</li><li>Pasco County</li><li>Pinellas County</li><li>Hernando County</li><li>Manatee County</li></ul>
      </div>
    </div>
    <div class="foot-base">
      <p>© ${YEAR} ${esc(NAME)}. Family-owned since 1994.</p>
      <a href="https://sunsteadstudio.com" rel="noopener">Site by Sunstead Studio</a>
    </div>
  </div>
</footer>`;

function ga4() {
  const slot = `<!-- GA4 slot: set GA4_ID in build.mjs to Lincoln's measurement ID. No ID on file, so no tag loads. -->`;
  if (!GA4_ID) return slot;
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_ID}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${GA4_ID}');</script>`;
}

function page({ route, title, description, body, current, schema = '', noindex = false, preload = '' }) {
  const url = SITE + route;
  return `<!DOCTYPE html>
<html lang="en-US">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex, follow">\n' : ''}<link rel="canonical" href="${url}">
<meta name="theme-color" content="#111214">
<meta name="format-detection" content="telephone=no">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-48.png" sizes="48x48" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/archivo-var-latin.woff2" as="font" type="font/woff2" crossorigin>
${preload}<link rel="stylesheet" href="/styles.css?v=${BUILD_ID}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(NAME)}">
<meta property="og:locale" content="en_US">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/img/lincoln-share.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(PHOTOS['job-midbuild-sheeting'].alt)}">
<meta name="twitter:card" content="summary_large_image">
${schema}${ga4()}
</head>
<body>
${header(current)}
<main id="main" tabindex="-1">
${body}
</main>
${footer()}
<script src="/site.js?v=${BUILD_ID}" defer></script>
</body>
</html>
`;
}
const heroPreload = (name) => {
  const m = imgMeta[name];
  return `<link rel="preload" as="image" type="image/webp" imagesrcset="${m.sizes.map((w) => `/img/${name}-${w}.webp ${w}w`).join(', ')}" imagesizes="100vw" fetchpriority="high">\n`;
};

/* ---------------- sections ---------------- */
// Longest word sets a ceiling so huge condensed type never runs off a phone screen.
const fit = (text) => { const L = Math.max(...text.split(/\s+/).map((w) => w.length)); return L >= 9 ? ` style="--fit:${L}"` : ''; };
function hero({ photo, h1, line, button, short = false }) {
  return `<section class="hero shot${short ? ' short' : ''} on-photo" aria-labelledby="h1">
  <div class="photo">${img(photo, { eager: true })}</div>
  <div class="wrap hero-copy">
    <h1 id="h1" class="d1"${fit(h1)}>${esc(h1)}</h1>
    <p class="hero-line">${esc(line)}</p>${button ? `\n    <a class="btn" href="${button[1]}">${esc(button[0])}</a>` : ''}
  </div>
</section>`;
}
function band({ photo, h2, line }) {
  if (!h2) return `<div class="band shot bare"><div class="photo">${img(photo)}</div></div>`;
  return `<section class="band shot on-photo">
  <div class="photo">${img(photo)}</div>
  <div class="wrap">
    <h2 class="d2">${esc(h2)}</h2>${line ? `\n    <p>${esc(line)}</p>` : ''}
  </div>
</section>`;
}
function cta({ heading, tone = 'paper' }) {
  return `<section class="${tone} sec cta">
  <div class="wrap">
    <h2 class="d2">${esc(heading)}</h2>
    <div class="cta-actions"><a class="btn" href="/contact/">Request a quote</a><a class="cta-call tlink" href="${TEL}">Call <span class="tel">${PHONE}</span></a></div>
  </div>
</section>`;
}

const SERVICES = [
  ['01', 'Metal roofs & reroofs', 'The main job. Tear-offs, new metal roofs, and leak repair, built for Florida sun, rain, and storms.', 'Full reroofs & tear-offs · New metal roof installation · Standing seam & panel systems · Leak & storm-damage repair'],
  ['02', 'New metal buildings', 'What we do most: warehouse-type commercial buildings and shops, all sizes.', 'Frame, eave struts & purlins · Warehouses & commercial buildings · Shops, barns & work buildings · Small to large structures'],
  ['03', 'Re-skins & wall panels', 'New panels on an existing building, or wall panels hung to close in a new one.', 'Re-skins of existing buildings · Wall panel installation · Building close-in · Panel replacement'],
  ['04', 'Insulation', 'Installed with the building or roof job, by the same crew.', null],
  ['05', 'Gutters & trim', 'Gutters, trim, and flashing that keep water out and make the building look done.', 'Gutter installation · Trim & flashing work · Clean, tight finish details'],
  ['06', 'Welding, when a job needs it', 'On-site welding for connections and repairs. Part of the work, not the whole job.', 'On-site welding as needed · Connections & repairs · Support for building & install work'],
];
function serviceIndex({ linked, details }) {
  const rows = SERVICES.map(([n, name, line, detail]) => {
    const title = `<h2 class="row-title d3"><span class="num" aria-hidden="true">${n}</span><span class="name">${esc(name)}</span></h2>`;
    const text = `<div class="text"><p class="desc">${esc(line)}</p>${details && detail ? `<p class="detail">${esc(detail)}</p>` : ''}</div>`;
    return linked
      ? `<li><a class="row" href="/services/">${title}${text}</a></li>`
      : `<li><div class="row" id="service-${n}">${title}${text}</div></li>`;
  }).join('\n      ');
  return `<section class="ink sec" aria-label="Services">
  <div class="wrap">
    <ol class="index index-first">
      ${rows}
    </ol>
  </div>
</section>`;
}

/* ---------------- forms ---------------- */
const opt = (list) => `<option value="" selected disabled>Choose one</option>` + list.map((o) => `<option>${esc(o)}</option>`).join('');
function field({ name, label, type = 'text', required = false, options, full = false, auto }) {
  const id = name;
  const req = required ? ' required' : '';
  const mark = required ? '<span class="req" aria-hidden="true">*</span>' : '';
  let control;
  if (type === 'select') control = `<select id="${id}" name="${name}"${req}>${opt(options)}</select>`;
  else if (type === 'textarea') control = `<textarea id="${id}" name="${name}" rows="6" autocomplete="off"${req}></textarea>`;
  else {
    const extra = { tel: ' autocomplete="tel" inputmode="tel"', email: ' autocomplete="email" spellcheck="false" autocapitalize="off"' }[type] || ` autocomplete="${auto || 'off'}"`;
    control = `<input id="${id}" name="${name}" type="${type}"${extra}${req}>`;
  }
  return `<div class="field${full || type === 'textarea' ? ' full' : ''}"><label for="${id}">${esc(label)}${mark}</label>${control}</div>`;
}
function form({ name, submit, fields, heading, note }) {
  return `${note ? `<p class="form-note">${esc(note)}</p>\n` : ''}${heading ? `<h2 class="form-title d3" id="${name}-title">${esc(heading)}</h2>\n` : ''}<form name="${name}" method="POST" action="/contact/thanks/" data-netlify="true" netlify-honeypot="bot-field" aria-labelledby="${heading ? `${name}-title` : 'h1'}">
  <input type="hidden" name="form-name" value="${name}">
  <div class="hp" aria-hidden="true"><label>Leave this field empty <input name="bot-field" tabindex="-1" autocomplete="off"></label></div>
  <div class="fields">
    ${fields.map(field).join('\n    ')}
  </div>
  <div class="form-actions"><button class="btn" type="submit">${esc(submit)}</button></div>
</form>`;
}
const QUOTE_FIELDS = [
  { name: 'name', label: 'Full name', required: true, auto: 'name' },
  { name: 'company', label: 'Company', auto: 'organization' },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'project', label: 'What are we building?', type: 'select', required: true, options: ['New metal building — installation', 'Reroof', 'Metal roof — new installation', 'Metal roof — repair', 'Gutters & trim', 'Wall panels & trim', 'Welding — as part of a job', 'Other'] },
  { name: 'county', label: 'County', type: 'select', required: true, options: ['Hillsborough', 'Pasco', 'Pinellas', 'Hernando', 'Manatee', 'Other', 'Not sure'] },
  { name: 'details', label: 'Tell us about the project', type: 'textarea', required: true },
];
const CREW_FIELDS = [
  { name: 'name', label: 'Full name', required: true, auto: 'name', full: true },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'position', label: 'Position', type: 'select', required: true, options: ['Metal Building Erector', 'Metal Building Installer', 'Metal Roofer', 'Gutter & Trim Installer', 'Wall Panel Installer', 'Welder', 'Foreman', 'Lead', 'General Laborer', 'Other', 'Not sure yet'] },
  { name: 'experience', label: 'Years of experience', type: 'select', required: true, options: ['Less than 1 year', '1–2 years', '3–5 years', '6–10 years', '10+ years'] },
  { name: 'availability', label: 'Availability', type: 'select', required: true, options: ['Immediately', 'Within 2 weeks', 'Currently employed — need to give notice', 'Weekends / part-time only'] },
  { name: 'county', label: 'County you live in', type: 'select', options: ['Hillsborough', 'Pasco', 'Pinellas', 'Hernando', 'Manatee', 'Other'] },
  { name: 'certifications', label: 'Certifications', full: true },
  { name: 'details', label: 'Your experience', type: 'textarea' },
];
const SUB_FIELDS = [
  { name: 'company', label: 'Company', required: true, auto: 'organization' },
  { name: 'name', label: 'Contact person', required: true, auto: 'name' },
  { name: 'phone', label: 'Phone', type: 'tel', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'county', label: 'County', type: 'select', required: true, options: ['Hillsborough County', 'Pasco County', 'Pinellas County', 'Hernando County', 'Manatee County', 'Multiple', 'All of the above'] },
  { name: 'crew', label: 'Crew size', type: 'select', required: true, options: ['Just me', '2–5', '6–10', '11–20', '20+'] },
  { name: 'specialty', label: 'Specialty', type: 'select', required: true, full: true, options: ['Metal building installation', 'Commercial metal roofing / reroofs', 'Wall panels', 'Gutter & trim installation', 'Roof repair', 'Welding (on-site)', 'Full-service metal crew', 'Other (describe below)'] },
  { name: 'insurance', label: 'Insurance', full: true },
  { name: 'details', label: 'Anything else', type: 'textarea' },
];
function formPage({ formHtml, aside }) {
  return `<section class="paper form-sec">
  <div class="wrap form-layout">
    <div class="form-col">
${formHtml}
    </div>
    <aside class="aside" aria-label="Contact">
${aside}
    </aside>
  </div>
</section>`;
}
const callBlock = `      <a class="call tel" href="${TEL}">${PHONE}</a>`;
const xlinks = (links) => `      <ul>${links.map(([t, h]) => `<li><a class="xlink tlink" href="${h}">${esc(t)}</a></li>`).join('')}</ul>`;

/* ---------------- pages ---------------- */
const pages = [];

pages.push({
  route: '/', file: 'index.html', current: '/',
  title: 'Commercial Metal Roofing Contractor, Tampa Bay FL | Lincoln Welding',
  description: 'Commercial metal roofing and fabrication across five Gulf Coast counties.',
  preload: heroPreload('job-midbuild-sheeting'),
  schema: `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'LocalBusiness', '@id': SITE + '/#business',
    name: NAME, url: SITE + '/', telephone: '+1-813-927-1210', image: SITE + '/img/lincoln-share.jpg',
    areaServed: ['Hillsborough', 'Pasco', 'Pinellas', 'Hernando', 'Manatee'].map((c) => ({ '@type': 'AdministrativeArea', name: `${c} County, Florida` })),
  })}</script>\n`,
  body: [
    hero({ photo: 'job-midbuild-sheeting', h1: 'We build it, roof it, and trim it out.', line: 'Commercial metal roofing and fabrication across five Gulf Coast counties.', button: ['Request a quote', '/contact/'] }),
    serviceIndex({ linked: true, details: false }),
    `<section class="ink sec sec-tight" aria-labelledby="process-h">
  <div class="wrap">
    <h2 class="d2 sec-head" id="process-h">From drawings to done</h2>
    <ol class="steps">
      ${[
        ['1', 'Talk & Measure', 'We review your plans or walk the site, talk through scope, and give you a straight, honest quote.'],
        ['2', 'Order the Metal', 'The building package and metal come from our supplier company, ordered to your plans.'],
        ['3', 'Build & Install', 'When the metal lands on site, our crew puts it up — frame, roof, panels, insulation, gutters, and trim.'],
        ['4', 'Finish & Stand Behind It', 'We finish it out and stand behind the work — our name is on every building.'],
      ].map(([n, t, l]) => `<li class="step"><span class="num d2" aria-hidden="true">${n}</span><h3 class="d4">${esc(t)}</h3><p>${esc(l)}</p></li>`).join('\n      ')}
    </ol>
  </div>
</section>`,
    band({ photo: 'job-shop-green', h2: 'Five counties, one crew', line: 'Hillsborough · Pasco · Pinellas · Hernando · Manatee.' }),
    `<section class="paper sec" aria-labelledby="paths-h">
  <div class="wrap">
    <h2 class="d2 sec-head" id="paths-h">Two ways in — pick your path</h2>
    <ul class="index">
      <li><div class="row"><h3 class="d3"><a class="name row-link" href="/contact/subcontractors/">Subcontractor Network</a></h3><div class="text"><p class="desc">Companies &amp; independent crews — partner with us on projects in your county.</p></div></div></li>
      <li><div class="row"><h3 class="d3"><a class="name row-link" href="/contact/crew/">Join the Crew</a></h3><div class="text"><p class="desc">Employment (W-2) — payroll positions on the main crew in Hillsborough County.</p></div></div></li>
    </ul>
  </div>
</section>`,
    cta({ heading: "Tell us what you're building", tone: 'ink' }),
  ].join('\n'),
});

pages.push({
  route: '/services/', file: 'services/index.html', current: '/services/',
  title: 'Metal Roofing, Metal Buildings & Trim Services | Tampa Bay, FL',
  description: 'New metal buildings, re-skins, reroofs and metal roofs, insulation, gutters and trim.',
  preload: heroPreload('job-roof-white'),
  body: [
    hero({ photo: 'job-roof-white', h1: 'Metal roofing, buildings & trim', line: 'New metal buildings, re-skins, reroofs and metal roofs, insulation, gutters and trim.' }),
    serviceIndex({ linked: false, details: true }),
    band({ photo: 'job-warehouse-charcoal', h2: 'The metal comes from our supplier. The install is ours.' }),
    cta({ heading: "Tell us what you're building" }),
  ].join('\n'),
});

const WORK = [
  ['job-warehouse-charcoal', 'Finished Warehouse', 'A charcoal metal warehouse, sheeted, trimmed out, and ready for work.'],
  ['job-midbuild-sheeting', 'Metal Building Under Construction', 'Wall sheets going on over the red-iron frame of a large building.'],
  ['job-interior-insulated', 'Interior Framing & Insulation', 'Inside a nearly finished building — framing and insulated roof panels overhead.'],
  ['steel-frame', 'Steel Frame Going Up', 'Red-iron frame and purlins going up beside an existing building.'],
  ['job-roof-white', 'Metal Roof Work', 'A finished white metal roof, seen from up top.'],
  ['job-shop-green', 'Finished Shop Building', 'A dark green metal building with two open bays, done and in use.'],
];
pages.push({
  route: '/work/', file: 'work/index.html', current: '/work/',
  title: 'Commercial Metal Building & Roofing Projects | Lincoln Welding',
  description: 'Every photo here is a Lincoln job: our buildings, our roofs, our crew.',
  body: `<section class="ink" aria-labelledby="h1">
  <div class="wrap">
    <div class="work-head">
      <h1 id="h1" class="d1">Our jobs, shot on site</h1>
      <p>Every photo here is a Lincoln job: our buildings, our roofs, our crew.</p>
    </div>
    <div class="grid">
      ${WORK.map(([p, t, d], i) => `<figure class="tile">${img(p, { sizes: '(min-width: 48rem) 50vw, 100vw', eager: i < 2 })}<figcaption><h2 class="d4">${esc(t)}</h2><p>${esc(d)}</p></figcaption></figure>`).join('\n      ')}
    </div>
  </div>
</section>
${cta({ heading: 'Have a project like these?' })}`,
});

pages.push({
  route: '/about/', file: 'about/index.html', current: '/about/',
  title: 'Family-Owned Metal Building Contractor Since 1994 | Lincoln Welding',
  description: "Putting up metal buildings on Florida's Gulf Coast since 1994.",
  preload: heroPreload('steel-frame'),
  body: [
    hero({ photo: 'steel-frame', h1: 'Family-owned. Florida-built.', line: "Putting up metal buildings on Florida's Gulf Coast since 1994. 100+ projects, 20 on the crew." }),
    `<section class="paper sec" aria-label="Values">
  <div class="wrap values">
    <div><h2 class="d3">Quality first</h2><p>Done right, or we make it right.</p></div>
    <div><h2 class="d3">Safety first</h2><p>Every crew, every site, every day.</p></div>
    <div><h2 class="d3">One crew, start to finish</h2><p>The crew that starts your job finishes it.</p></div>
  </div>
</section>`,
    `<section class="ink sec" aria-label="Supplier and crew">
  <div class="wrap split">
    <div><h2 class="d3">Where the metal comes from</h2><p>The building package, panels, and metal come from an outside supplier company, ordered to your plans.</p></div>
    <div><h2 class="d3">Who puts it up</h2><p>Our crew physically builds the building, puts the roof on, and does the insulation, gutter, and trim work on site.</p></div>
  </div>
</section>`,
    band({ photo: 'job-shop-green' }),
    `<section class="paper sec" aria-labelledby="where-h">
  <div class="wrap">
    <h2 class="d2 sec-head" id="where-h">Where we work</h2>
    <ul class="index">
      ${[
        ['Hillsborough', 'Home base. Main crew — metal buildings, reroofs, and commercial work across Tampa and the county.'],
        ['Pasco', 'Taking on new projects — metal buildings, roofing, wall panels, and trim installation.'],
        ['Pinellas', 'Growing fast — commercial metal buildings, reroofs, and metal roofing.'],
        ['Hernando', 'Expanding north — commercial roofing, reroofs, wall panels, and trim projects.'],
        ['Manatee', 'Expanding south — building partnerships and taking on metal building and roofing work.'],
      ].map(([c, l]) => `<li><div class="row"><h3 class="d3">${c}</h3><div class="text"><p class="desc">${esc(l)}</p></div></div></li>`).join('\n      ')}
    </ul>
  </div>
</section>`,
    cta({ heading: "Let's talk about your project", tone: 'ink' }),
  ].join('\n'),
});

const FAQ = [
  ["What's the difference between the Subcontractor Network and Join the Crew?", "The Subcontractor Network is for independent companies and crews who keep their own business and partner with us on projects in their county. Join the Crew is employment — W-2 payroll on Lincoln's main crew, based in Hillsborough County."],
  ['Which areas do you serve?', 'Hillsborough (home base), Pasco, Pinellas, Hernando, and Manatee counties — metal buildings, reroofs, metal roofing, wall panels, and gutter and trim work across Florida\'s Gulf Coast.'],
  ['Do you make the metal panels yourselves?', "No. The metal and building materials come from an outside supplier company. Lincoln's job is the install — our crew builds the building, puts the roof on, and does the gutter and trim work on site."],
  ['Do you work with general contractors or directly with owners?', 'Both. Contractors bring us in to build buildings and put on roofs, and business and property owners hire us directly for new metal buildings, reroofs, and metal roofs.'],
  ['How long has Lincoln been in business?', 'Since 1994 — family-owned for more than 30 years, with a dedicated crew of 20 and 100+ completed projects.'],
];
pages.push({
  route: '/contact/', file: 'contact/index.html', current: '/contact/',
  title: 'Request a Metal Roofing or Metal Building Quote | Lincoln Welding',
  description: "Hillsborough (home base), Pasco, Pinellas, Hernando, and Manatee counties — metal buildings, reroofs, metal roofing, wall panels, and gutter and trim work across Florida's Gulf Coast.",
  preload: heroPreload('steel-frame'),
  body: [
    hero({ photo: 'steel-frame', h1: 'Request a quote', line: 'Contractors & owners welcome · Plans or no plans · Five-county coverage.', short: true }),
    formPage({
      formHtml: form({ name: 'lincoln-quote', submit: 'Request a quote', fields: QUOTE_FIELDS }),
      aside: `${callBlock}\n${xlinks([['Subcontractor Network →', '/contact/subcontractors/'], ['Join the Crew →', '/contact/crew/']])}`,
    }),
    `<section class="ink sec" aria-labelledby="faq-h">
  <div class="wrap faq-layout">
    <h2 class="d2 sec-head" id="faq-h">Quick answers</h2>
    <div class="faq">
      ${FAQ.map(([q, a]) => `<div><h3 class="d4">${esc(q)}</h3><p>${esc(a)}</p></div>`).join('\n      ')}
    </div>
  </div>
</section>`,
  ].join('\n'),
});

pages.push({
  route: '/contact/crew/', file: 'contact/crew/index.html', current: '/contact/crew/',
  title: 'Metal Building & Roofing Jobs, Hillsborough County | Lincoln',
  description: 'W-2 payroll jobs on our main crew in Hillsborough County.',
  preload: heroPreload('job-interior-insulated'),
  body: [
    hero({ photo: 'job-interior-insulated', h1: 'Join the main crew', line: 'W-2 payroll jobs on our main crew in Hillsborough County. Steady work, fair pay, team-first crew, room to grow.', short: true }),
    formPage({
      formHtml: form({ name: 'lincoln-crew', submit: 'Submit application', fields: CREW_FIELDS }),
      aside: `${callBlock}\n${xlinks([['Own a company or crew? Partner as a subcontractor →', '/contact/subcontractors/']])}`,
    }),
  ].join('\n'),
});

pages.push({
  route: '/contact/subcontractors/', file: 'contact/subcontractors/index.html', current: '/contact/subcontractors/',
  title: 'Metal Roofing Subcontractors, Tampa Bay & Gulf Coast | Lincoln',
  description: 'For licensed, insured crews who want metal building, roofing, and wall panel projects in our five counties.',
  preload: heroPreload('job-roof-white'),
  body: [
    hero({ photo: 'job-roof-white', h1: 'Partner as a subcontractor', line: 'For licensed, insured crews who want metal building, roofing, and wall panel projects in our five counties.', short: true }),
    formPage({
      formHtml: form({ name: 'lincoln-subcontractor', submit: 'Send company profile', fields: SUB_FIELDS, heading: 'Your company', note: 'This path is for independent companies and crews — not individual job seekers.' }),
      aside: `${callBlock}\n${xlinks([['Looking for a job instead? Join the Crew →', '/contact/crew/']])}
      <div>
        <h2 class="d4">Where crews are needed</h2>
        <ul class="needs">
          <li>Hillsborough &amp; Pasco — active demand for qualified crews on new projects now.</li>
          <li>Pinellas — growing fast; commercial metal buildings, reroofs, and roofing work.</li>
          <li>Hernando — expanding north; commercial roofing, reroofs, wall panels, and trim.</li>
          <li>Manatee — expanding south; partnerships with experienced crews ready for work.</li>
        </ul>
      </div>`,
    }),
  ].join('\n'),
});

// Thank-you + 404: copy carried over word for word from the current live site (the spec gives none).
pages.push({
  route: '/contact/thanks/', file: 'contact/thanks/index.html', current: null, noindex: true,
  title: `Thanks | ${NAME}`,
  description: "Lincoln's office has your message.",
  body: `<section class="ink plain" aria-labelledby="h1">
  <div class="wrap">
    <h1 id="h1" class="d1">Got it, thanks</h1>
    <p>Lincoln’s office has your message. Need us sooner? Call ${telLink()}.</p>
    <div class="cta-actions"><a class="btn" href="/">Back to home</a></div>
  </div>
</section>`,
});
pages.push({
  route: '/404.html', file: '404.html', current: null, noindex: true,
  title: `Page Not Found | ${NAME}`,
  description: 'That page doesn’t exist.',
  body: `<section class="ink plain" aria-labelledby="h1">
  <div class="wrap">
    <h1 id="h1" class="d1">Nothing built here</h1>
    <p>That page doesn’t exist. Try the home page, or call ${telLink()}.</p>
    <div class="cta-actions"><a class="btn" href="/">Go to home</a></div>
  </div>
</section>`,
});

/* ---------------- write ---------------- */
const BUILD_ID = Date.now().toString(36);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync(path.join(SRC, 'img'), path.join(OUT, 'img'), { recursive: true });
fs.cpSync(path.join(SRC, 'fonts'), path.join(OUT, 'fonts'), { recursive: true });
for (const f of ['styles.css', 'site.js', 'favicon.svg', 'favicon-48.png', 'apple-touch-icon.png']) fs.copyFileSync(path.join(SRC, f), path.join(OUT, f));

for (const p of pages) {
  const out = path.join(OUT, p.file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, page(p));
}

fs.writeFileSync(path.join(OUT, '_redirects'), `/crew/            /contact/crew/            301
/quote/           /contact/                 301
/careers/         /contact/crew/            301
/subcontractors/  /contact/subcontractors/  301
`);
fs.writeFileSync(path.join(OUT, '_headers'), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: SAMEORIGIN
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/img/*
  Cache-Control: public, max-age=31536000, immutable
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
`);
fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /contact/thanks/\n\nSitemap: ${SITE}/sitemap.xml\n`);
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.filter((p) => !p.noindex).map((p) => `  <url><loc>${SITE}${p.route}</loc></url>`).join('\n')}
</urlset>
`);
console.log('built', pages.length, 'pages →', OUT);
