// npm run client:deploy <slug> [--plan]
// Uploads a client's built ZIP to that client's own Netlify site and prints the link.
//   1. Builds first (the same checks as client:build). A failed check stops here: nothing is uploaded.
//   2. Finds the client's site by its name, sunstead-<slug>, or makes it. One site per client:
//      the preview is its netlify.app address, and going live is the same site with the domain added.
//   3. Turns form detection on, uploads the ZIP, waits until Netlify says it is ready.
//   4. Makes sure the site sends each form submission to Sunstead's form handler. The handler's
//      address carries a secret, so it is copied from the hook on Sunstead's own site inside this
//      program's memory and is never printed, logged or written to a file.
//   5. Adds a dated line to clients/<slug>/changes.md.
// A live site asks first: the domain name has to be typed. --plan shows what would happen and stops.
// Needs NETLIFY_AUTH_TOKEN in the environment (never in a file). Sends no email.
import fs from 'node:fs';
import readline from 'node:readline/promises';
import { run } from './run.mjs';
import { readClient } from './lib/core.mjs';
import { logChange } from './lib/changes.mjs';

const API = 'https://api.netlify.com/api/v1';
const HOUSE_DOMAIN = 'sunsteadstudio.com';
const HANDLER = '/.netlify/functions/form-forward';
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--'));
const planOnly = args.includes('--plan');
const say = (m) => console.log(m);
const stop = (m) => { say(`\nStopped: ${m}`); process.exit(1); };

const token = process.env.NETLIFY_AUTH_TOKEN;
// Every call goes through here. An error names the step and the status, never the response body
// (a hook's body holds the handler address).
async function api(step, method, pathname, { body, type } = {}) {
  let res;
  try {
    res = await fetch(`${API}${pathname}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': type || 'application/json' } : {}) },
      body: body && !type ? JSON.stringify(body) : body,
    });
  } catch (e) { stop(`${step}: Netlify could not be reached (${e.cause && e.cause.code ? e.cause.code : 'network error'}).`); }
  if (!res.ok) stop(`${step}: Netlify answered ${res.status}.${res.status === 401 ? ' Check NETLIFY_AUTH_TOKEN.' : res.status === 422 ? ' The site name may be taken.' : ''}`);
  return res.status === 204 ? null : res.json();
}

if (!slug) stop('Usage: npm run client:deploy <slug> [--plan]');
const built = await run('build', slug);
if (!built.ok) stop('the checks did not pass, so nothing was uploaded. Fix the list above and run it again.');
const { client } = readClient(slug);
const live = client.stage === 'live';
const siteName = `sunstead-${slug}`;

say(`\nDeploying ${slug} (${client.stage})
  Netlify site   ${siteName}   (found by name, or made if it doesn’t exist yet)
  Upload         dist/${slug}.zip
  Form           "${built.built.alerts.form}" → Sunstead’s form handler → ${built.built.alerts.to.join(', ')}${built.built.alerts.cc ? `, copy to ${built.built.alerts.cc}` : ''}
  Address        ${live ? `https://${client.domain.name} (once the domain is pointed at the site)` : `https://${siteName}.netlify.app (noindex)`}`);
if (planOnly) { say('\n--plan: nothing was uploaded.'); process.exit(0); }
if (!token) stop('NETLIFY_AUTH_TOKEN is not set in the environment. Set it in your shell (never in a file), then run this again.');

if (live) {
  if (!process.stdin.isTTY) stop('a live deploy asks first, and there is nobody at the keyboard to answer.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const typed = (await rl.question(`\nThis puts ${client.business.display_name} LIVE: indexed by Google, GA4 on, leads to ${built.built.alerts.to.join(', ')}.\nType the domain (${client.domain.name}) to go ahead: `)).trim().toLowerCase();
  rl.close();
  if (typed !== client.domain.name) stop('the domain typed did not match. Nothing was uploaded.');
}

// 2. The client's own site
const mine = await api('Looking for the site', 'GET', `/sites?name=${encodeURIComponent(siteName)}&filter=all&per_page=100`);
let site = mine.find((s) => s.name === siteName);
if (!site) {
  site = await api('Making the site', 'POST', '/sites', { body: { name: siteName } });
  say(`\nMade a new Netlify site: ${siteName}`);
} else say(`\nFound the Netlify site: ${siteName}`);
if (live && site.custom_domain && site.custom_domain !== client.domain.name && site.custom_domain !== `www.${client.domain.name}`) stop(`the site ${siteName} is on another domain (${site.custom_domain}), not ${client.domain.name}.`);

// 3. Forms on, upload, wait
// A new Netlify site starts with form detection off, and only PUT changes it (measured Dec 18, 2026:
// the setting sent with POST /sites, or with PATCH, is ignored without an error). So read it back.
if (!site.processing_settings || site.processing_settings.ignore_html_forms !== false) {
  const after = await api('Turning form detection on', 'PUT', `/sites/${site.id}`, { body: { processing_settings: { ignore_html_forms: false } } });
  if (!after.processing_settings || after.processing_settings.ignore_html_forms !== false) stop(`Netlify did not switch form detection on for ${siteName}. Open the site in Netlify → Forms → Enable form detection, then run this again. Nothing was uploaded.`);
}
const zip = fs.readFileSync(built.zip);
let deploy = await api('Uploading the ZIP', 'POST', `/sites/${site.id}/deploys?title=${encodeURIComponent(`client-kit ${client.stage} ${slug}`)}`, { body: zip, type: 'application/zip' });
say(`Uploaded ${(zip.length / 1048576).toFixed(2)} MB. Waiting for Netlify…`);
for (let i = 0; i < 100 && !['ready', 'error'].includes(deploy.state); i += 1) {
  await new Promise((r) => setTimeout(r, 3000));
  deploy = await api('Checking the deploy', 'GET', `/deploys/${deploy.id}`);
}
if (deploy.state !== 'ready') stop(`the deploy ended as "${deploy.state}". Nothing else was changed. Deploy id ${deploy.id}.`);

// 4. Form submissions → Sunstead's form handler
const existing = await api('Reading the site’s form hooks', 'GET', `/hooks?site_id=${site.id}`);
const wired = (h) => h.type === 'url' && h.event === 'submission_created' && h.data && String(h.data.url || '').includes(HANDLER);
let hookNote = 'already in place';
if (!existing.some(wired)) {
  const all = await api('Listing sites', 'GET', '/sites?filter=all&per_page=100');
  const house = all.find((s) => s.custom_domain === HOUSE_DOMAIN || (s.domain_aliases || []).includes(HOUSE_DOMAIN));
  const source = house ? (await api('Reading Sunstead’s form hooks', 'GET', `/hooks?site_id=${house.id}`)).find(wired) : null;
  // Without Sunstead's own hook to copy from, look at any other site that already has one.
  let address = source && source.data.url;
  for (const s of address ? [] : all.filter((x) => x.id !== site.id)) {
    const h = (await api('Reading a site’s form hooks', 'GET', `/hooks?site_id=${s.id}`)).find(wired);
    if (h) { address = h.data.url; break; }
  }
  if (!address) hookNote = 'NOT SET: no existing form hook was found to copy the handler address from. Add an "HTTP POST request" form notification by hand (Netlify → the site → Forms → Notifications), with the same address Carone’s site uses.';
  else {
    await api('Adding the form hook', 'POST', '/hooks', { body: { site_id: site.id, type: 'url', event: 'submission_created', data: { url: address } } });
    hookNote = 'added (address copied from an existing hook, not shown)';
  }
}
// Netlify lists a form a few seconds after the deploy is ready, so look a few times before saying it is missing.
let formSeen = false;
for (let i = 0; i < 6 && !formSeen; i += 1) {
  if (i) await new Promise((r) => setTimeout(r, 4000));
  const forms = await api('Reading the site’s forms', 'GET', `/sites/${site.id}/forms`);
  formSeen = forms.some((f) => f.name === built.built.alerts.form);
}

// 5. Who can open it. An account can put every deploy of a new site behind the Netlify team login;
// then a client can't open the link. This script reports it and never changes an access setting.
const fresh = await api('Reading the site’s access setting', 'GET', `/sites/${site.id}`);
const locked = !!fresh.sso_login && fresh.sso_login_context === 'all';
const accessNote = fresh.has_password ? 'password set on the site: the client needs it to open the link'
  : locked ? `LOCKED: only people signed in to your Netlify team can open it (your account protects every deploy of a new site).
        For the client to see it: Netlify → ${siteName} → Site configuration → Access & security → Visitor access,
        and protect non-production deploys only (how sunsteadstudio.com is set). The quote form can't send until then either.`
    : 'anyone with the link';

// 6. The log
const address = live && site.custom_domain ? `https://${site.custom_domain}` : (site.ssl_url || `https://${siteName}.netlify.app`);
const permalink = deploy.deploy_ssl_url || address;
logChange(slug, { what: `${live ? 'Live site' : 'Preview'} deployed (${built.built.pages.length} pages)`, who: 'Sunstead', link: permalink });

say(`
Ready   ${address}
Deploy  ${permalink}   (this exact version, kept by Netlify)
Form    "${built.built.alerts.form}" ${formSeen ? 'found by Netlify' : 'NOT found by Netlify yet: open Forms on the site and check form detection is on, then deploy again'}
Hook    ${hookNote}
Access  ${accessNote}
Logged  clients/${slug}/changes.md`);
if (live) say(`
Still to do by hand for a live site:
  - Netlify → ${siteName} → Domain management: add ${client.domain.name}, then point the domain’s DNS at it (the domain stays in the client’s name).
  - Deploy Sunstead’s own site once, so the form handler knows this client: until then quote requests reach ${built.built.alerts.cc} only.
  - Send one request from a phone with TEST-SWEEP in the message and check it arrives.`);
