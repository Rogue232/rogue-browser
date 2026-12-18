// Turns one client's file into a folder of pages. The template draws; the tier module supplies the
// working parts; this file holds what is the same for every client: the page head, the file layout,
// and the order things are written in.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, TEMPLATES, CC, esc, slugify, hoursLong, hoursShort, planFacts } from './core.mjs';
import { preparePhotos } from './photos.mjs';

const TOKEN = /\{([a-z_]+)\}/g;

export function makeSite({ client, slug, template, tier }) {
  const b = client.business;
  const isLive = client.stage === 'live';
  const tokens = {
    name: b.display_name, city: b.city, state: b.state, phone: b.phone.display,
    area: b.service_area_line || `${b.city}, ${b.state}`, owner: b.owner_first_name || '',
    year: b.year_founded ? String(b.year_founded) : '',
  };
  const fill = (s) => String(s ?? '').replace(TOKEN, (m, k) => (k in tokens ? tokens[k] : m));
  const copy = client.copy || {};
  const services = client.services.map((s) => ({ ...s, slug: slugify(s.name), one_line: fill(s.one_line), form_label: s.form_label || s.name }));
  const site = {
    client, slug, template, tier,
    stage: client.stage, isLive, sample: !!client.sample,
    onePager: client.build === 'one_pager',
    b, name: b.display_name,
    phone: { display: b.phone.display, href: `tel:${b.phone.e164}` },
    email: b.email_public || null,
    hoursLong: hoursLong(b.hours), hoursShort: hoursShort(b.hours),
    origin: isLive && client.domain && client.domain.name ? `https://${client.domain.name}` : '',
    services,
    emergency: client.emergency_service ? { line: fill(client.emergency_line || '') } : null,
    content: client.content || {},
    plan: planFacts(client.tier),
    year: new Date().getFullYear(),
    tokens, fill,
    // Copy in the client's file, tokens filled. raw() for text a template escapes itself.
    raw: (key) => (typeof copy[key] === 'string' ? fill(copy[key]) : ''),
    t: (key) => esc(typeof copy[key] === 'string' ? fill(copy[key]) : ''),
    // For running text only (a paragraph, a list item): the same, with the phone number as a link, so
    // a number written into the wording can be tapped like every other number on the site.
    html: (text) => esc(fill(text)).split(esc(b.phone.display)).join(`<a class="copy-tel" href="tel:${b.phone.e164}" data-area="copy">${esc(b.phone.display)}</a>`),
    th: (key) => (typeof copy[key] === 'string' ? site.html(copy[key]) : ''),
    has: (key) => typeof copy[key] === 'string' && copy[key].trim() !== '',
    list: (key) => (Array.isArray(copy[key]) ? copy[key] : []),
    photos: {}, heroImage: null,
    photo(slot) { return this.photos[slot] || null; },
    formFields: (client.lead_alerts && client.lead_alerts.form_fields) || tier.DEFAULT_FIELDS,
  };
  return site;
}

// <img> for a prepared photo. Every image carries its size (no layout shift) and its alt text.
export function img(p, { sizes = '100vw', eager = false, cls = '', id = '' } = {}) {
  if (!p) return '';
  // A smaller copy is offered where one was made, so a phone doesn't download the desktop's file.
  const set = p.small ? ` srcset="${p.small.src} ${p.small.width}w, ${p.src} ${p.width}w" sizes="${sizes}"` : '';
  return `<img${id ? ` id="${id}"` : ''}${cls ? ` class="${cls}"` : ''} src="${p.src}"${set} width="${p.width}" height="${p.height}" alt="${esc(p.alt)}"${p.focus ? ` style="object-position:${p.focus}"` : ''} ${eager ? 'fetchpriority="high" decoding="async"' : 'loading="lazy" decoding="async"'}>`;
}

function head(site, page, T, M) {
  const meta = T.meta;
  const title = esc(page.title);
  const desc = esc(page.description || '');
  const palette = site.client.brand && site.client.brand.palette;
  const og = site.heroImage && site.origin ? `\n<meta property="og:image" content="${site.origin}${site.heroImage}">` : '';
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
${desc ? `<meta name="description" content="${desc}">` : ''}
<meta name="theme-color" content="${(palette && palette[2]) || meta.palette[2]}">
${M.robotsMeta(site)}${site.isLive && page.index !== false ? `<link rel="canonical" href="${site.origin}${page.path}">` : ''}
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
${desc ? `<meta property="og:description" content="${desc}">` : ''}${og}
<link rel="icon" href="${meta.icon(palette || meta.palette)}">
${meta.fonts.map((f) => `<link rel="preload" href="/assets/fonts/${f}" as="font" type="font/woff2" crossorigin>`).join('\n')}
<link rel="stylesheet" href="/assets/site.css">${palette ? `\n<style>${meta.paletteCss(palette)}</style>` : ''}
${page.jsonld ? M.jsonLd(site, meta.schemaType) : ''}
${M.ga4Head(site)}`.replace(/\n{2,}/g, '\n');
}

export function renderPage(site, page, T, M) {
  const chrome = T.chrome(site, page);
  const attrs = [`lang="en"`, `data-kit-form="${M.formName(site)}"`, `data-stage="${site.stage}"`, `data-kit-phone="${esc(site.phone.display)}"`, `data-kit-tel="${site.phone.href}"`, page.id === 'thanks' ? 'data-kit-thanks' : '', chrome.htmlAttrs || ''].filter(Boolean).join(' ');
  return `<!DOCTYPE html>
<html ${attrs}>
<head>
${head(site, page, T, M)}
</head>
<body>
${chrome.before}
<main id="main" tabindex="-1">
${page.main}
</main>
${chrome.after}
${M.previewBanner(site)}
<script src="/assets/site.js" defer></script>
${M.scripts(site)}
</body>
</html>
`;
}

const write = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); };
const pageFile = (out, p) => path.join(out, p === '/404.html' ? '404.html' : path.join(p, 'index.html'));

// Writes the whole site into `out` (emptied first). Returns what was written, for the checker and the report.
export async function buildSite({ client, slug, dir, out, T, M }) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const site = makeSite({ client, slug, template: client.template, tier: M });
  const tdir = path.join(TEMPLATES, client.template);

  const photoReport = preparePhotos({ site, clientDir: dir, templateDir: tdir, out, slots: T.meta.slotsFor ? T.meta.slotsFor(client) : T.meta.slots });
  const pages = T.pages(site, M);

  for (const p of pages) write(pageFile(out, p.path), renderPage(site, p, T, M));

  // Styles: the template's own, then what every Lead Catch site adds.
  write(path.join(out, 'assets/site.css'), `${fs.readFileSync(path.join(tdir, 'styles.css'), 'utf8')}\n${fs.readFileSync(M.KIT_CSS, 'utf8')}`);
  write(path.join(out, 'assets/site.js'), fs.readFileSync(path.join(tdir, 'script.js'), 'utf8'));
  write(path.join(out, 'assets/kit.js'), fs.readFileSync(M.KIT_JS, 'utf8'));
  for (const f of fs.readdirSync(path.join(tdir, 'fonts'))) fs.copyFileSync(path.join(tdir, 'fonts', f), (fs.mkdirSync(path.join(out, 'assets/fonts'), { recursive: true }), path.join(out, 'assets/fonts', f)));

  write(path.join(out, 'robots.txt'), M.robotsTxt(site));
  const sm = M.sitemap(site, pages);
  if (sm) write(path.join(out, 'sitemap.xml'), sm);
  write(path.join(out, '_headers'), M.headers(site));

  return { site, pages, photoReport, alerts: M.alertPlan(site), cc: CC, root: ROOT };
}
