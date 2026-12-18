// The client kit's shared pieces: where things are, reading one client's file, and the facts every
// template and module needs worked out the same way (phone link, hours in words, the plan read from
// the catalog). Nothing here writes a file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { validate } from './schema.mjs';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const CLIENTS = path.join(ROOT, 'clients');
export const TEMPLATES = path.join(ROOT, 'templates');
export const MODULES = path.join(ROOT, 'modules');
export const DIST = path.join(ROOT, 'dist');
export const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/client-kit/client.schema.json'), 'utf8'));

// The studio's copy of every lead alert. Fixed here, never read from a client's file.
export const CC = 'hello@sunsteadstudio.com';
export const CREDIT_URL = 'https://sunsteadstudio.com';
export const CREDIT_TEXT = 'Site by Sunstead Studio';

export const TIERS = {
  lead_catch: { catalogKey: 'core', label: 'Lead Catch', prompt: null },
  front_desk: { catalogKey: 'front_desk', label: 'Front Desk', prompt: 8 },
  revenue_recovery: { catalogKey: 'revenue_recovery', label: 'Revenue Recovery', prompt: 9 },
};

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const slugify = (s) => String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const listSlugs = () => (fs.existsSync(CLIENTS) ? fs.readdirSync(CLIENTS).filter((d) => fs.existsSync(path.join(CLIENTS, d, 'client.json'))).sort() : []);

// A fact left empty is a fact not given. "" and [] are dropped before anything reads the file, so an
// empty optional fact hides its section and an empty required one is reported as missing, the same as
// if the line weren't there. Opening hours with no day filled in count as not given at all.
export function blanksOut(v) {
  if (Array.isArray(v)) return v.map(blanksOut).filter((x) => x !== undefined);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      const y = blanksOut(x);
      if (y === undefined || (typeof y === 'string' && !y.trim()) || (Array.isArray(y) && !y.length)) continue;
      if (y && typeof y === 'object' && !Array.isArray(y) && !Object.keys(y).length && k !== 'content') continue;
      o[k] = y;
    }
    if (o.hours && !Object.values(o.hours).some((d) => d && typeof d === 'object')) delete o.hours;
    return o;
  }
  return v;
}

// Reads clients/<slug>/client.json. Never throws for a bad file: the problems come back as a list.
export function readClient(slug) {
  const dir = path.join(CLIENTS, slug);
  const file = path.join(dir, 'client.json');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug || '')) return { slug, dir, file, client: null, errors: [{ path: 'slug', message: `"${slug}" is not a valid client name (lowercase letters, numbers and dashes)` }] };
  if (!fs.existsSync(file)) return { slug, dir, file, client: null, errors: [{ path: 'client.json', message: `not found at clients/${slug}/client.json. Start one with: npm run client:new ${slug} <hvac|roofing>` }] };
  let client;
  try { client = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    return { slug, dir, file, client: null, errors: [{ path: 'client.json', message: `is not valid JSON (${e.message})` }] };
  }
  client = blanksOut(client);
  const errors = validate(client, SCHEMA);
  if (client.slug && client.slug !== slug) errors.push({ path: 'slug', message: `says "${client.slug}" but the folder is "${slug}"` });
  return { slug, dir, file, client, errors };
}

export async function loadTemplate(name) {
  const file = path.join(TEMPLATES, name, 'template.mjs');
  if (!fs.existsSync(file)) return null;
  return import(pathToFileURL(file).href);
}

// A tier's module is "built" when modules/<tier>/index.mjs exists. Front Desk and Revenue Recovery are
// folders with a README until prompts 8 and 9.
export const tierBuilt = (tier) => fs.existsSync(path.join(MODULES, tier, 'index.mjs'));
export async function loadTier(tier) {
  return tierBuilt(tier) ? import(pathToFileURL(path.join(MODULES, tier, 'index.mjs')).href) : null;
}

// The plan's money facts, read from the one catalog file by tier. Nothing here is typed.
export function planFacts(tier) {
  const catalog = require(path.join(ROOT, 'netlify/lib/catalog.js'));
  const t = TIERS[tier];
  const p = catalog.PLANS[t.catalogKey];
  return {
    tier, catalog_key: t.catalogKey, name: p.name,
    monthly_price: catalog.dollars(p.cents), monthly_cents: p.cents,
    setup_fee: catalog.setupCents(t.catalogKey) ? catalog.dollars(catalog.setupCents(t.catalogKey)) : null,
    updates_per_month: catalog.SMALL_UPDATES_PER_MONTH,
    free_month: !!p.freeMonth,
  };
}

// ---- Hours ----
const DAYS = [['mon', 'Monday', 'Mon', 'Mo'], ['tue', 'Tuesday', 'Tue', 'Tu'], ['wed', 'Wednesday', 'Wed', 'We'], ['thu', 'Thursday', 'Thu', 'Th'],
  ['fri', 'Friday', 'Fri', 'Fr'], ['sat', 'Saturday', 'Sat', 'Sa'], ['sun', 'Sunday', 'Sun', 'Su']];
function clock(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  if (h === 12 && m === 0) return 'noon';
  if (h === 0 && m === 0) return 'midnight';
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}
// Runs of days with the same hours: [{ from, to, open, close }], closed days left out.
export function hourGroups(hours) {
  const groups = [];
  if (!hours) return groups;
  for (const [key, long, short, ld] of DAYS) {
    const d = hours[key];
    if (!d || d === 'closed') { groups.push(null); continue; }
    const last = groups[groups.length - 1];
    if (last && last.open === d.open && last.close === d.close) { last.to = { long, short }; last.ld.push(ld); } else groups.push({ from: { long, short }, to: { long, short }, open: d.open, close: d.close, ld: [ld] });
  }
  return groups.filter(Boolean);
}
// "Monday to Saturday, 7am to 7pm" (several runs are joined with full stops).
export const hoursLong = (hours) => hourGroups(hours).map((g) => `${g.from.long === g.to.long ? g.from.long : `${g.from.long} to ${g.to.long}`}, ${clock(g.open)} to ${clock(g.close)}`).join('. ');
// "Mon–Fri 7am–6pm, Sat 8am–noon"
export const hoursShort = (hours) => hourGroups(hours).map((g) => `${g.from.short === g.to.short ? g.from.short : `${g.from.short}–${g.to.short}`} ${clock(g.open)}–${clock(g.close)}`).join(', ');
export const hoursSpec = (hours) => hourGroups(hours).map((g) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: g.ld.map((d) => ({ Mo: 'Monday', Tu: 'Tuesday', We: 'Wednesday', Th: 'Thursday', Fr: 'Friday', Sa: 'Saturday', Su: 'Sunday' }[d])), opens: g.open, closes: g.close }));

// ---- Colour ----
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// A sentence that is really a list of towns: three or more place names joined by commas or "and".
export function looksLikeCityList(line) {
  const parts = String(line || '').replace(/[.]$/, '').split(/,|\band\b/).map((s) => s.trim()).filter(Boolean);
  const names = parts.filter((p) => /^(the )?([A-Z][A-Za-z’'.-]{2,})( [A-Z][A-Za-z’'.-]+){0,2}$/.test(p));
  return names.length >= 3 && names.length / parts.length >= 0.6;
}
