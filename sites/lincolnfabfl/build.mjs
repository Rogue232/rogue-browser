// Builds the Lincoln Welding & Fabrication static site into ./dist
// Usage: node build.mjs
import { mkdirSync, writeFileSync, cpSync, rmSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, "dist");
const ORIGIN = "https://lincolnfabfl.com";
const BUILD_DATE = "2026-12-08";

/* ------------------------------------------------------------------ */
/* NAP — one source of truth, used everywhere it appears              */
/* ------------------------------------------------------------------ */
const NAME = "Lincoln Welding & Fabrication";
const PHONE = "(813) 927-1210";
const TEL = "+18139271210";
const COUNTIES = ["Hillsborough", "Pasco", "Pinellas", "Hernando", "Manatee"];

/* GA4: paste Lincoln’s measurement ID here (format G-XXXXXXXXXX). Empty = no tag loads. */
const GA4_ID = "";

/* ------------------------------------------------------------------ */
/* Photos — Lincoln’s own jobs. Files renamed for search; alt is honest */
/* ------------------------------------------------------------------ */
const IMG = {
  sheeting: { base: "metal-building-wall-panels-red-iron-frame-tampa", w: [640, 960, 1200], size: [1206, 898],
    alt: "Grey wall panels going onto the red-iron frame of a commercial metal building, boom lift parked in front" },
  frame: { base: "steel-frame-purlins-metal-building-tampa-bay", w: [640, 960, 1100], size: [1100, 808],
    alt: "Red-iron steel frame and roof purlins going up beside an existing commercial building, telehandler in front" },
  interior: { base: "metal-building-interior-insulated-roof-panels", w: [480, 720, 1000], size: [1000, 1323],
    alt: "Inside a nearly finished metal building: steel frames and insulated roof panels overhead, open slab floor below" },
  roof: { base: "commercial-metal-roof-white-panels-tampa", w: [640, 960, 1100], size: [1100, 808],
    alt: "Finished white metal panel roof on a long commercial building, seen from up on the roof" },
  green: { base: "green-metal-shop-building-two-bays-florida", w: [640, 960, 1100], size: [1100, 814],
    alt: "Dark green metal shop building with two open bays, finished and in use" },
  charcoal: { base: "charcoal-metal-warehouse-commercial-building-florida", w: [480, 880], size: [880, 820],
    alt: "Finished charcoal metal warehouse, sheeted and trimmed out, with a roll-up door on the side" },
};
const OG_IMAGE = `${ORIGIN}/img/lincoln-welding-fabrication-metal-building-tampa-og.jpg`;

function img(key, { sizes = "100vw", eager = false, cls = "" } = {}) {
  const m = IMG[key];
  const largest = m.w[m.w.length - 1];
  const srcset = m.w.map((w) => `/img/${m.base}-${w}.webp ${w}w`).join(", ");
  const h = Math.round((m.size[1] / m.size[0]) * largest);
  return `<img src="/img/${m.base}-${largest}.webp" srcset="${srcset}" sizes="${sizes}" width="${largest}" height="${h}" alt="${m.alt}"${
    eager ? ` fetchpriority="high" loading="eager"` : ` loading="lazy"`} decoding="async"${cls ? ` class="${cls}"` : ""}>`;
}

/* ------------------------------------------------------------------ */
/* Services — the single list used by Home, Services and the schema   */
/* ------------------------------------------------------------------ */
const SERVICES = [
  { id: "metal-roofing", name: "Metal roofs & reroofs", img: "roof",
    line: "The main job. Tear-offs, new metal roofs, and leak repair, built for Florida sun, rain, and storms.",
    schema: "Commercial metal roofing, reroofs, tear-offs, and metal roof leak and storm-damage repair." },
  { id: "metal-buildings", name: "New metal buildings", img: "frame",
    line: "What we do most: warehouse-type commercial buildings and shops, all sizes.",
    schema: "Erection of new commercial metal buildings and steel frames: warehouses, shops, and work buildings of all sizes." },
  { id: "wall-panels", name: "Re-skins & wall panels", img: "sheeting",
    line: "New panels on an existing building, or wall panels hung to close in a new one.",
    schema: "Metal building re-skins, wall panel installation, and panel replacement." },
  { id: "insulation", name: "Insulation", img: "interior",
    line: "Installed with the building or roof job, by the same crew.", schema: "Metal building and metal roof insulation, installed with the building or roof job." },
  { id: "gutters-trim", name: "Gutters & trim", img: "charcoal",
    line: "Gutters, trim, and flashing that keep water out and make the building look done.", schema: "Gutter, trim, and flashing installation for metal buildings and roofs." },
  { id: "welding", name: "Welding, when a job needs it", img: null,
    line: "On-site welding for connections and repairs. Part of the work, not the whole job.", schema: "On-site welding for connections and repairs as part of metal building and roofing work." },
];

/* ------------------------------------------------------------------ */
/* Shared parts                                                        */
/* ------------------------------------------------------------------ */
const NAV = [
  ["Home", "/"], ["Services", "/services/"], ["Work", "/work/"], ["About", "/about/"], ["Contact", "/contact/"],
];
const MARK = `<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false"><rect width="40" height="40" fill="#111214"/><path d="M11 8h7v17h13v7H11z" fill="#F4F1EA"/><rect x="11" y="34" width="20" height="2" fill="#2563EB"/></svg>`;
const PHONE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M6.6 10.8a15.2 15.2 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.6a1 1 0 0 1-.25 1z"/></svg>`;

const section = (p) => (p === "/" ? "/" : "/" + p.split("/")[1] + "/");

function header(path) {
  const cur = section(path);
  const navLinks = NAV.map(([t, h]) => `<a href="${h}"${h === cur ? ' aria-current="page"' : ""}>${t}</a>`).join("");
  const sheetLinks = NAV.map(([t, h]) => `<a class="sheet-link" href="${h}"${h === cur ? ' aria-current="page"' : ""}>${t}</a>`).join("");
  return `<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap bar">
    <a class="brand" href="/" aria-label="${NAME}, home">${MARK}<span class="brand-name" aria-hidden="true" translate="no"><b>Lincoln</b><span>Welding &amp; Fabrication</span></span></a>
    <nav class="nav" aria-label="Main">${navLinks}</nav>
    <a class="bar-phone" href="tel:${TEL}">${PHONE}</a>
    <a class="btn btn-primary" href="/contact/">Request a quote</a>
    <a class="btn call-btn" href="tel:${TEL}" aria-label="Call ${PHONE}">${PHONE_ICON}<span>Call</span></a>
    <button class="menu-btn" type="button" aria-expanded="false" aria-controls="menu"><span class="bars" aria-hidden="true"></span><span class="menu-label">Menu</span></button>
  </div>
</header>
<div class="sheet" id="menu">
  <nav aria-label="Main, mobile">${sheetLinks}</nav>
  <div class="actions"><a class="btn btn-primary" href="/contact/">Request a quote</a><a class="btn" href="tel:${TEL}">${PHONE_ICON}Call ${PHONE}</a></div>
</div>`;
}

function footer() {
  return `<footer class="site-footer on-ink">
  <div class="wrap">
    <div class="foot-top">
      <div>
        <p class="foot-mark" aria-hidden="true" translate="no">Lincoln<span>Welding &amp; Fabrication</span></p>
        <a class="phone" href="tel:${TEL}">${PHONE}</a>
      </div>
      <div>
        <h2>Site</h2>
        <nav aria-label="Footer"><ul class="flist">${NAV.map(([t, h]) => `<li><a href="${h}">${t}</a></li>`).join("")}<li><a href="/contact/crew/">Join the crew</a></li><li><a href="/contact/subcontractors/">Subcontractors</a></li></ul></nav>
      </div>
      <div>
        <h2>Service area</h2>
        <ul>${COUNTIES.map((c) => `<li>${c} County</li>`).join("")}</ul>
      </div>
    </div>
    <div class="foot-base">
      <p>© 2026 ${NAME.replace("&", "&amp;")}. Family-owned, Florida-built.</p>
      <a href="https://sunsteadstudio.com" rel="noopener">Site by Sunstead Studio</a>
    </div>
  </div>
</footer>`;
}

function close({ heading = "Got a building, a roof, or a reroof coming up?", photo, plain = false } = {}) {
  const actions = `<div class="actions"><a class="btn btn-primary" href="/contact/">Request a quote</a><a class="btn" href="tel:${TEL}">${PHONE_ICON}Call ${PHONE}</a></div>`;
  if (plain || !photo) {
    return `<section class="ink-screen close-ink" aria-labelledby="close-h">
  <div class="wrap">
    <h2 id="close-h" class="display d-xl">${heading}</h2>
    ${actions}
  </div>
</section>`;
  }
  return `<section class="band-photo sec close" aria-labelledby="close-h">
  <figure class="media">${img(photo, { sizes: "100vw" })}</figure>
  <div class="copy wrap">
    <h2 id="close-h" class="display d-xl">${heading}</h2>
    ${actions}
  </div>
</section>`;
}

/* ------------------------------------------------------------------ */
/* Structured data                                                     */
/* ------------------------------------------------------------------ */
const business = {
  "@type": ["GeneralContractor", "RoofingContractor"],
  "@id": `${ORIGIN}/#business`,
  name: NAME,
  url: `${ORIGIN}/`,
  telephone: "+1-813-927-1210",
  image: OG_IMAGE,
  logo: `${ORIGIN}/icon-512.png`,
  slogan: "We build it, roof it, and trim it out.",
  description: "Family-owned commercial metal roofing and metal building contractor serving five Gulf Coast counties around Tampa Bay, Florida, since 1994.",
  foundingDate: "1994",
  numberOfEmployees: { "@type": "QuantitativeValue", value: 20 },
  address: { "@type": "PostalAddress", addressRegion: "FL", addressCountry: "US" },
  areaServed: COUNTIES.map((c) => ({ "@type": "AdministrativeArea", name: `${c} County, FL` })),
  knowsAbout: ["Commercial metal roofing", "Metal reroofs", "Metal building erection", "Wall panels", "Gutters and trim", "Metal building insulation", "On-site welding"],
  hasOfferCatalog: {
    "@type": "OfferCatalog",
    name: "Commercial metal roofing and fabrication services",
    itemListElement: SERVICES.map((s) => ({
      "@type": "Offer",
      itemOffered: { "@type": "Service", name: s.name.replace(", when a job needs it", ""), description: s.schema, url: `${ORIGIN}/services/#${s.id}`,
        provider: { "@id": `${ORIGIN}/#business` }, areaServed: COUNTIES.map((c) => `${c} County, FL`) },
    })),
  },
};

function schema(page) {
  const graph = [];
  if (page.path === "/") {
    graph.push(business, { "@type": "WebSite", "@id": `${ORIGIN}/#website`, url: `${ORIGIN}/`, name: NAME, publisher: { "@id": `${ORIGIN}/#business` }, inLanguage: "en-US" });
  }
  graph.push({
    "@type": page.type || "WebPage",
    "@id": `${ORIGIN}${page.path}#webpage`,
    url: `${ORIGIN}${page.path}`,
    name: page.title,
    description: page.description,
    isPartOf: { "@id": `${ORIGIN}/#website` },
    about: { "@id": `${ORIGIN}/#business` },
    primaryImageOfPage: page.ogImage ? { "@type": "ImageObject", url: page.ogImage } : { "@type": "ImageObject", url: OG_IMAGE },
    inLanguage: "en-US",
  });
  if (page.crumbs) {
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: page.crumbs.map(([n, u], i) => ({ "@type": "ListItem", position: i + 1, name: n, item: `${ORIGIN}${u}` })),
    });
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
}

/* ------------------------------------------------------------------ */
/* Document shell                                                      */
/* ------------------------------------------------------------------ */
function doc(page, body) {
  const url = `${ORIGIN}${page.path}`;
  const ga = GA4_ID
    ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_ID}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${GA4_ID}');</script>`
    : `<!-- GA4 slot: set GA4_ID in build.mjs to Lincoln’s measurement ID (G-XXXXXXXXXX). No ID on file, so no tag loads. -->`;
  return `<!DOCTYPE html>
<html lang="en-US">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${page.title}</title>
<meta name="description" content="${page.description}">
${page.noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#111214">
<meta name="format-detection" content="telephone=no">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-48.png" sizes="48x48" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/archivo-latin-var.woff2" as="font" type="font/woff2" crossorigin>
${page.preload || ""}
<link rel="stylesheet" href="/styles.css?v=${BUILD_DATE}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${NAME.replace("&", "&amp;")}">
<meta property="og:locale" content="en_US">
<meta property="og:title" content="${page.ogTitle || page.title}">
<meta property="og:description" content="${page.description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${IMG.sheeting.alt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${page.ogTitle || page.title}">
<meta name="twitter:description" content="${page.description}">
<meta name="twitter:image" content="${OG_IMAGE}">
<meta name="twitter:image:alt" content="${IMG.sheeting.alt}">
<script type="application/ld+json">${schema(page)}</script>
<script>document.documentElement.classList.add('js')</script>
${ga}
</head>
<body${page.path === "/" ? ' class="home"' : ""}>
${header(page.path)}
<main id="main" tabindex="-1">
${body}
</main>
${footer()}
<script src="/site.js?v=${BUILD_DATE}" defer></script>
</body>
</html>
`;
}

const preloadHero = (key, sizes) => {
  const m = IMG[key];
  return `<link rel="preload" as="image" type="image/webp" imagesrcset="${m.w.map((w) => `/img/${m.base}-${w}.webp ${w}w`).join(", ")}" imagesizes="${sizes}" fetchpriority="high">`;
};

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */
const pages = [];

/* Section recipe: a full-width photo, dark shade over it, the headline on the photo, one short line max */
function band({ id, photo, h, line = "", level = "h2", size = "d-xl", eager = false, extra = "", cls = "", hero = false }) {
  const hid = `${id}-h`;
  return `<section class="band-photo sec${hero ? " sec-hero" : ""}${cls ? " " + cls : ""}" id="${id}" aria-labelledby="${hid}">
  <figure class="media">${img(photo, { sizes: "100vw", eager })}</figure>
  <div class="copy wrap">
    <${level} id="${hid}" class="display ${size}">${h}</${level}>${line ? `\n    <p class="line">${line}</p>` : ""}${extra}
  </div>
</section>`;
}
/* No strong photo: one huge statement on plain ink, nothing else */
function statement({ id, h, level = "h2", size = "d-xl" }) {
  return `<section class="ink-screen" id="${id}" aria-labelledby="${id}-h">
  <div class="wrap"><${level} id="${id}-h" class="display ${size}">${h}</${level}></div>
</section>`;
}
const COUNTY_LINE = COUNTIES.join(" · ") + ".";
const SVC_DETAIL = {"metal-roofing": "Full reroofs &amp; tear-offs · New metal roof installation · Standing seam &amp; panel systems · Leak &amp; storm-damage repair", "metal-buildings": "Frame, eave struts &amp; purlins · Warehouses &amp; commercial buildings · Shops, barns &amp; work buildings · Small to large structures", "wall-panels": "Re-skins of existing buildings · Wall panel installation · Building close-in · Panel replacement", "gutters-trim": "Gutter installation · Trim &amp; flashing work · Clean, tight finish details", "welding": "On-site welding as needed · Connections &amp; repairs · Support for building &amp; install work"};

/* HOME */
pages.push({
  path: "/",
  title: "Commercial Metal Roofing Contractor, Tampa Bay FL | Lincoln Welding",
  ogTitle: "Lincoln Welding & Fabrication — We build it, roof it, and trim it out",
  description: "Family-owned commercial metal roofing and metal building contractor since 1994. Reroofs, new metal buildings, wall panels, gutters and trim across five Tampa Bay counties.",
  preload: preloadHero("sheeting", "100vw"),
  body: `<section class="band-photo hero" aria-labelledby="h1">
  <figure class="media">${img("sheeting", { eager: true, sizes: "100vw" })}</figure>
  <div class="copy wrap">
    <h1 id="h1" class="display d-xxl"><span class="ln l1"><span>We build it,</span></span> <span class="ln l2"><span>roof it,</span></span> <span class="ln"><span>and trim it out.</span></span></h1>
    <div class="hero-row">
      <p class="lede">Commercial metal roofing and fabrication across five Gulf Coast counties.</p>
      <div class="actions hero-actions"><a class="btn btn-primary" href="/contact/">Request a quote</a><a class="hero-phone" href="tel:${TEL}">${PHONE}</a></div>
    </div>
  </div>
</section>

<section class="svc-ink" id="services" aria-labelledby="services-h">
  <div class="wrap">
    <h2 id="services-h" class="svc-label">Services</h2>
    <ul class="svc-grid">${SERVICES.map((s) => `
      <li><h3 class="svc-name"><a href="/services/#${s.id}">${s.name}</a></h3><p>${s.line}</p></li>`).join("")}
    </ul>
    <p class="svc-foot">The metal comes from our supplier. The install is ours, start to finish.</p>
  </div>
</section>

<section class="txt ink" id="process" aria-labelledby="process-h">
  <div class="wrap">
    <h2 id="process-h" class="txt-h">From drawings to done</h2>
    <ol class="steps">
      <li><span class="num" aria-hidden="true">1</span><h3 class="item-h">Talk &amp; Measure</h3><p>We review your plans or walk the site, talk through scope, and give you a straight, honest quote.</p></li>
      <li><span class="num" aria-hidden="true">2</span><h3 class="item-h">Order the Metal</h3><p>The building package and metal come from our supplier company, ordered to your plans.</p></li>
      <li><span class="num" aria-hidden="true">3</span><h3 class="item-h">Build &amp; Install</h3><p>When the metal lands on site, our crew puts it up — frame, roof, panels, insulation, gutters, and trim.</p></li>
      <li><span class="num" aria-hidden="true">4</span><h3 class="item-h">Finish &amp; Stand Behind It</h3><p>We finish it out and stand behind the work — our name is on every building.</p></li>
    </ol>
  </div>
</section>

${band({ id: "area", photo: "green", h: "Five counties, one crew", line: COUNTY_LINE })}

<section class="txt paper" id="paths" aria-labelledby="paths-h">
  <div class="wrap">
    <h2 id="paths-h" class="txt-h">Two ways in — pick your path</h2>
    <ul class="paths">
      <li><h3 class="item-h"><a href="/contact/subcontractors/">Subcontractor Network</a></h3><p>Companies &amp; independent crews — partner with us on projects in your county.</p></li>
      <li><h3 class="item-h"><a href="/contact/crew/">Join the Crew</a></h3><p>Employment (W-2) — payroll positions on the main crew in Hillsborough County.</p></li>
    </ul>
  </div>
</section>

${close({ plain: true })}`,
});

/* SERVICES */
pages.push({
  path: "/services/",
  title: "Metal Roofing, Metal Buildings & Trim Services | Tampa Bay, FL",
  description: "Commercial metal roofs and reroofs, new metal buildings, re-skins and wall panels, insulation, gutters and trim. Installed by Lincoln's own crew across Tampa Bay.",
  type: "CollectionPage",
  crumbs: [["Home", "/"], ["Services", "/services/"]],
  preload: preloadHero("roof", "100vw"),
  body: `${band({ id: "top", photo: "roof", level: "h1", size: "d-xxl", h: "Metal roofing, buildings &amp; trim", line: "New metal buildings, re-skins, reroofs and metal roofs, insulation, gutters and trim.", eager: true, hero: true })}
<section class="txt ink" aria-label="Services">
  <div class="wrap">
    <ol class="svc-index">${SERVICES.map((s, i) => `
      <li id="${s.id}"><span class="num" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span><div><h2 class="svc-iname">${s.name}</h2><p class="svc-iline">${s.line}</p>${SVC_DETAIL[s.id] ? `<p class="svc-idetail">${SVC_DETAIL[s.id]}</p>` : ""}</div></li>`).join("")}
    </ol>
  </div>
</section>
${band({ id: "supplier", photo: "charcoal", h: "The metal comes from our supplier. The install is ours.", size: "d-l" })}
${close({ heading: "Tell us what you're building", plain: true })}`,
});

/* WORK */
const GALLERY = [
  ["charcoal", "Finished Warehouse", "A charcoal metal warehouse, sheeted, trimmed out, and ready for work."],
  ["sheeting", "Metal Building Under Construction", "Wall sheets going on over the red-iron frame of a large building."],
  ["interior", "Interior Framing &amp; Insulation", "Inside a nearly finished building — framing and insulated roof panels overhead."],
  ["frame", "Steel Frame Going Up", "Red-iron frame and purlins going up beside an existing building."],
  ["roof", "Metal Roof Work", "A finished white metal roof, seen from up top."],
  ["green", "Finished Shop Building", "A dark green metal building with two open bays, done and in use."],
];
pages.push({
  path: "/work/",
  title: "Commercial Metal Building & Roofing Projects | Lincoln Welding",
  description: "Photos of Lincoln's own jobs around Tampa Bay: finished metal warehouses, red-iron frames going up, insulated interiors, and commercial metal roofs.",
  type: "CollectionPage",
  crumbs: [["Home", "/"], ["Work", "/work/"]],
  body: `<section class="txt ink work-sec" aria-labelledby="top-h">
  <div class="wrap">
    <h1 id="top-h" class="display d-xl work-h">Our jobs, shot on site</h1>
    <p class="work-line">Every photo here is a Lincoln job: our buildings, our roofs, our crew.</p>
    <ul class="grid">${GALLERY.map(([k, t, d], i) => `
      <li id="job-${i + 1}"><figure>${img(k, { sizes: "(min-width: 900px) 46vw, 100vw", eager: i < 2 })}<figcaption><h2 class="tile-h">${t}</h2><p>${d}</p></figcaption></figure></li>`).join("")}
    </ul>
  </div>
</section>
${close({ heading: "Have a project like these?", plain: true })}`,
});

/* ABOUT */
pages.push({
  path: "/about/",
  title: "Family-Owned Metal Building Contractor Since 1994 | Tampa Bay",
  description: "Lincoln Welding & Fabrication has put up metal buildings and metal roofs on Florida's Gulf Coast since 1994. Family-owned, 20 on the crew, 100+ projects.",
  type: "AboutPage",
  crumbs: [["Home", "/"], ["About", "/about/"]],
  preload: preloadHero("frame", "100vw"),
  body: `${band({ id: "top", photo: "frame", level: "h1", size: "d-xxl", h: "Family-owned. Florida-built.", line: "Putting up metal buildings on Florida's Gulf Coast since 1994. 100+ projects, 20 on the crew.", eager: true, hero: true })}
<section class="txt paper" aria-label="How we work">
  <div class="wrap">
    <div class="trio">
      <div id="quality"><h2 class="item-h">Quality first</h2><p>Measured twice, put up once, built to last.</p></div>
      <div id="safety"><h2 class="item-h">Safety first</h2><p>Trained, experienced crews on every job site.</p></div>
      <div id="one-crew"><h2 class="item-h">One crew</h2><p>Building, roof, insulation, gutters, and trim by our own people.</p></div>
    </div>
  </div>
</section>
<section class="txt ink" aria-label="Supplier and crew">
  <div class="wrap">
    <div class="duo">
      <div><h2 class="item-h">Where the metal comes from</h2><p>The building package, panels, and metal come from an outside supplier company, ordered to your plans.</p></div>
      <div><h2 class="item-h">Who puts it up</h2><p>Our crew physically builds the building, puts the roof on, and does the insulation, gutter, and trim work on site.</p></div>
    </div>
  </div>
</section>
<figure class="photo-band">${img("green", { sizes: "100vw" })}</figure>
<section class="txt paper" id="area" aria-labelledby="area-h">
  <div class="wrap">
    <h2 id="area-h" class="txt-h">Where we work</h2>
    <ul class="counties">
      <li><h3 class="county-h">Hillsborough</h3><p>Home base. Main crew — metal buildings, reroofs, and commercial work across Tampa and the county.</p></li>
      <li><h3 class="county-h">Pasco</h3><p>Taking on new projects — metal buildings, roofing, wall panels, and trim installation.</p></li>
      <li><h3 class="county-h">Pinellas</h3><p>Growing fast — commercial metal buildings, reroofs, and metal roofing.</p></li>
      <li><h3 class="county-h">Hernando</h3><p>Expanding north — commercial roofing, reroofs, wall panels, and trim projects.</p></li>
      <li><h3 class="county-h">Manatee</h3><p>Expanding south — building partnerships and taking on metal building and roofing work.</p></li>
    </ul>
  </div>
</section>
${close({ heading: "Let's talk about your project", plain: true })}`,
});

/* CONTACT — three forms, one shell */
function field({ id, label, type = "text", req = false, opts, full = false, auto, ph, rows }) {
  const reqAttr = req ? " required aria-required=\"true\"" : "";
  const lab = `<label for="${id}">${label}${req ? "" : ' <span class="opt">(optional)</span>'}</label>`;
  const described = ` aria-describedby="${id}-err"`;
  const dl = ` data-label="your ${label.toLowerCase().replace(/^your /, "")}"`;
  let ctl;
  if (opts) {
    ctl = `<select id="${id}" name="${id}"${reqAttr}${described}${dl}><option value="">Select…</option>${opts.map((o) => `<option>${o}</option>`).join("")}</select>`;
  } else if (type === "textarea") {
    ctl = `<textarea id="${id}" name="${id}" rows="${rows || 5}"${reqAttr}${described}${dl}></textarea>`;
  } else {
    ctl = `<input id="${id}" name="${id}" type="${type}"${auto ? ` autocomplete="${auto}"` : ""}${type === "tel" ? ' inputmode="tel"' : ""}${type === "email" ? ' spellcheck="false" autocapitalize="off"' : ""}${reqAttr}${described}${dl}>`;
  }
  return `<div class="field${full ? " full" : ""}">${lab}${ctl}<p class="err" id="${id}-err" aria-live="polite"></p></div>`;
}

function leadForm({ name, title, submitLabel, fields }) {
  return `<form class="lead" name="${name}" method="POST" action="/contact/thanks/" data-netlify="true" netlify-honeypot="bot-field" novalidate aria-labelledby="${name}-h">
  <input type="hidden" name="form-name" value="${name}">
  <p class="hp" aria-hidden="true"><label>Leave this empty <input name="bot-field" tabindex="-1" autocomplete="off"></label></p>
  <h2 id="${name}-h" class="display d-m" style="margin-bottom:20px">${title}</h2>
  <p class="form-alert" role="alert" hidden></p>
  <div class="fgrid">
    ${fields.map(field).join("\n    ")}
  </div>
  <div class="form-foot">
    <button class="btn btn-primary" type="submit" data-label="${submitLabel}"><span class="lbl">${submitLabel}</span></button>
    <p>We reply by phone or email.</p>
  </div>
</form>`;
}

const COUNTY_OPTS = [...COUNTIES, "Other / not sure"];
const SWITCH = (cur) => `<nav class="switch" aria-label="Contact options">${[
  ["Request a quote", "/contact/"], ["Join the crew", "/contact/crew/"], ["Subcontractors", "/contact/subcontractors/"],
].map(([t, h]) => `<a href="${h}"${h === cur ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</nav>`;

function contactPage({ path, h1, lede, aside, form, photo, above = "", after = "" }) {
  return `${band({ id: "top", photo, level: "h1", size: "d-xl", h: h1, line: lede, eager: true, cls: "sec-contact",
    extra: `\n    <div class="switch-wrap">${SWITCH(path)}</div>` })}
<div class="contact-grid">
  <aside class="contact-aside wrap" aria-label="Call instead">
    <p class="muted">Rather talk it through?</p>
    <a class="phone-big" href="tel:${TEL}">${PHONE}</a>
    ${aside}
  </aside>
  <div class="form-panel paper">${above}${form}</div>
</div>${after}`;
}

pages.push({
  path: "/contact/",
  title: "Request a Metal Roofing or Metal Building Quote | Tampa Bay, FL",
  description: "Request a quote for a commercial metal roof, reroof, new metal building, wall panels, or gutters and trim in Hillsborough, Pasco, Pinellas, Hernando, or Manatee.",
  type: "ContactPage",
  crumbs: [["Home", "/"], ["Contact", "/contact/"]],
  body: contactPage({
    path: "/contact/", photo: "frame",
    h1: "Request a quote",
    lede: "Tell us what you’re building and where. No drawings? We’ll walk the site with you.",
    aside: `<p class="muted">Contractors and owners welcome. Plans or no plans.</p>`,
    after: `
<section class="txt ink" id="faq" aria-labelledby="faq-h">
  <div class="wrap">
    <h2 id="faq-h" class="txt-h">Quick answers</h2>
    <div class="faq">
      <div><h3 class="faq-q">What’s the difference between the Subcontractor Network and Join the Crew?</h3><p>The Subcontractor Network is for independent companies and crews who keep their own business and partner with us on projects in their county. Join the Crew is employment — W-2 payroll on Lincoln’s main crew, based in Hillsborough County.</p></div>
      <div><h3 class="faq-q">Which areas do you serve?</h3><p>Hillsborough (home base), Pasco, Pinellas, Hernando, and Manatee counties — metal buildings, reroofs, metal roofing, wall panels, and gutter and trim work across Florida’s Gulf Coast.</p></div>
      <div><h3 class="faq-q">Do you make the metal panels yourselves?</h3><p>No. The metal and building materials come from an outside supplier company. Lincoln’s job is the install — our crew builds the building, puts the roof on, and does the gutter and trim work on site.</p></div>
      <div><h3 class="faq-q">Do you work with general contractors or directly with owners?</h3><p>Both. Contractors bring us in to build buildings and put on roofs, and business and property owners hire us directly for new metal buildings, reroofs, and metal roofs.</p></div>
      <div><h3 class="faq-q">How long has Lincoln been in business?</h3><p>Since 1994 — family-owned for more than 30 years, with a dedicated crew of 20 and 100+ completed projects.</p></div>
    </div>
  </div>
</section>`,
    form: leadForm({
      name: "lincoln-quote", title: "Your project", submitLabel: "Send quote request",
      fields: [
        { id: "name", label: "Your name", req: true, auto: "name" },
        { id: "company", label: "Company", auto: "organization" },
        { id: "phone", label: "Phone", type: "tel", req: true, auto: "tel" },
        { id: "email", label: "Email", type: "email", req: true, auto: "email" },
        { id: "project", label: "Project type", req: true, opts: ["New metal building", "Reroof", "New metal roof", "Metal roof repair", "Re-skin / wall panels", "Gutters & trim", "Welding, as part of a job", "Other"] },
        { id: "county", label: "Project county", req: true, opts: COUNTY_OPTS },
        { id: "details", label: "Project details", type: "textarea", req: true, full: true },
      ],
    }),
  }),
});

pages.push({
  path: "/contact/crew/",
  title: "Metal Building & Roofing Jobs, Hillsborough County | Lincoln",
  description: "Apply to Lincoln Welding & Fabrication’s main crew: W-2 payroll jobs for metal building erectors, metal roofers, panel, gutter and trim installers, and welders.",
  crumbs: [["Home", "/"], ["Contact", "/contact/"], ["Join the crew", "/contact/crew/"]],
  body: contactPage({
    path: "/contact/crew/", photo: "interior",
    h1: "Join the crew",
    lede: "W-2 payroll jobs on our main crew in Hillsborough County. Steady work, fair pay, team-first crew, room to grow.",
    aside: `<p class="muted">Run your own company or crew? <a class="tlink" href="/contact/subcontractors/">Use the subcontractor form</a>.</p>`,
    form: leadForm({
      name: "lincoln-crew", title: "Your application", submitLabel: "Send application",
      fields: [
        { id: "name", label: "Full name", req: true, auto: "name" },
        { id: "phone", label: "Phone", type: "tel", req: true, auto: "tel" },
        { id: "email", label: "Email", type: "email", req: true, auto: "email" },
        { id: "position", label: "Position", req: true, opts: ["Metal building erector", "Metal building installer", "Metal roofer", "Wall panel installer", "Gutter & trim installer", "Welder", "Foreman / lead", "General laborer", "Other / not sure yet"] },
        { id: "experience", label: "Years of experience", req: true, opts: ["Less than 1 year", "1–2 years", "3–5 years", "6–10 years", "10+ years"] },
        { id: "availability", label: "Availability", req: true, opts: ["Immediately", "Within 2 weeks", "Employed, need to give notice", "Weekends / part-time only"] },
        { id: "county", label: "County you live in", opts: [...COUNTIES, "Other"] },
        { id: "certifications", label: "Certifications" },
        { id: "details", label: "Your experience", type: "textarea", full: true, rows: 4 },
      ],
    }),
  }),
});

pages.push({
  path: "/contact/subcontractors/",
  title: "Metal Roofing Subcontractors, Tampa Bay & Gulf Coast | Lincoln",
  description: "Licensed, insured metal building, metal roofing, and wall panel crews: join Lincoln’s subcontractor network for project work in five Gulf Coast counties.",
  crumbs: [["Home", "/"], ["Contact", "/contact/"], ["Subcontractors", "/contact/subcontractors/"]],
  body: contactPage({
    path: "/contact/subcontractors/", photo: "roof",
    h1: "Partner as a subcontractor",
    lede: "For licensed, insured crews who want metal building, roofing, and wall panel projects in our five counties.",
    aside: `<div class="need"><h2 class="need-h">Where crews are needed</h2><ul>
      <li>Hillsborough &amp; Pasco — active demand for qualified crews on new projects now.</li>
      <li>Pinellas — growing fast; commercial metal buildings, reroofs, and roofing work.</li>
      <li>Hernando — expanding north; commercial roofing, reroofs, wall panels, and trim.</li>
      <li>Manatee — expanding south; partnerships with experienced crews ready for work.</li>
    </ul></div>
    <p class="muted">Looking for a payroll job? <a class="tlink" href="/contact/crew/">Apply to join the crew</a>.</p>`,
    above: `<p class="form-note">This path is for independent companies and crews — not individual job seekers.</p>`,
    form: leadForm({
      name: "lincoln-subcontractor", title: "Your company", submitLabel: "Send company profile",
      fields: [
        { id: "company", label: "Company name", req: true, auto: "organization" },
        { id: "name", label: "Contact person", req: true, auto: "name" },
        { id: "phone", label: "Phone", type: "tel", req: true, auto: "tel" },
        { id: "email", label: "Business email", type: "email", req: true, auto: "email" },
        { id: "county", label: "Primary county", req: true, opts: [...COUNTIES, "Multiple / all five"] },
        { id: "crew", label: "Crew size", req: true, opts: ["Just me", "2–5 people", "6–10 people", "11–20 people", "20+ people"] },
        { id: "specialty", label: "Main specialty", req: true, opts: ["Metal building installation", "Commercial metal roofing / reroofs", "Wall panels", "Gutters & trim", "Roof repair", "Welding (on site)", "Full-service metal crew", "Other"] },
        { id: "insurance", label: "Insurance & licensing" },
        { id: "details", label: "About your company", type: "textarea", full: true, rows: 4 },
      ],
    }),
  }),
});

pages.push({
  path: "/contact/thanks/",
  title: "Message Received | Lincoln Welding & Fabrication",
  description: "Your message reached Lincoln Welding & Fabrication. We reply by phone or email.",
  noindex: true,
  body: `<div class="wrap thanks">
  <h1 class="display d-xl">Got it, thanks</h1>
  <p class="lede">Lincoln’s office has your message. Need us sooner? Call <a class="tlink" href="tel:${TEL}">${PHONE}</a>.</p>
  <div class="actions"><a class="btn" href="/">Back to home</a></div>
</div>`,
});

/* 404 */
const notFound = {
  path: "/404.html",
  title: "Page Not Found | Lincoln Welding & Fabrication",
  description: "This page isn’t here. Head back to Lincoln Welding & Fabrication’s home page or call (813) 927-1210.",
  noindex: true,
  body: `<div class="wrap thanks">
  <h1 class="display d-xl">Nothing built here</h1>
  <p class="lede">That page doesn’t exist. Try the home page, or call <a class="tlink" href="tel:${TEL}">${PHONE}</a>.</p>
  <div class="actions"><a class="btn btn-primary" href="/">Go to home</a><a class="btn" href="/services/">See services</a></div>
</div>`,
};

/* ------------------------------------------------------------------ */
/* Write                                                               */
/* ------------------------------------------------------------------ */
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, "src/fonts"), join(out, "fonts"), { recursive: true });
cpSync(join(root, "src/img"), join(out, "img"), { recursive: true });
cpSync(join(root, "src/icons"), out, { recursive: true });
writeFileSync(join(out, "styles.css"), readFileSync(join(root, "src/styles.css")));
writeFileSync(join(out, "site.js"), readFileSync(join(root, "src/site.js")));

// Titles + descriptions must be unique
const seenT = new Set(), seenD = new Set();
for (const p of [...pages, notFound]) {
  if (seenT.has(p.title) || seenD.has(p.description)) throw new Error("Duplicate meta on " + p.path);
  seenT.add(p.title); seenD.add(p.description);
}

for (const p of pages) {
  const dir = join(out, p.path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), doc(p, p.body));
}
writeFileSync(join(out, "404.html"), doc(notFound, notFound.body));

const indexable = pages.filter((p) => !p.noindex);
writeFileSync(join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${indexable.map((p) => {
  const imgs = [...p.body.matchAll(/src="(\/img\/[^"]+)"[^>]*alt="([^"]+)"/g)];
  const uniq = [...new Map(imgs.map((m) => [m[1], m])).values()];
  return `  <url>
    <loc>${ORIGIN}${p.path}</loc>
    <lastmod>${BUILD_DATE}</lastmod>
${uniq.map((m) => `    <image:image><image:loc>${ORIGIN}${m[1]}</image:loc></image:image>`).join("\n")}
  </url>`;
}).join("\n")}
</urlset>
`);
writeFileSync(join(out, "robots.txt"), `User-agent: *
Allow: /
Disallow: /contact/thanks/

Sitemap: ${ORIGIN}/sitemap.xml
`);
writeFileSync(join(out, "_headers"), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
/img/*
  Cache-Control: public, max-age=31536000, immutable
/styles.css
  Cache-Control: public, max-age=31536000, immutable
/site.js
  Cache-Control: public, max-age=31536000, immutable
`);
writeFileSync(join(out, "_redirects"), `# Serve one host: the custom domain
https://lincolnfabfl.netlify.app/*  https://lincolnfabfl.com/:splat  301!

# Old single-page anchors and common paths
/quote          /contact/                 301
/get-a-quote    /contact/                 301
/crew           /contact/crew/            301
/careers        /contact/crew/            301
/jobs           /contact/crew/            301
/subcontractors /contact/subcontractors/  301
/our-work       /work/                    301
/about-us       /about/                   301
`);
console.log("built", pages.length + 1, "pages ->", out);
