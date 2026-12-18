// The offer reset (owner, Dec 16, 2026). One catalog, read everywhere:
//   - the browser copies of the offer are the generated ones, never typed;
//   - no price is typed into a page, a portal script, a function or an email (comments aside);
//   - Revenue Recovery has no order path and no buy button; Autopilot is kept dark and off every page;
//   - the files rule is the catalog's arithmetic, and the banned wording stays off the built pages.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const catalog = require(path.join(ROOT, 'netlify', 'lib', 'catalog.js'));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const walk = (dir, keep) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), keep) : keep(e.name) ? [path.join(dir, e.name)] : []));
// Code without its comments: a comment may explain a price, a string may not carry one.
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;,{(])\/\/[^\n]*/g, '$1');
const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ');

// The public pages this job owns. Terms and Privacy are rebuilt in their own job and are checked by trust.test.js.
const PAGES = walk('.', (n) => n === 'index.html')
  .filter((f) => !/^(node_modules|portal|terms|privacy|client-site-kit|scripts|tests|supabase|docs|site-src|netlify)\b/.test(f.replace(/^\.\//, '')));

test('the offer: three plans at $150 / $550 / $1,050, named and labelled in the catalog', () => {
  const { PLANS } = catalog;
  assert.equal(PLANS.core.name, 'Lead Catch');
  assert.equal(PLANS.core.cents, 15000);
  assert.equal(PLANS.core.freeMonth, true);
  assert.equal(PLANS.core.cents * catalog.ANNUAL_MULTIPLE, 150000, '$1,500 a year');
  assert.deepEqual(catalog.YEARLY_PLANS, ['core']);
  assert.equal(PLANS.front_desk.cents, 55000);
  assert.equal(catalog.setupCents('front_desk'), 35000);
  assert.equal(PLANS.front_desk.freeMonth, false);
  assert.equal(PLANS.front_desk.label, 'Pilot');
  assert.equal(catalog.REVENUE_RECOVERY_MONTHLY, 1050);
  assert.equal(catalog.REVENUE_RECOVERY_SETUP, 750);
  assert.equal(PLANS.revenue_recovery.cents, 105000);
  assert.equal(catalog.setupCents('revenue_recovery'), 75000);
  assert.equal(PLANS.revenue_recovery.label, 'Limited pilot');
  assert.deepEqual(catalog.SHOWN_PLANS, ['core', 'front_desk', 'revenue_recovery']);
  assert.deepEqual(catalog.OFFERED_PLANS, ['core', 'front_desk'], 'only these two have a checkout');
});

test('Revenue Recovery has no order path: no Stripe entry, no checkout mode, not an upgrade, refused by the preview quote', () => {
  const rr = catalog.PLANS.revenue_recovery;
  for (const f of ['mode', 'link', 'linkIds', 'priceIds']) assert.equal(rr[f], undefined, f);
  assert.equal(rr.askOnly, true);
  assert.equal(require(path.join(ROOT, 'netlify', 'lib', 'stripe-ids.js')).revenue_recovery, undefined);
  for (const from of [null, 'core', 'front_desk']) assert.equal(catalog.upgradeTargets(from).some((p) => p.key === 'revenue_recovery'), false);
  assert.equal(Object.values(catalog.BUNDLES).some((b) => b.plan === 'revenue_recovery'), false);
  const previews = require(path.join(ROOT, 'netlify', 'lib', 'previews.js'));
  assert.throws(() => previews.quote({ build: 'website_launch', plan: 'revenue_recovery', extra_pages: 0, billing: 'monthly' }), /plan not offered/);
});

test('Autopilot is kept dark: in the catalog, off every order path and off every public page', () => {
  const ap = catalog.PLANS.autopilot;
  assert.equal(ap.offered, false); assert.equal(ap.shown, false); assert.equal(ap.dark, true);
  assert.equal(ap.link, '', 'no link is handed out');
  assert.equal(Object.values(catalog.BUNDLES).some((b) => b.plan === 'autopilot'), false);
  for (const from of [null, 'core', 'front_desk']) assert.equal(catalog.upgradeTargets(from).some((p) => p.key === 'autopilot'), false);
  const previews = require(path.join(ROOT, 'netlify', 'lib', 'previews.js'));
  assert.throws(() => previews.quote({ build: 'website_launch', plan: 'autopilot', extra_pages: 0, billing: 'monthly' }), /plan not offered/);
  assert.ok(fs.existsSync(path.join(ROOT, 'netlify', 'lib', 'autopilot.js')), 'the engine is kept, not deleted');
  for (const f of PAGES) assert.doesNotMatch(read(f), /Autopilot/i, `${f} names Autopilot`);
});

test('no buy button on Revenue Recovery: its card and its Plans block link only to the form', () => {
  for (const f of ['index.html', 'plans/index.html']) {
    const html = read(f);
    const at = html.indexOf('Revenue Recovery');
    assert.ok(at > -1, `${f} shows the plan`);
    assert.doesNotMatch(html, /buy\.stripe\.com|checkout\.stripe\.com|\/\.netlify\/functions\/preview/, `${f} carries no checkout link at all`);
    assert.match(html, /href="\/contact\/\?need=revenue-recovery"[^>]*>(?:<[^>]+>)*\s*Ask us/, `${f}: the Revenue Recovery button is "Ask us", to the form`);
  }
  assert.match(text(read('plans/index.html')), /\$1,050 a month while in pilot, plus \$750 setup\. Ask us\./);
  for (const f of ['plans/index.html', 'index.html', 'faq/index.html']) assert.doesNotMatch(text(read(f)), /from\s+\$1,050/i, `${f}: no "from" on the pilot price (owner, Dec 17, 2026)`);
  assert.match(text(read('plans/index.html')), /Chase the quotes you already gave, bring past customers back, and turn one-time jobs into yearly plans\./);
});

test('the browser copies of the offer are generated from the catalog and current', async () => {
  const sync = await import(path.join(ROOT, 'site-src', 'offer-sync.mjs'));
  assert.deepEqual(sync.FILES, ['portal/lib/plan-core.js', 'portal/lib/admin-core.js', 'portal/app.js']);
  for (const f of sync.FILES) assert.equal(sync.current(f), sync.block(), `${f} is stale: run npm run build`);
  const o = sync.offer();
  assert.equal(o.plans.core.name, 'Lead Catch'); assert.equal(o.plans.core.cents, 15000);
  assert.equal(o.plans.front_desk.setupCents, 35000);
  assert.equal(o.plans.revenue_recovery.askOnly, true);
  assert.equal(o.filesWindowDays, 60);
  // The inlined portal pages carry the same block.
  for (const f of ['portal/dashboard.html', 'portal/admin.html']) assert.ok(read(f).includes(sync.block()), `${f} was not re-inlined: run npm run build`);
});

test('the catalog is the only place a price lives: no dollar amount is typed into a page source, a portal script, a function or an email', () => {
  const prices = [...new Set([
    ...Object.values(catalog.PLANS).map((p) => p.cents), ...Object.values(catalog.BUILDS).flatMap((b) => [b.cents, b.noPlanCents]),
    ...Object.values(catalog.EXTRAS).map((e) => e.cents), catalog.PLANS.core.cents * catalog.ANNUAL_MULTIPLE,
    catalog.setupCents('revenue_recovery'), 13000, 25000, 50000, 10000,
  ].filter(Boolean))];
  const typed = new RegExp('\\$(' + prices.map((c) => catalog.dollars(c).slice(1).replace(',', ',?')).join('|') + ')(?![\\d,])');
  // Amounts in cents that could only be a Sunstead price (round numbers such as 20000 are timeouts and limits too).
  const cents = /(?<![\w.])(35000|55000|95000|105000|195000|335000)(?![\w.])/;
  const files = [
    ...['pages.mjs', 'lib.mjs', 'seo.mjs', 'build.mjs', 'skyline.mjs'].map((f) => 'site-src/' + f).filter((f) => fs.existsSync(path.join(ROOT, f))),
    'assets/site.js', 'preview-bar.js',
    ...walk('portal', (n) => n.endsWith('.js')), ...walk('netlify/functions', (n) => n.endsWith('.js')),
    ...walk('netlify/lib', (n) => n.endsWith('.js')).filter((f) => !/catalog\.js$|stripe-ids\.js$/.test(f)),
  ];
  assert.ok(files.length > 60);
  for (const f of files) {
    // The generated offer block is the catalog's own data; everything around it is hand-written.
    const src = code(read(f)).replace(/var OFFER = \{.*\};/g, '');
    const m = src.match(typed);
    assert.equal(m && m[0], null, `${f} types a price (${m && m[0]}): read it from the catalog`);
    if (!/pods\/|fleet\.js$/.test(f)) { const c = src.match(cents); assert.equal(c && c[0], null, `${f} types an amount in cents (${c && c[0]})`); }
  }
});

test('files unlock: paid in total to the build-only price; build fee and paid plan months count, free months and setup never', () => {
  const t = catalog.filesTable();
  const row = (k) => t.find((r) => r.plan === k);
  assert.deepEqual([row('core').onePager, row('core').website], [7, 10]);
  assert.deepEqual([row('front_desk').onePager, row('front_desk').website], [2, 3]);
  assert.deepEqual([row('revenue_recovery').onePager, row('revenue_recovery').website], [1, 2]);
  assert.equal(catalog.FILES_WINDOW_DAYS, 60);
  // One-pager on Lead Catch: $950 paid, $1,950 to reach.
  let b = catalog.filesBalance({ build: 'one_pager_launch', extraPages: 0, buildPaidCents: 95000, planPaidCents: 0 });
  assert.deepEqual([b.targetCents, b.paidCents, b.remainingCents, b.unlocked], [195000, 95000, 100000, false]);
  b = catalog.filesBalance({ build: 'one_pager_launch', extraPages: 0, buildPaidCents: 95000, planPaidCents: 6 * 15000 });
  assert.equal(b.remainingCents, 10000); assert.equal(b.unlocked, false);
  b = catalog.filesBalance({ build: 'one_pager_launch', extraPages: 0, buildPaidCents: 95000, planPaidCents: 7 * 15000 });
  assert.equal(b.unlocked, true); assert.equal(b.remainingCents, 0);
  // An extra page adds $200 to both sides, so the months don't move.
  b = catalog.filesBalance({ build: 'website_launch', extraPages: 2, buildPaidCents: 195000 + 40000, planPaidCents: 9 * 15000 });
  assert.equal(b.targetCents, 335000 + 40000); assert.equal(b.unlocked, false);
  b = catalog.filesBalance({ build: 'website_launch', extraPages: 2, buildPaidCents: 195000 + 40000, planPaidCents: 10 * 15000 });
  assert.equal(b.unlocked, true);
  // A year of Lead Catch counts in full the day it is paid.
  b = catalog.filesBalance({ build: 'website_launch', extraPages: 0, buildPaidCents: 195000, planPaidCents: 150000 });
  assert.equal(b.unlocked, true);
});

test('the files rule is on Plans and the FAQ in the same words, with the 60 days and the domain', () => {
  for (const f of ['plans/index.html', 'faq/index.html']) {
    const t = text(read(f));
    assert.match(t, /paid the build-only price in total/, f);
    assert.match(t, /60 days/, f);
    assert.match(t, /domain is always yours/i, f);
    assert.doesNotMatch(t, /first paid month|one month (of|at) (your|the) plan/i, `${f} still carries the old files rule`);
  }
  const plans = text(read('plans/index.html'));
  for (const cell of ['7 paid months', '10 paid months', '2 paid months', '3 paid months', '1 paid month']) assert.ok(plans.includes(cell), `Plans files table: ${cell}`);
});

test('banned wording is off every public page this job owns', () => {
  const banned = [
    [/\bsave\b|\bsavings\b|\bdiscount|\b\d+% off\b/i, 'discount or "save" wording'],
    [/<(s|strike|del)\b|line-through/i, 'a struck-through price', true],
    [/generate leads|more leads|lead generation/i, 'a lead-volume promise'],
    [/every quote request/i, '"every quote request"'],
    [/ADA[- ]compliant/i, '"ADA compliant"'],
    [/limited time|only \d+ (spots|left)|act now|hurry|ends (soon|tonight)|last chance/i, 'urgency'],
    [/urgent calls? flagged|emergency alert/i, 'the urgent-call flag (not built)'],
    [/\bCore\b(?! (Web )?Vitals)/, 'the old plan name "Core"'],
    [/\$130\b|\$250\b|\$500\b/, 'a retired price'],
    [/we('ll| will)? (text|sms)|text (you|message alerts?)|by text\b|SMS alerts?/i, 'a texting claim'],
    [/(Front Desk|Revenue Recovery) (is|has been) (running|live|working) for|clients (on|using) (Front Desk|Revenue Recovery)/i, 'a claim that a pilot plan runs for clients'],
  ];
  assert.ok(PAGES.length >= 12, `pages checked: ${PAGES.length}`);
  for (const f of PAGES) {
    const html = read(f); const t = text(html);
    for (const [re, what, raw] of banned) { const m = (raw ? html : t).match(re); assert.equal(m && m[0], null, `${f}: ${what} ("${m && m[0]}")`); }
  }
});

test('Home: one call to action in the same words, a sticky bar for phones, and the events it reports', () => {
  const html = read('index.html');
  const ctas = [...html.matchAll(/<a\b[^>]*data-cta="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], text(m[2]).trim()]);
  for (const loc of ['hero', 'pain', 'steps', 'pricing', 'sticky']) assert.ok(ctas.some(([l]) => l === loc), `a call to action at "${loc}"`);
  for (const [loc, words] of ctas) assert.equal(words, 'See your free preview', `the ${loc} button`);
  assert.match(html, /class="sticky-cta"/);
  const js = read('assets/site.js');
  for (const ev of ['cta_click', 'scroll_depth', 'preview_form_start', 'generate_lead', 'demo_call_click']) assert.ok(js.includes(`'${ev}'`), `site.js reports ${ev}`);
  assert.match(js, /TEST-SWEEP/, 'test probes are kept out of generate_lead');
  const below = html.slice(html.indexOf('</section>'));
  const t = text(below.slice(0, below.indexOf('<footer')));
  assert.ok(t.split(/\s+/).filter(Boolean).length <= 760, 'below the hero stays in hand (about 700 words now that each price card lists everything it includes)');
});

test('a button under every price opens the quote form with that plan or build picked, never a checkout (owner, Dec 18, 2026)', () => {
  const cards = (f) => [...read(f).matchAll(/<a\b[^>]*href="([^"]+)"[^>]*data-card-cta="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ href: m[1].replace(/&amp;/g, '&'), item: m[2], words: text(m[3]).trim() }));
  const want = {
    'build-onepager': ['/contact/?need=build-onepager', 'Start your one-pager'],
    'build-website': ['/contact/?need=build-website', 'Start your website'],
    'build-ambitious': ['/contact/?need=build-ambitious', 'Fill out the form for a free quote'],
    'lead-catch': ['/contact/?need=preview&plan=lead-catch', 'Start with Lead Catch'],
    'front-desk': ['/contact/?need=preview&plan=front-desk', 'Start with Front Desk'],
    'revenue-recovery': ['/contact/?need=revenue-recovery', 'Ask us about Revenue Recovery'],
  };
  for (const f of ['index.html', 'plans/index.html']) {
    const got = cards(f);
    for (const [item, [href, words]] of Object.entries(want)) {
      const c = got.filter((x) => x.item === item);
      assert.equal(c.length, 1, `${f}: one button for ${item}`);
      assert.equal(c[0].href, href); assert.equal(c[0].words, words);
    }
    for (const c of got) assert.match(c.href, /^\/contact\/\?need=/, `${f}: ${c.item} goes to the form`);
  }
  const form = read('contact/index.html');
  assert.match(form, /<select id="plan" name="plan"/);
  for (const id of ['lead-catch', 'front-desk', 'revenue-recovery']) assert.ok(form.includes(`<option value="${id}">`), `the form offers ${id}`);
  assert.match(read('index.html'), /<form name="sunstead-inquiry"[^>]*hidden[^>]*>[\s\S]*?name="plan"/, 'the hidden registry form carries the plan field');
  assert.match(read('assets/site.js'), /params\.get\('plan'\)/, 'site.js fills the plan in from the link');
});
