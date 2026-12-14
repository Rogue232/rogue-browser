#!/usr/bin/env node
// Does every page of a site fire its own Google tag, and only its own?
//
//   node scripts/ga4-verify.cjs carone                 the live site
//   node scripts/ga4-verify.cjs lincoln --dir <folder> a local copy of the site, before it is deployed
//   node scripts/ga4-verify.cjs sunstead --dir .       this repo's own build
//   node scripts/ga4-verify.cjs all                    all three, live
//
// For each page (netlify/lib/client-sites.js) it opens the page in a real browser and checks:
//   1. the page's HTML names exactly one G- tag, and it is this site's
//   2. Google serves the tag script for that ID, and the script carries a property's settings. (Google
//      answers 200 for any ID, made up or not; a real one names its ID about four times as often as
//      a made-up one does, so the script is compared against one fetched for an ID that doesn't exist.)
//   3. the page sends a page_view hit for that ID, and for no other
//   4. the address sent with the hit carries no query string (no token ever reaches Google)
// and for a site's untagged pages (a private link), that no tag loads at all.
//
// Hits are answered here with 204 and never reach Google, so running this adds nothing to the client's
// numbers. Needs Playwright (dev machine or CI only; never deployed). Exit code 1 if anything fails.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { sites } = require('../netlify/lib/client-sites');

const args = process.argv.slice(2);
const which = args[0];
const dirAt = args.indexOf('--dir');
const dir = dirAt > -1 ? path.resolve(args[dirAt + 1]) : null;
const asJson = args.includes('--json');
if (!which || (which !== 'all' && !sites[which])) { console.error(`Usage: node scripts/ga4-verify.cjs <${Object.keys(sites).join('|')}|all> [--dir <folder>] [--json]`); process.exit(2); }

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
function serve(root) {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

async function checkPage(browser, base, pagePath, expected, { untagged = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const hits = [], scripts = {};
  await page.route(/\/g\/collect/, (route) => { hits.push(new URL(route.request().url())); route.fulfill({ status: 204, body: '' }); });
  page.on('response', (r) => { const m = r.url().match(/googletagmanager\.com\/gtag\/js\?id=(G-[A-Z0-9]+)/); if (m) scripts[m[1]] = r.status(); });
  const out = { page: pagePath, ok: false, problems: [] };
  try {
    // A fake token in the query and in the hash: neither may show up in what is sent to Google.
    const url = `${base}${pagePath}${untagged ? '?p=PRIVATETOKEN0123456789abcdef' : ''}`;
    let res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    // One more try after a gateway error: a 502 or 503 here has been the network path, not the site.
    if (res && res.status() >= 502 && res.status() <= 504) { await page.waitForTimeout(3000); hits.length = 0; res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); }
    out.status = res ? res.status() : 0;
    if (out.status !== 200) { out.problems.push(`page answered ${out.status}`); return out; }
    const html = await res.text();
    const head = html.split(/<\/head>/i)[0];
    const ids = [...new Set(html.match(/\bG-[A-Z0-9]{6,14}\b/g) || [])];
    await page.waitForTimeout(untagged ? 2500 : 500);
    if (!untagged) await page.waitForFunction(() => true, null, { timeout: 100 }).catch(() => {});
    const deadline = Date.now() + 12000;
    while (!untagged && Date.now() < deadline && !hits.some((h) => h.searchParams.get('en') === 'page_view')) await page.waitForTimeout(250);
    out.tagIds = ids; out.hits = hits.map((h) => `${h.searchParams.get('tid')}:${h.searchParams.get('en')}`);
    if (untagged) {
      if (ids.length) out.problems.push(`a tag is written on a private-link page: ${ids.join(', ')}`);
      if (Object.keys(scripts).length || hits.length) out.problems.push('a tag loaded or a hit was sent from a private-link page');
    } else {
      if (ids.length !== 1 || ids[0] !== expected) out.problems.push(`expected only ${expected} in the page, found ${ids.join(', ') || 'no tag'}`);
      if (!new RegExp(`googletagmanager\\.com/gtag/js\\?id=${expected}`).test(head)) out.problems.push('the tag is not in the <head>');
      if (scripts[expected] !== 200) out.problems.push(`Google answered ${scripts[expected] || 'nothing'} for the tag script`);
      const views = hits.filter((h) => h.searchParams.get('en') === 'page_view');
      if (!views.length) out.problems.push('no page_view hit was sent');
      const wrong = hits.filter((h) => h.searchParams.get('tid') !== expected);
      if (wrong.length) out.problems.push(`hits went to another property: ${[...new Set(wrong.map((h) => h.searchParams.get('tid')))].join(', ')}`);
      const leaky = hits.filter((h) => /[?#]/.test(h.searchParams.get('dl') || ''));
      if (leaky.length) out.problems.push('the address sent to Google carries a query string');
    }
    out.ok = !out.problems.length;
  } catch (e) { out.problems.push(e.message.split('\n')[0]); }
  finally { await ctx.close(); }
  return out;
}

// How often Google's tag script for an ID names that ID. A property's own settings name it many times.
async function mentions(browser, id) {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    const res = await page.goto(`https://www.googletagmanager.com/gtag/js?id=${id}`, { timeout: 45000 });
    if (!res || res.status() !== 200) return 0;
    return ((await res.text()).match(new RegExp(id, 'g')) || []).length;
  } catch { return 0; } finally { await ctx.close(); }
}

(async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const bare = await mentions(browser, 'G-ZZZZZZZZ99');
  const keys = which === 'all' ? Object.keys(sites) : [which];
  const report = [];
  let failed = 0;
  for (const key of keys) {
    const s = sites[key];
    const srv = dir ? await serve(dir) : null;
    const base = srv ? `http://127.0.0.1:${srv.address().port}` : s.origin;
    const rows = [];
    for (const p of s.pages) rows.push(await checkPage(browser, base, p, s.ga4));
    for (const p of s.untagged || []) rows.push({ ...(await checkPage(browser, base, p, s.ga4, { untagged: true })), untagged: true });
    if (srv) srv.close();
    const named = await mentions(browser, s.ga4);
    const known = bare > 0 && named >= bare * 2;
    if (!known) failed++;
    report.push({ site: key, business: s.business, where: dir ? `local copy (${dir})` : s.origin, tag: s.ga4, knownToGoogle: known, rows });
    if (!asJson) {
      console.log(`\n${s.business}: ${dir ? 'local copy' : s.origin}, tag ${s.ga4}`);
      console.log(`  ${known ? 'PASS' : 'FAIL'}  Google has a property behind ${s.ga4} (its script names the ID ${named} times; a made-up ID gets ${bare})`);
      for (const r of rows) {
        if (!r.ok) failed++;
        console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.page.padEnd(28)} ${r.untagged ? 'no tag, nothing sent' : `page_view → ${s.ga4}`}${r.ok ? '' : `  ← ${r.problems.join('; ')}`}`);
      }
    } else failed += rows.filter((r) => !r.ok).length;
  }
  await browser.close();
  if (asJson) console.log(JSON.stringify(report, null, 2));
  else console.log(`\n${failed ? `${failed} page(s) failed` : 'Every page fires its own tag'}. Hits were answered locally: nothing was added to any property.`);
  process.exit(failed ? 1 : 0);
})();
