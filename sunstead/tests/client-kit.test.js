// The client kit: one client.json in, a checked site out. Nothing here uploads, emails or loads a
// live site: builds go to a temporary folder and the email sender is a stand-in.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const kitFile = (f) => `file://${path.join(ROOT, 'scripts', 'client-kit', f)}`;
const CLIENTS = path.join(ROOT, 'clients');
const sample = () => JSON.parse(fs.readFileSync(path.join(CLIENTS, 'sample-hvac', 'client.json'), 'utf8'));
const hasPillow = spawnSync('python3', ['-I', '-c', 'import PIL']).status === 0;
const quiet = { log: () => {} };
// The two looks live in templates/. A checkout without them (they are held back while the repository is
// public) can still test the file checks and Sunstead's side; the tests that build pages are skipped.
const hasTemplates = fs.existsSync(path.join(ROOT, 'templates', 'hvac', 'template.mjs')) && fs.existsSync(path.join(ROOT, 'templates', 'roofing', 'template.mjs'));
const needsBuild = !hasTemplates ? 'the templates folder is not in this checkout' : !hasPillow ? 'photos need Python 3 with Pillow' : false;
const needsTemplates = !hasTemplates && 'the templates folder is not in this checkout';

// Temporary client folders, removed afterwards. Their names start with zz-test- and are git-ignored.
const made = [];
function tempClient(name, change) {
  const slug = `zz-test-${name}`;
  const dir = path.join(CLIENTS, slug);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  const c = sample(); c.slug = slug; delete c.sample;
  c.business.display_name = `Test ${name} Heating`; c.business.legal_name = `Test ${name} Heating LLC`;
  c.brand.signature_move = `Test only: a ${name} stripe nobody else has.`;
  change(c);
  fs.writeFileSync(path.join(dir, 'client.json'), JSON.stringify(c, null, 2));
  made.push(dir);
  return slug;
}
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

let run; let core; let checks; let registry; let site;
before(async () => {
  ({ run } = await import(kitFile('run.mjs')));
  core = await import(kitFile('lib/core.mjs'));
  checks = await import(kitFile('lib/checks.mjs'));
  registry = await import(kitFile('lib/registry.mjs'));
  site = await import(kitFile('lib/site.mjs'));
});
const failed = (r) => r.results.filter((x) => !x.pass);
const details = (r) => failed(r).flatMap((x) => x.detail).join('\n');

test('both samples are valid client.json files', () => {
  for (const slug of ['sample-hvac', 'sample-roofing']) {
    const { errors, client } = core.readClient(slug);
    assert.deepEqual(errors, [], slug);
    assert.equal(client.sample, true, `${slug} is labelled as a sample`);
    assert.equal(client.stage, 'preview');
    assert.match(client.business.legal_name, /SAMPLE/);
  }
});

test('both samples pass every check', { skip: needsBuild }, async () => {
  for (const slug of ['sample-hvac', 'sample-roofing']) {
    const r = await run('check', slug, quiet);
    assert.equal(r.ok, true, `${slug}: ${details(r)}`);
    assert.equal(r.results.length, 22, 'every check ran');
  }
});

test('a missing phone number stops the build and is named', { skip: needsTemplates }, async () => {
  const slug = tempClient('nophone', (c) => { delete c.business.phone; });
  const r = await run('check', slug, quiet);
  assert.equal(r.ok, false);
  assert.match(details(r), /business\.phone is missing/);
  assert.equal(r.results.length, 2, 'nothing was built: only the file checks ran');
});

test('an empty fact counts as missing, never as a blank on the page', { skip: needsTemplates }, async () => {
  const slug = tempClient('blankcity', (c) => { c.business.city = '  '; c.business.email_public = ''; });
  const r = await run('check', slug, quiet);
  assert.match(details(r), /business\.city is missing/);
  assert.doesNotMatch(details(r), /email_public/, 'an empty optional fact is simply left off');
});

test('a wrong form name is caught: a copied folder that still carries the other client’s slug', { skip: needsTemplates }, async () => {
  const slug = tempClient('copied', (c) => { c.slug = 'sample-hvac'; });
  const r = await run('check', slug, quiet);
  assert.equal(r.ok, false);
  assert.match(details(r), /slug says "sample-hvac" but the folder is "zz-test-copied"/);
});

test('a wrong form name in the built pages fails the form check', { skip: needsBuild }, async () => {
  const slug = 'sample-hvac';
  const { client, dir } = core.readClient(slug);
  const T = await core.loadTemplate(client.template); const M = await core.loadTier(client.tier);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-test-'));
  try {
    const built = await site.buildSite({ client, slug, dir, out, T, M });
    const ok = checks.outputChecks({ out, client, slug, built, T });
    assert.equal(ok.find((x) => x.id === 'form').pass, true);
    const html = [];
    const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith('.html')) html.push(p); } };
    walk(out);
    const quote = html.find((f) => fs.readFileSync(f, 'utf8').includes('name="sample-hvac-quote"'));
    assert.ok(quote, 'the quote form is on a page');
    fs.writeFileSync(quote, fs.readFileSync(quote, 'utf8').replaceAll('sample-hvac-quote', 'carone-quote'));
    const bad = checks.outputChecks({ out, client, slug, built, T });
    const form = bad.find((x) => x.id === 'form');
    assert.equal(form.pass, false);
    assert.match(form.detail.join('\n'), /sample-hvac-quote/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('a plan that isn’t built stops with its prompt number', { skip: needsTemplates }, async () => {
  const fd = await run('check', tempClient('fd', (c) => { c.tier = 'front_desk'; }), quiet);
  assert.match(details(fd), /Front Desk module not built yet \(prompt 8\)/);
  const rr = await run('check', tempClient('rr', (c) => { c.tier = 'revenue_recovery'; }), quiet);
  assert.match(details(rr), /Revenue Recovery module not built yet \(prompt 9\)/);
  const on = await run('check', tempClient('fdon', (c) => { c.front_desk = { enabled: true }; }), quiet);
  assert.match(details(on), /Front Desk module is not built yet \(prompt 8\)/);
});

test('no price is typed in client.json: the plan’s money comes from the catalog', { skip: needsTemplates }, async () => {
  for (const key of ['monthly_price', 'setup_fee', 'updates_per_month']) {
    const r = await run('check', tempClient(`price-${key.replace(/_/g, '')}`, (c) => { c.plan[key] = 150; }), quiet);
    assert.match(details(r), new RegExp(`plan\\.${key} is not a field the kit knows`));
  }
  const catalog = require('../netlify/lib/catalog');
  const plan = core.planFacts('lead_catch');
  assert.equal(plan.monthly_cents, catalog.PLANS.core.cents);
  assert.equal(plan.updates_per_month, catalog.SMALL_UPDATES_PER_MONTH);
  for (const slug of ['sample-hvac', 'sample-roofing']) assert.doesNotMatch(fs.readFileSync(path.join(CLIENTS, slug, 'client.json'), 'utf8'), /\$1[05]0\b|"monthly_price"|"setup_fee"/);
});

test('the copy to hello@ is fixed: a client file can’t change it', { skip: needsTemplates }, async () => {
  const r = await run('check', tempClient('cc', (c) => { c.lead_alerts.cc = 'someone@example.com'; }), quiet);
  assert.match(details(r), /lead_alerts\.cc must be "hello@sunsteadstudio\.com"/);
});

test('a live build refuses sample data, stand-in photos and unconfirmed wording', { skip: needsTemplates }, async () => {
  const r = await run('check', tempClient('live', (c) => { c.stage = 'live'; }), quiet);
  assert.equal(r.ok, false);
  const d = details(r);
  assert.match(d, /copy\.confirmed/);
  const s = await run('check', tempClient('livesample', (c) => { c.stage = 'live'; c.sample = true; }), quiet);
  assert.match(details(s), /A sample can never go live/);
});

test('a service area written as a list of towns is refused', { skip: needsTemplates }, async () => {
  const r = await run('check', tempClient('towns', (c) => { c.business.service_area_line = 'Riverton, Lakewood, Arvada, Golden, Wheat Ridge, Littleton'; }), quiet);
  assert.match(details(r), /list of towns/);
});

test('banned wording in a client file is refused', { skip: needsTemplates }, async () => {
  const r = await run('check', tempClient('words', (c) => { c.copy.hero_lead = 'We are ADA compliant and will text you back.'; }), quiet);
  assert.match(details(r), /copy\.hero_lead/);
});

test('client:new starts a file the checker answers with exactly what is missing', { skip: needsTemplates }, async () => {
  const slug = 'zz-test-new';
  const dir = path.join(CLIENTS, slug);
  fs.rmSync(dir, { recursive: true, force: true });
  made.push(dir);
  const made1 = spawnSync(process.execPath, [path.join(ROOT, 'scripts/client-kit/new.mjs'), slug, 'roofing'], { encoding: 'utf8' });
  assert.equal(made1.status, 0, made1.stdout + made1.stderr);
  for (const f of ['client.json', 'changes.md', 'photos']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  const again = spawnSync(process.execPath, [path.join(ROOT, 'scripts/client-kit/new.mjs'), slug, 'roofing'], { encoding: 'utf8' });
  assert.equal(again.status, 1, 'never overwrites a client that exists');
  const r = await run('check', slug, quiet);
  assert.deepEqual(failed(r)[0].detail, ['business.display_name is missing', 'business.phone is missing', 'business.city is missing', 'business.state is missing']);
  const starter = JSON.parse(fs.readFileSync(path.join(dir, 'client.json'), 'utf8'));
  assert.equal(starter.copy.confirmed, false, 'starting wording is unconfirmed');
  assert.doesNotMatch(JSON.stringify(starter), /\$\d|\d+[- ]year|since \d{4}|licensed|insured|\d+ reviews/i, 'the starter invents no prices, years, licences or review counts');
});

test('changes.md only ever grows', async () => {
  const { logChange } = await import(kitFile('lib/changes.mjs'));
  const slug = tempClient('log', () => {});
  logChange(slug, { what: 'First | change', who: 'Dana', link: 'https://example.com/a' });
  const one = fs.readFileSync(path.join(CLIENTS, slug, 'changes.md'), 'utf8');
  logChange(slug, { what: 'Second', who: '', link: '' });
  const two = fs.readFileSync(path.join(CLIENTS, slug, 'changes.md'), 'utf8');
  assert.ok(two.startsWith(one), 'earlier lines are untouched');
  assert.match(two, /\| \d{4}-\d{2}-\d{2} \| First \/ change \| Dana \| https:\/\/example\.com\/a \|/);
  assert.match(two, /\| Second \| not recorded \| none \|/);
});

test('the registry Sunstead’s functions read is up to date (run npm run build if this fails)', async () => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
  assert.equal(await registry.registryCurrent(), true);
  const { clients } = await registry.expectedRegistry();
  for (const c of clients.filter((x) => x.sample || x.stage !== 'live')) {
    assert.equal(c.alert_emails, undefined, 'a preview or sample carries no alert address');
    assert.equal(c.ga4, undefined, 'a preview or sample carries no tag');
  }
});

// ---- Sunstead's side: the form handler and the site list ----
const email = require('../netlify/lib/email.js');
const realSend = email.sendEmail;
let sent = [];
email.sendEmail = async (msg) => { sent.push(msg); return { id: 'mock' }; };
process.on('exit', () => { email.sendEmail = realSend; });
delete process.env.FORM_FORWARD_SECRET;
const { handler } = require('../netlify/functions/form-forward.js');
const owners = require('../netlify/lib/form-owners');
const kit = require('../netlify/lib/kit-clients');
const leadRecord = require('../netlify/lib/stations/product/lead-record');
beforeEach(() => { sent = []; });
const post = (payload) => ({ httpMethod: 'POST', headers: {}, queryStringParameters: null, body: JSON.stringify(payload) });
const submission = (form, data) => ({ form_name: form, site_url: 'https://example.netlify.app', created_at: '2026-12-18T15:00:00.000Z', data });
const HELLO = 'hello@sunsteadstudio.com';
const LINE = 'You can reply to this email to reach the customer directly.';

test('kit clients are read from the generated list, and never replace a typed form', () => {
  const row = owners.findOwner('sample-hvac-quote');
  assert.equal(row.kit, true); assert.equal(row.preview, true); assert.equal(row.ownerEmail, null); assert.equal(row.test, true);
  const taken = kit.formRows([{ slug: 'carone', form: 'carone-quote', business: 'Someone Else', stage: 'live', alert_emails: ['x@example.com'], domain: 'example.com' }]);
  assert.ok(taken['carone-quote'].kit);
  assert.equal(owners.forms['carone-quote'].kit, undefined, 'the typed Carone row is untouched');
  assert.equal(Object.keys(require('../netlify/lib/client-sites').sites).some((k) => k.startsWith('sample')), false, 'a sample is never a site');
});

test('a preview form reaches hello@ only and is stored as a test', async () => {
  const r = await handler(post(submission('sample-hvac-quote', { name: 'Dana Reyes', email: 'dana@example.com', service: 'AC repair', message: 'No cooling upstairs.' })));
  assert.equal(r.statusCode, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, HELLO);
  assert.match(sent[0].text, /is a preview/);
  assert.equal(JSON.parse(r.body).ownerNotified, false);
  const [cls] = leadRecord.classify({ payload: {}, d: { email: 'dana@example.com' }, isTestTag: false, route: null, owner: owners.findOwner('sample-hvac-quote'), recent: [] });
  assert.equal(cls, 'test', 'never counted as a lead');
});

test('a TEST-SWEEP probe on a kit form: hello@ only, the owner’s alert, reply-to the person who filled it', async () => {
  const r = await handler(post(submission('sample-hvac-quote', { name: 'Dana Reyes', email: 'dana@example.com', phone: '(555) 010-0199', service: 'AC repair', message: 'TEST-SWEEP please ignore' })));
  assert.equal(r.statusCode, 200);
  assert.equal(sent.length, 1, 'one email, and it is not to an owner');
  const m = sent[0];
  assert.equal(m.to, HELLO);
  assert.equal(m.from, 'Sunstead Studio <notifications@sunsteadstudio.com>');
  assert.equal(m.subject, '[TEST-SWEEP] New quote request: AC repair - Dana Reyes');
  assert.equal(m.replyTo, 'dana@example.com');
  assert.ok(m.text.includes(LINE));
  assert.match(m.text, /not counted as a lead/);
  assert.equal(JSON.parse(r.body).test, true);
  const [cls] = leadRecord.classify({ payload: {}, d: {}, isTestTag: true, route: null, owner: null, recent: [] });
  assert.equal(cls, 'test');
});

test('a live kit client: the alert goes to every alert address, with a copy to hello@', async () => {
  const live = kit.formRows([{ slug: 'zz-live', form: 'zz-live-quote', business: 'Zed Heating', stage: 'live', sample: false, alert_emails: ['owner@example.com', 'office@example.com'], domain: 'zedheating.example', ga4: 'G-ZZTEST0001', pages: ['/', '/quote/'] }]);
  owners.forms['zz-live-quote'] = live['zz-live-quote'];
  try {
    const r = await handler(post(submission('zz-live-quote', { name: 'Sam Ortiz', email: 'sam@example.com', service: 'Furnace repair', message: 'Furnace clicks but won’t light.' })));
    assert.equal(r.statusCode, 200);
    assert.equal(sent.length, 2);
    const [alert, copy] = sent;
    assert.deepEqual(alert.to, ['owner@example.com', 'office@example.com']);
    assert.equal(alert.from, 'Sunstead Studio <notifications@sunsteadstudio.com>');
    assert.equal(alert.subject, 'New quote request: Furnace repair - Sam Ortiz');
    assert.equal(alert.replyTo, 'sam@example.com');
    assert.ok(alert.text.includes(LINE));
    assert.equal(copy.to, HELLO);
    assert.equal(JSON.parse(r.body).ownerNotified, true);
    // The same form with TEST-SWEEP in it never reaches the owner.
    sent = [];
    await handler(post(submission('zz-live-quote', { name: 'Sam Ortiz', email: 'sam@example.com', service: 'Furnace repair', message: 'TEST-SWEEP' })));
    assert.equal(sent.length, 1); assert.equal(sent[0].to, HELLO);
  } finally { delete owners.forms['zz-live-quote']; }
  const sites = kit.siteRows([{ slug: 'zz-live', form: 'zz-live-quote', business: 'Zed Heating', stage: 'live', sample: false, alert_emails: ['owner@example.com'], domain: 'zedheating.example', ga4: 'G-ZZTEST0001', pages: ['/'] }]);
  assert.deepEqual(sites['zz-live'], { business: 'Zed Heating', kit: true, origin: 'https://zedheating.example', ga4: 'G-ZZTEST0001', forms: ['zz-live-quote'], pages: ['/'] });
  assert.deepEqual(kit.siteRows([{ slug: 's', form: 's-quote', business: 'S', stage: 'live', sample: true, domain: 'a.example', ga4: 'G-ZZTEST0002' }]), {}, 'a sample never becomes a site');
});

test('the alert subject leaves out what the customer left out, and never carries a line break', () => {
  assert.equal(kit.alertSubject({ service: 'AC repair', name: 'Dana Reyes' }), 'New quote request: AC repair - Dana Reyes');
  assert.equal(kit.alertSubject({ name: 'Dana' }), 'New quote request: Dana');
  assert.equal(kit.alertSubject({}), 'New quote request');
  assert.doesNotMatch(kit.alertSubject({ service: 'A\r\nBcc: x@example.com', name: 'N' }), /[\r\n]/);
});

test('existing forms are unchanged by the kit', async () => {
  await handler(post(submission('carone-quote', { name: 'Maria Lopez', contact: 'maria@example.com', service: 'Pressure washing', details: 'Driveway.' })));
  assert.equal(sent.length, 2);
  assert.match(sent[0].subject, /^New quote request from your website — Maria Lopez$/);
  sent = [];
  await handler(post(submission('carone-quote', { name: 'Probe', contact: 'probe@example.com', details: 'TEST-SWEEP' })));
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /^\[TEST-SWEEP\] Form probe — Carone Care Maintenance$/);
});

test('the kit never types a secret: only names of environment variables', () => {
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(mjs|js|json|md|py)$/.test(f.name)) files.push(p); } };
  for (const d of ['scripts/client-kit', 'modules', 'clients']) walk(path.join(ROOT, d));
  files.push(path.join(ROOT, 'netlify/lib/kit-clients.js'), path.join(ROOT, 'netlify/lib/clients.generated.json'));
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /\bnfp_[A-Za-z0-9]{20,}|\bre_[A-Za-z0-9]{20,}|\bsk_(live|test)_|form-forward\?key=[A-Za-z0-9]/, path.relative(ROOT, f));
  }
});
