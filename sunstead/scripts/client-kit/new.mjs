// npm run client:new <slug> <hvac|roofing> [one_pager|website]
// Starts a client folder: client.json with the trade's starting wording and every fact left empty,
// photos/ for their pictures, and changes.md, the dated log. It never overwrites a folder that exists.
// The empty facts are the point: `npm run client:check <slug>` then lists exactly what is missing.
import fs from 'node:fs';
import path from 'node:path';
import { CLIENTS, TEMPLATES, CC } from './lib/core.mjs';
import { logChange } from './lib/changes.mjs';

const [, , slug, template, build = 'website'] = process.argv;
const trades = fs.readdirSync(TEMPLATES).filter((d) => fs.existsSync(path.join(TEMPLATES, d, 'starter.json')));
const stop = (m) => { console.log(m); process.exit(1); };

if (!slug || !template) stop(`Usage: npm run client:new <slug> <${trades.join('|')}> [one_pager|website]\nExample: npm run client:new smith-heating hvac`);
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 40) stop(`"${slug}" won’t work as a client name. Use lowercase letters, numbers and dashes, like smith-heating.`);
if (!trades.includes(template)) stop(`There is no "${template}" template. Templates: ${trades.join(', ')}.`);
if (!['one_pager', 'website'].includes(build)) stop(`Build is one_pager or website, not "${build}".`);
const dir = path.join(CLIENTS, slug);
if (fs.existsSync(dir)) stop(`clients/${slug}/ already exists. Nothing was changed.`);

const starter = JSON.parse(fs.readFileSync(path.join(TEMPLATES, template, 'starter.json'), 'utf8'));
const day = { open: '', close: '' };
const client = {
  $schema: '../../scripts/client-kit/client.schema.json',
  slug,
  stage: 'preview',
  tier: 'lead_catch',
  template,
  build,
  extra_pages: 0,
  business: {
    legal_name: '', display_name: '', owner_first_name: '',
    main_service: starter.main_service,
    phone: { display: '', e164: '' },
    email_public: '',
    service_area_business: true,
    address: { street: '' },
    city: '', state: '', zip: '',
    service_area_line: '',
    hours: { mon: { ...day }, tue: { ...day }, wed: { ...day }, thu: { ...day }, fri: { ...day }, sat: 'closed', sun: 'closed' },
    license_number: '',
  },
  services: starter.services,
  emergency_service: false,
  emergency_line: '',
  brand: { signature_move: '', tagline: '' },
  proof: { reviews: [], photos: [] },
  lead_alerts: { alert_emails: [], cc: CC, ...(starter.form_fields ? { form_fields: starter.form_fields } : {}) },
  google: { gbp_url: '', categories: [], ga4_measurement_id: '', search_console_verified: false },
  domain: { name: '', registrar: '', owned_by_client: true },
  plan: { start_date: '' },
  front_desk: { enabled: false },
  revenue_recovery: { enabled: false },
  copy: starter.copy,
  content: starter.content || {},
};

fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
fs.writeFileSync(path.join(dir, 'photos', '.gitkeep'), '');
fs.writeFileSync(path.join(dir, 'client.json'), `${JSON.stringify(client, null, 2)}\n`);
logChange(slug, { what: `Client folder started (${template}, ${build === 'one_pager' ? 'one-pager' : 'website'})`, who: 'Sunstead', link: '' });

console.log(`Started clients/${slug}/

  client.json   fill in the facts. Anything left empty is left off the page or listed as missing.
  photos/       drop their photos here, then list each under proof.photos with a slot and alt text
  changes.md    the dated log

Next:  npm run client:check ${slug}     (lists exactly what is still missing)
Then:  npm run client:build ${slug}     (builds the preview and its ZIP)`);
