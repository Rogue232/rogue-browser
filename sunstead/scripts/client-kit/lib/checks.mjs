// The checker. Two halves:
//   inputChecks   reads the client's file: is it valid, is anything missing, can this tier be built.
//   outputChecks  reads the built pages: phone links, the form, GA4, Google markup, placeholder text,
//                 other clients' names, alt text, page weight, links, the footer.
// Every check returns { id, label, pass, detail: [plain sentences] }. Nothing here sends an email,
// opens a network connection or touches a live site: it reads files on disk and nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { CC, CREDIT_URL, CREDIT_TEXT, TIERS, tierBuilt, listSlugs, readClient, contrast, looksLikeCityList, hoursSpec } from './core.mjs';
import { sourceOf } from './photos.mjs';

const PAGE_LIMIT = 2.5 * 1024 * 1024;
const WEBSITE_PAGES = 6; // what a website build includes before extra pages

// Wording a client site never carries (owner's list). Checked in the client's file and in the pages.
export const BANNED = [
  [/\bADA[- ]compliant\b/i, '"ADA compliant"'],
  [/\bgenerate(s|d)? leads\b/i, '"generate leads"'],
  [/\bmore leads\b/i, '"more leads"'],
  [/\bevery quote request\b/i, '"every quote request"'],
  [/\bdiscount(s|ed)?\b|\b\d{1,3}% off\b|\bcoupon\b|\bpromo code\b/i, 'discount wording'],
  [/\btext (us|me|you)\b|\bwe(’|')?ll text\b|\bSMS\b|\btext message/i, 'a texting claim'],
  [/\bAI (receptionist|front desk|assistant) (answers|is answering|picks up)\b|\bcalls answered by (our )?AI\b/i, 'a claim that Front Desk is running'],
  [/\bautomatic follow[- ]ups? (go|are sent|run)\b|\bwe win back\b/i, 'a claim that Revenue Recovery is running'],
  [/lorem ipsum/i, '"Lorem ipsum"'],
  [/your business here|business name here/i, '"Your Business Here"'],
];
// Marks of made-up or unfinished text. Fine in a preview of a sample; never in a live build.
const SAMPLE_MARKS = [
  [/\bSAMPLE\b/, 'the word SAMPLE'],
  [/\bexample\.(com|org|net)\b|[a-z0-9-]+\.example\b/i, 'an example address'],
  [/\(555\) |\+1555|555-01\d\d/, 'a 555 phone number'],
  [/\bTODO\b|\bTBD\b|\bPLACEHOLDER\b/i, 'a TODO or placeholder'],
  [/G-SAMPLE/, 'a sample GA4 tag'],
];

const result = (id, label, problems) => ({ id, label, pass: problems.length === 0, detail: problems });
const strings = (v, at = '', out = []) => {
  if (typeof v === 'string') out.push([at, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${at}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, at ? `${at}.${k}` : k, out);
  return out;
};
const get = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
const filled = (v) => !(v == null || v === '' || (Array.isArray(v) && v.length === 0));

// What a build needs from the file. `live` adds what only the real site needs.
const NEEDS_LIVE = [
  ['business.legal_name', 'the business’s legal name'],
  ['business.owner_first_name', 'the owner’s first name'],
  ['business.zip', 'the ZIP code'],
  ['business.service_area_line', 'one honest sentence about where they work'],
  ['business.hours', 'opening hours for each day'],
  ['lead_alerts.alert_emails', 'at least one email address for lead alerts'],
  ['google.gbp_url', 'the Google Business Profile link'],
  ['google.categories', 'the Google Business Profile categories'],
  ['google.ga4_measurement_id', 'the client’s own GA4 tag (G-…)'],
  ['domain.name', 'the domain name'],
  ['domain.registrar', 'where the domain is registered'],
  ['domain.owned_by_client', 'confirmation the domain is in the client’s name (must be true)'],
  ['plan.start_date', 'the plan start date'],
  ['brand.signature_move', 'the signature move: one sentence on the design detail that is theirs alone'],
];

export function inputChecks({ slug, client, errors, T }) {
  const out = [];
  const todo = { blocking: [], beforeLive: [] };
  out.push(result('schema', 'client.json is valid', errors.map((e) => `${e.path} ${e.message}`)));
  if (!client || errors.length) {
    todo.blocking.push(...errors.map((e) => `${e.path} ${e.message}`));
    out.push(result('todo', 'Nothing left to fill in', ['Fix client.json first (see above).']));
    return { results: out, todo };
  }
  const live = client.stage === 'live';
  const tier = TIERS[client.tier];

  // Tier
  const tierProblems = [];
  if (!tierBuilt(client.tier)) tierProblems.push(`${tier.label} module not built yet (prompt ${tier.prompt})`);
  for (const [key, label, prompt] of [['front_desk', 'Front Desk', 8], ['revenue_recovery', 'Revenue Recovery', 9]]) {
    if (client[key] && client[key].enabled) tierProblems.push(`${key}.enabled is true, but the ${label} module is not built yet (prompt ${prompt}). Set it to false.`);
  }
  out.push(result('tier', `Tier "${client.tier}" can be built`, tierProblems));

  // Missing facts
  const missing = [];
  const later = [];
  const copy = client.copy || {};
  for (const key of T.meta.copy.required) if (!filled(copy[key])) missing.push(`copy.${key} is missing (the ${T.meta.label} template shows it on the page)`);
  const tokens = ['name', 'city', 'state', 'phone', 'area', 'owner', 'year'];
  for (const [at, s] of strings({ copy, services: client.services, emergency_line: client.emergency_line, content: client.content })) {
    for (const m of s.matchAll(/\{([a-z_]+)\}/g)) if (!tokens.includes(m[1])) missing.push(`${at} uses {${m[1]}}, which the kit doesn’t know. Known: ${tokens.map((t) => `{${t}}`).join(' ')}`);
    if (/\{year\}/.test(s) && !client.business.year_founded) missing.push(`${at} uses {year}, but business.year_founded is empty`);
    if (/\{owner\}/.test(s) && !client.business.owner_first_name) missing.push(`${at} uses {owner}, but business.owner_first_name is empty`);
  }
  const fields = (client.lead_alerts && client.lead_alerts.form_fields) || null;
  if (fields) {
    for (const f of fields) if (!T.meta.formFields.includes(f)) missing.push(`lead_alerts.form_fields has "${f}", which the ${T.meta.label} template has no field for. It offers: ${T.meta.formFields.join(', ')}`);
    if (!fields.includes('name')) missing.push('lead_alerts.form_fields must include name');
    if (!fields.includes('phone') && !fields.includes('email')) missing.push('lead_alerts.form_fields must include phone or email, so the owner can reach the customer');
  }
  if (client.emergency_service && !client.emergency_line) later.push('emergency_line: emergency_service is on, so say in one sentence what a caller can expect');
  if (client.build === 'one_pager' && client.services.some((s) => s.page)) missing.push('A one-pager has no service pages: set "page": false on every service, or change build to "website"');
  for (const [p, words] of NEEDS_LIVE) if (!filled(get(client, p))) later.push(`${p}: ${words}`);
  if (!client.business.service_area_business && !(client.business.address && client.business.address.street)) later.push('business.address.street: the street address (or set business.service_area_business to true if customers never come to them)');
  const standIns = ((client.proof && client.proof.photos) || []).filter((p) => /^(approved|standin):/.test(p.file)).length;
  if (standIns) later.push(`proof.photos: ${standIns} stand-in image${standIns === 1 ? '' : 's'} to replace with the client’s own photos (photos/<file>)`);
  if (!copy.confirmed) later.push('copy.confirmed: read the wording under "copy" with the client, then set it to true');
  if (client.google && client.google.search_console_verified === false) later.push('google.search_console_verified: verify the site in Search Console after launch, then set it to true (does not block the build)');
  if (live) {
    const soft = later.filter((l) => l.startsWith('google.search_console_verified'));
    missing.push(...later.filter((l) => !soft.includes(l)));
    if (client.sample) missing.push('This is SAMPLE data ("sample": true). A sample can never go live.');
    if (client.preview && client.preview.bar_token) missing.push('preview.bar_token is still set. Take it out: a live site carries no Approve bar.');
  } else todo.beforeLive.push(...later);
  todo.blocking.push(...missing);
  out.push(result('todo', 'Nothing left to fill in', missing));

  // Service area: one honest sentence, never a list of towns
  const area = client.business.service_area_line;
  out.push(result('area', 'Service area is a sentence, not a list of towns', area && looksLikeCityList(area) ? [`business.service_area_line reads as a list of towns ("${area}"). Write one honest sentence instead.`] : []));

  // Wording
  const words = [];
  for (const [at, s] of strings(client)) for (const [re, name] of BANNED) if (re.test(s)) words.push(`${at} has ${name}`);
  out.push(result('wording', 'No banned wording in client.json', words));

  // Colours
  const pal = client.brand && client.brand.palette;
  const colour = [];
  if (pal) {
    if (contrast(pal[0], pal[2]) < 7) colour.push(`brand.palette: dark text ${pal[0]} on background ${pal[2]} is ${contrast(pal[0], pal[2]).toFixed(1)}:1. It needs at least 7:1.`);
    if (contrast(pal[1], pal[2]) < 4.5) colour.push(`brand.palette: accent ${pal[1]} on background ${pal[2]} is ${contrast(pal[1], pal[2]).toFixed(1)}:1. It needs at least 4.5:1.`);
    if (contrast(pal[4], pal[2]) < 4.5) colour.push(`brand.palette: muted text ${pal[4]} on background ${pal[2]} is ${contrast(pal[4], pal[2]).toFixed(1)}:1. It needs at least 4.5:1.`);
    if (contrast(pal[0], pal[3]) < 7) colour.push(`brand.palette: dark text ${pal[0]} on surface ${pal[3]} is ${contrast(pal[0], pal[3]).toFixed(1)}:1. It needs at least 7:1.`);
  }
  out.push(result('palette', 'Palette is readable', colour));

  // Each client is its own: no shared hero photo, no shared signature move
  const own = [];
  const warn = [];
  const hero = ((client.proof && client.proof.photos) || []).find((p) => p.slot === 'hero');
  for (const other of listSlugs().filter((s) => s !== slug)) {
    const o = readClient(other).client;
    if (!o) continue;
    const oh = ((o.proof && o.proof.photos) || []).find((p) => p.slot === 'hero');
    if (hero && oh && hero.file === oh.file && !hero.file.startsWith('photos/')) (live ? own : warn).push(`The hero photo (${hero.file}) is also ${other}’s hero. No two clients share a hero photo.`);
    const a = client.brand && client.brand.signature_move; const b = o.brand && o.brand.signature_move;
    if (a && b && a.trim().toLowerCase() === b.trim().toLowerCase()) own.push(`brand.signature_move is the same sentence as ${other}’s. Each client gets their own.`);
  }
  out.push({ ...result('own', 'Hero photo and signature move are this client’s alone', own), warn });

  return { results: out, todo };
}

// ---------- Output ----------
const read = (f) => fs.readFileSync(f, 'utf8');
const textOf = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ');
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? m[1] : null; };
const tags = (html, name) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) || [];
const fileFor = (out, href) => {
  const clean = href.split('#')[0].split('?')[0];
  if (clean.endsWith('/')) return path.join(out, clean, 'index.html');
  return path.join(out, clean);
};

export function outputChecks({ out, client, slug, built, T }) {
  const res = [];
  const live = client.stage === 'live';
  const b = client.business;
  const pages = built.pages.map((p) => ({ ...p, file: p.path === '/404.html' ? path.join(out, '404.html') : path.join(out, p.path, 'index.html') })).map((p) => ({ ...p, html: read(p.file) }));
  const each = (fn) => { const problems = []; for (const p of pages) fn(p, (m) => problems.push(`${p.path} ${m}`)); return problems; };

  // Phone
  res.push(result('phone', 'Every phone link is the client’s number', each((p, bad) => {
    const tels = [...p.html.matchAll(/href="tel:([^"]*)"/g)].map((m) => m[1]);
    if (!tels.length) bad('has no tap-to-call link');
    for (const t of tels) if (t !== b.phone.e164) bad(`links to ${t.replace(/\d(?=\d{2})/g, 'x')}, not the number in client.json`);
    for (const m of textOf(p.html).matchAll(/\(\d{3}\) \d{3}-\d{4}|\b\d{3}[.-]\d{3}[.-]\d{4}\b/g)) if (m[0] !== b.phone.display) bad('shows a phone number that is not the one in client.json');
  })));

  // Form
  const formProblems = [];
  // The quote form is the one form that sends anything. A template may also carry a helper form that
  // only hands its answers to the quote page (the roofing ZIP start): it must use GET and point at a
  // page of this site, so nothing typed into it can go anywhere else.
  const want = `${slug}-quote`;
  const isQuote = (f) => attr(f, 'data-netlify') !== null || attr(f, 'name') !== null || (attr(f, 'method') || '').toUpperCase() === 'POST';
  const bodyOf = (html, f) => { const at = html.indexOf(f); return html.slice(at, html.indexOf('</form>', at)); };
  const labelled = (body, c) => {
    const id = attr(c, 'id');
    if (id && new RegExp(`<label[^>]*\\bfor="${id}"`).test(body)) return true;
    // A control inside its own <label> (a radio tile, a switch) is labelled by it.
    const at = body.indexOf(c);
    const open = body.lastIndexOf('<label', at);
    return open !== -1 && body.indexOf('</label>', open) > at;
  };
  let quoteForms = 0;
  for (const p of pages) {
    for (const f of tags(p.html, 'form')) {
      const body = bodyOf(p.html, f);
      const hp = attr(f, 'netlify-honeypot');
      const controls = [...tags(body, 'input'), ...tags(body, 'select'), ...tags(body, 'textarea')].filter((t) => attr(t, 'type') !== 'hidden' && attr(t, 'name') !== hp);
      for (const c of controls) if (!labelled(body, c)) formProblems.push(`${p.path} field "${attr(c, 'name')}" has no label`);
      if (!isQuote(f)) {
        const to = attr(f, 'action');
        if (!to || !to.startsWith('/') || !fs.existsSync(fileFor(out, to))) formProblems.push(`${p.path} has a second form that goes to ${to}, which is not a page of this site`);
        continue;
      }
      quoteForms += 1;
      if (attr(f, 'name') !== want) formProblems.push(`${p.path} form name is "${attr(f, 'name')}", it must be "${want}"`);
      if ((attr(f, 'method') || '').toUpperCase() !== 'POST') formProblems.push(`${p.path} form does not POST`);
      if (attr(f, 'data-netlify') !== 'true') formProblems.push(`${p.path} form is missing data-netlify (Netlify would not collect it)`);
      if (!new RegExp(`<input type="hidden" name="form-name" value="${want}">`).test(body)) formProblems.push(`${p.path} form is missing its hidden form-name field`);
      const action = attr(f, 'action');
      if (!action || !fs.existsSync(fileFor(out, action))) formProblems.push(`${p.path} form posts to ${action}, which is not a page`);
      const hpTag = hp && tags(body, 'input').find((t) => attr(t, 'name') === hp);
      if (!hpTag) formProblems.push(`${p.path} form has no honeypot field`);
      else if (!new RegExp(`<div hidden aria-hidden="true">\\s*${hpTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(body)) formProblems.push(`${p.path} honeypot is not hidden from people and screen readers`);
      const names = controls.map((c) => attr(c, 'name'));
      if (!names.includes('name')) formProblems.push(`${p.path} form has no name field`);
      if (!names.includes('phone') && !names.includes('email')) formProblems.push(`${p.path} form has no phone or email field`);
      if (!/class="[^"]*\bform-consent\b[^"]*"[^>]*>[^<]*<a href="\/privacy\/"/.test(body)) formProblems.push(`${p.path} form has no consent line linking the privacy page`);
    }
  }
  if (quoteForms !== 1) formProblems.push(`Expected one quote form on the site, found ${quoteForms}`);
  res.push(result('form', `Quote form is named "${want}" and posts`, formProblems));

  // Alerts
  const alerts = [];
  const emails = (client.lead_alerts && client.lead_alerts.alert_emails) || [];
  if (live && !emails.length) alerts.push('lead_alerts.alert_emails is empty: nobody would get the lead');
  if (client.lead_alerts && 'cc' in client.lead_alerts && client.lead_alerts.cc !== CC) alerts.push(`lead_alerts.cc must be ${CC}`);
  if (built.cc !== CC) alerts.push(`The studio copy is not ${CC}`);
  if (live && emails.some((e) => e.toLowerCase() === CC)) alerts.push(`${CC} is listed as the owner’s alert address. It is already copied on every alert: put the owner’s own address there.`);
  if (!live && built.alerts.to.join() !== CC) alerts.push('A preview must send requests to the studio inbox only');
  res.push(result('alerts', live ? `Alert goes to ${emails.length} owner address${emails.length === 1 ? '' : 'es'}, ${CC} copied` : `Preview: requests go to ${CC} only`, alerts));

  // GA4
  const ga = client.google && client.google.ga4_measurement_id;
  res.push(result('ga4', live ? 'GA4 tag is on every page' : 'No GA4 tag on a preview', each((p, bad) => {
    const ids = [...new Set(p.html.match(/\bG-[A-Z0-9]{6,14}\b/g) || [])];
    if (live) {
      if (!ids.includes(ga)) bad('has no GA4 tag');
      for (const id of ids) if (id !== ga) bad(`carries another GA4 tag (${id})`);
      if (ids.includes(ga) && !p.html.includes(`gtag('config','${ga}')`)) bad('has the tag ID but no config call');
    } else if (ids.length || /googletagmanager|gtag\(/.test(p.html)) bad('carries a Google tag (a preview must have none)');
  })));

  // JSON-LD
  const ld = [];
  const home = pages.find((p) => p.path === '/');
  const m = home && home.html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  if (!m) ld.push('The home page has no LocalBusiness markup');
  else {
    let d = null;
    try { d = JSON.parse(m[1]); } catch { ld.push('The markup is not valid JSON'); }
    if (d) {
      const eq = (label, a, e) => { if (JSON.stringify(a) !== JSON.stringify(e)) ld.push(`${label} is ${JSON.stringify(a)}, client.json says ${JSON.stringify(e)}`); };
      eq('@type', d['@type'], T.meta.schemaType);
      eq('name', d.name, b.display_name);
      eq('telephone', d.telephone, b.phone.e164);
      eq('city', d.address && d.address.addressLocality, b.city);
      eq('state', d.address && d.address.addressRegion, b.state);
      eq('ZIP', d.address && d.address.postalCode, b.zip);
      const street = !b.service_area_business && b.address && b.address.street ? b.address.street : undefined;
      eq('street address', d.address && d.address.streetAddress, street);
      eq('opening hours', d.openingHoursSpecification, hoursSpec(b.hours).length ? hoursSpec(b.hours) : undefined);
      eq('Google profile link', d.sameAs, client.google && client.google.gbp_url ? [client.google.gbp_url] : undefined);
      eq('email', d.email, b.email_public);
      if (live) eq('url', d.url, `https://${client.domain.name}/`);
      if (d.aggregateRating || d.review) ld.push('The markup carries a rating or reviews. A business may not mark up its own.');
    }
  }
  res.push(result('jsonld', 'Google markup matches client.json', ld));

  // Search engines
  res.push(result('index', live ? 'Search engines may index it, sitemap in place' : 'Preview is hidden from search engines', (() => {
    const problems = each((p, bad) => {
      const noindex = /<meta name="robots" content="noindex, nofollow">/.test(p.html);
      if (live && noindex) bad('says noindex');
      if (!live && !noindex) bad('is missing noindex');
      if (live && p.index !== false && !p.html.includes(`<link rel="canonical" href="https://${client.domain.name}${p.path}">`)) bad('has no canonical link');
    });
    const robots = read(path.join(out, 'robots.txt'));
    if (live && (!/Allow: \//.test(robots) || !robots.includes(`https://${client.domain.name}/sitemap.xml`))) problems.push('robots.txt does not allow the site or name the sitemap');
    if (!live && !/Disallow: \/\s*$/m.test(robots)) problems.push('robots.txt does not disallow everything');
    const sm = path.join(out, 'sitemap.xml');
    if (live) {
      if (!fs.existsSync(sm)) problems.push('sitemap.xml is missing');
      else for (const p of pages.filter((x) => x.index !== false)) if (!read(sm).includes(`<loc>https://${client.domain.name}${p.path}</loc>`)) problems.push(`sitemap.xml is missing ${p.path}`);
    } else if (fs.existsSync(sm)) problems.push('A preview has a sitemap.xml');
    return problems;
  })()));

  // Titles and headings
  res.push(result('titles', 'Home title is "<main service> in <city> | <name>", one H1 a page', each((p, bad) => {
    const h1 = (p.html.match(/<h1\b/g) || []).length;
    if (h1 !== 1) bad(`has ${h1} H1 headings`);
    const title = (p.html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
    if (!title.trim()) bad('has no title');
    if (p.path === '/' && title.replace(/&amp;/g, '&') !== `${b.main_service} in ${b.city} | ${b.display_name}`) bad(`title is "${title.replace(/&amp;/g, '&')}"`);
  })));

  // Placeholder, sample and banned text
  res.push(result('placeholder', live ? 'No placeholder or sample text' : 'No placeholder text (sample data is allowed in a preview)', each((p, bad) => {
    const t = textOf(p.html);
    for (const mm of new Set((t.match(/\{\{?[A-Za-z_ ]+\}?\}/g) || []))) bad(`shows an unfilled token: ${mm}`);
    for (const [re, name] of BANNED) if (re.test(t)) bad(`has ${name}`);
    if (live) for (const [re, name] of SAMPLE_MARKS) if (re.test(p.html)) bad(`has ${name}`);
    if (/\bundefined\b|\bnull\b|\[object Object\]|\bNaN\b/.test(t)) bad('shows a blank value (undefined, null or NaN)');
  })));

  // Other clients and the templates' own stand-in businesses
  const foreign = [];
  const mine = [b.display_name, b.legal_name || '', slug].join(' ').toLowerCase();
  const needles = [];
  for (const other of listSlugs().filter((s) => s !== slug)) {
    const o = readClient(other).client;
    needles.push([other, `the slug "${other}"`]);
    if (!o || !o.business) continue;
    const ob = o.business;
    if (ob.display_name) needles.push([ob.display_name, `${other}’s name`]);
    if (ob.legal_name) needles.push([ob.legal_name, `${other}’s legal name`]);
    if (ob.phone && ob.phone.e164 && ob.phone.e164 !== b.phone.e164) needles.push([ob.phone.e164, `${other}’s phone number`], [ob.phone.display, `${other}’s phone number`]);
    if (o.domain && o.domain.name && !(client.domain && client.domain.name === o.domain.name)) needles.push([o.domain.name, `${other}’s domain`]);
    if (o.google && o.google.ga4_measurement_id && o.google.ga4_measurement_id !== ga) needles.push([o.google.ga4_measurement_id, `${other}’s GA4 tag`]);
  }
  for (const p of pages) {
    const lower = p.html.toLowerCase();
    for (const [needle, what] of needles) {
      const n = String(needle).toLowerCase();
      if (n.length < 4 || mine.includes(n)) continue;
      if (lower.includes(n)) foreign.push(`${p.path} has ${what}`);
    }
    // Exact spelling only: "ridgeline" is also a roofer's everyday word.
    for (const w of FOREIGN_BRANDS) if (p.html.includes(w) && !`${b.display_name} ${b.legal_name || ''}`.toLowerCase().includes(w.split(' ')[0].toLowerCase())) foreign.push(`${p.path} has another business’s name (${w})`);
    if (/Carone|Lincoln Welding|lincolnfabfl|caronecare/i.test(p.html)) foreign.push(`${p.path} names another Sunstead client`);
  }
  res.push(result('foreign', 'No other client’s name or branding anywhere', [...new Set(foreign)]));

  // Images
  res.push(result('alt', 'Every image has alt text', each((p, bad) => {
    for (const t of tags(p.html, 'img')) { const a = attr(t, 'alt'); if (a == null || a.trim().length < 3) bad(`has an image without alt text (${attr(t, 'src')})`); }
  })));

  // Photos: a live site carries the client's own photos only
  const photoProblems = [];
  const ph = built.photoReport;
  if (ph.error) photoProblems.push(ph.error);
  for (const f of ph.missing) photoProblems.push(`${f} is listed in proof.photos but the file is not there${f.startsWith('photos/') ? ` (clients/${slug}/${f})` : ''}`);
  for (const s of ph.unknownSlots) photoProblems.push(`Photo slot ${s} is not one this template has. It has: ${(T.meta.slotsFor ? T.meta.slotsFor(client) : T.meta.slots).join(', ')}`);
  if (live) for (const f of ph.standIns) photoProblems.push(`${f} is a stand-in image. A live site shows the client’s own photos only.`);
  for (const p of (client.proof && client.proof.photos) || []) {
    if (p.file.startsWith('photos/')) continue;
    const src = sourceOf(p.file, '', path.join(built.root, 'templates', client.template));
    if (src.kind === 'unknown') photoProblems.push(`${p.file} is not from an allowed folder`);
  }
  res.push({ ...result('photos', live ? 'Photos are the client’s own' : 'Photos are in place (stand-ins come from the approved folders only)', photoProblems),
    warn: [...ph.unslotted.map((f) => `${f} has no "slot", so no page shows it`), ...(!live && ph.standIns.length ? [`${ph.standIns.length} stand-in image${ph.standIns.length === 1 ? '' : 's'}: fine for a preview, replaced before live`] : [])] });

  // Weight
  const size = (f) => (fs.existsSync(f) ? fs.statSync(f).size : 0);
  const shared = ['assets/site.css', 'assets/site.js', 'assets/kit.js'].reduce((n, f) => n + size(path.join(out, f)), 0) + T.meta.fonts.reduce((n, f) => n + size(path.join(out, 'assets/fonts', f)), 0);
  let heaviest = 0;
  const weight = each((p, bad) => {
    const imgs = [...new Set(tags(p.html, 'img').map((t) => attr(t, 'src')).filter((s) => s && s.startsWith('/')))];
    const total = Buffer.byteLength(p.html) + shared + imgs.reduce((n, s) => n + size(path.join(out, s)), 0);
    heaviest = Math.max(heaviest, total);
    if (total > PAGE_LIMIT) bad(`weighs ${(total / 1048576).toFixed(2)} MB (limit 2.5 MB)`);
  });
  res.push(result('weight', `Every page is under 2.5 MB (heaviest ${(heaviest / 1048576).toFixed(2)} MB)`, weight));

  // Links
  res.push(result('links', 'Every internal link and file resolves', each((p, bad) => {
    const refs = [...p.html.matchAll(/\s(?:href|src)="(\/[^"]*)"/g)].map((x) => x[1]);
    for (const r of new Set(refs)) {
      const f = fileFor(out, r);
      if (!fs.existsSync(f)) { bad(`links to ${r}, which does not exist`); continue; }
      const hash = r.split('#')[1];
      if (hash && f.endsWith('.html') && !new RegExp(`\\sid="${hash}"`).test(read(f))) bad(`links to ${r}, but that page has no "${hash}" section`);
    }
    for (const h of new Set([...p.html.matchAll(/\shref="#([^"]+)"/g)].map((x) => x[1]))) if (!new RegExp(`\\sid="${h}"`).test(p.html)) bad(`links to #${h}, which is not on the page`);
  })));

  // Footer
  res.push(result('footer', `Footer: "${CREDIT_TEXT}" link, no list of towns`, each((p, bad) => {
    const foot = (p.html.match(/<footer\b[\s\S]*?<\/footer>/) || [''])[0];
    if (!foot) { bad('has no footer'); return; }
    if (!new RegExp(`<a href="${CREDIT_URL}"[^>]*>${CREDIT_TEXT}</a>`).test(foot)) bad('is missing the Sunstead credit link');
    if (!/href="\/privacy\/"/.test(foot)) bad('footer has no privacy link');
    const blocks = [...foot.matchAll(/<(p|ul)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((x) => (x[1] === 'ul' ? [...x[2].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((l) => textOf(l[1]).trim()) : [textOf(x[2]).trim()]));
    for (const items of blocks) {
      if (items.length >= 4 && items.every((i) => /^[A-Z][A-Za-z’'. -]{2,24}$/.test(i)) && !items.some((i) => /^(Home|Services|Reviews|Contact|Privacy|Service Area|Recent roofs|Storm help|Get a quote)$/.test(i))) bad('footer lists towns one by one');
      if (items.length === 1 && looksLikeCityList(items[0]) && items[0] !== `${b.display_name}, ${b.city}, ${b.state}`) bad(`footer reads as a list of towns ("${items[0].slice(0, 60)}")`);
    }
  })));

  // Extra pages
  const content = pages.filter((p) => !['privacy', 'thanks', 'notfound'].includes(p.id)).length;
  const allowed = client.build === 'one_pager' ? 1 : WEBSITE_PAGES + client.extra_pages;
  res.push(result('pages', `Page count fits the build (${content} of ${allowed})`, content > allowed ? [`This ${client.build === 'one_pager' ? 'one-pager' : 'website'} has ${content} pages; the build covers ${allowed}. Raise extra_pages to ${content - WEBSITE_PAGES} (extra pages are billed) or drop a service page.`] : []));

  return res;
}

// Names of the stand-in businesses the templates were designed with, and Sunstead's other templates.
// One of these on a client's site means template text leaked through.
const FOREIGN_BRANDS = ['NorthPeak', 'Northpeak', 'Ridgeline Roofing', 'Copper Line Plumbing', 'Torque Co', 'Slab Season', 'Hartwell', 'Fairway Lawn', 'Ironhouse', 'Lumiere', 'Pampered Pup', 'Blackline Tattoo'];
