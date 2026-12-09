// node tools/audit.mjs <baseURL>  — overflow, word count, a11y basics, forms, photos per page
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || 'playwright');
const base = process.argv[2];
const PAGES = [['/', 'Home', 235], ['/services/', 'Services', 165], ['/work/', 'Work', 110], ['/about/', 'About', 150], ['/contact/', 'Contact', 175], ['/contact/crew/', 'Crew', 70], ['/contact/subcontractors/', 'Subcontractors', 95]];
const extra = ['/contact/thanks/', '/404.html'];
const browser = await chromium.launch();
const report = { pages: [], overflow: [], total: 0, totalNoNum: 0 };
// word count + structure at 1440
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
for (const [path, name, ceiling] of PAGES) {
  await page.goto(base + path, { waitUntil: 'networkidle' });
  const r = await page.evaluate(() => {
    const main = document.querySelector('main').cloneNode(true);
    main.querySelectorAll('label, option, select, [aria-hidden="true"], .sr-only, [hidden], input, textarea, script').forEach((n) => n.remove());
    // innerText needs layout: mount the clone offscreen
    const holder = document.createElement('div'); holder.style.cssText = 'position:absolute;left:-99999px;top:0;width:1200px'; holder.appendChild(main); document.body.appendChild(holder);
    const text = main.innerText.replace(/\s+/g, ' ').trim(); holder.remove();
    // aria-hidden numbers ARE visible text (01, 1…): count them back in
    const nums = [...document.querySelectorAll('main .num[aria-hidden="true"]')].map((n) => n.textContent.trim());
    const tokens = (text + ' ' + nums.join(' ')).split(' ').filter((w) => /[A-Za-z0-9]/.test(w));
    const imgs = [...document.querySelectorAll('main img')].map((i) => ({ photo: i.dataset.photo, alt: i.alt, cs: i.currentSrc.split('/').pop() }));
    const heads = [...document.querySelectorAll('h1,h2,h3,h4')].map((h) => +h.tagName[1]);
    let headSkip = false; for (let i = 1; i < heads.length; i++) if (heads[i] > heads[i - 1] + 1) headSkip = true;
    const h1s = document.querySelectorAll('h1').length;
    const fields = [...document.querySelectorAll('main form input:not([type=hidden]):not([name=bot-field]), main form select, main form textarea')];
    const unlabeled = fields.filter((f) => !document.querySelector(`label[for="${f.id}"]`)).map((f) => f.name);
    const forms = [...document.querySelectorAll('main form')].map((f) => ({ name: f.getAttribute('name'), method: f.getAttribute('method'), action: f.getAttribute('action'),
      formName: f.querySelector('input[type=hidden][name="form-name"]')?.value, honeypot: !!f.querySelector('[aria-hidden="true"] input[name="bot-field"]'), netlify: f.hasAttribute('data-netlify'),
      fields: [...f.querySelectorAll('input:not([type=hidden]):not([name=bot-field]), select, textarea')].map((x) => `${x.name}${x.required ? '*' : ''}(${x.tagName === 'INPUT' ? x.type : x.tagName.toLowerCase()})`),
      submit: f.querySelector('button[type=submit]')?.textContent.trim() }));
    const tels = [...document.querySelectorAll('a')].filter((a) => /927-1210/.test(a.textContent) && !a.href.startsWith('tel:')).length;
    const telText = [...document.body.querySelectorAll('*')].filter((n) => n.children.length === 0 && /927-1210/.test(n.textContent) && !n.closest('a[href^="tel:"]')).length;
    return { title: document.title, desc: document.querySelector('meta[name=description]').content, words: tokens.length,
      wordsNoNum: tokens.filter((w) => !/^\d+$/.test(w)).length, imgs, headSkip, h1s, unlabeled, forms, telNotLinked: tels + telText,
      credit: !!document.querySelector('footer a[href="https://sunsteadstudio.com"]')?.textContent.includes('Site by Sunstead Studio'),
      ga4: document.head.innerHTML.includes("<!-- GA4 slot: set GA4_ID in build.mjs to Lincoln's measurement ID. No ID on file, so no tag loads. -->"), gtag: /gtag|googletagmanager/.test(document.documentElement.outerHTML),
      clipboard: /clipboard|execCommand\(['"]copy/.test(document.documentElement.outerHTML), schema: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent)['@type']) };
  });
  report.total += r.words; report.totalNoNum += r.wordsNoNum;
  report.pages.push({ path, name, ceiling, ...r, over: r.words - ceiling });
}
// overflow sweep
for (const w of [320, 390, 768, 1024, 1440]) {
  const c = await browser.newContext({ viewport: { width: w, height: 800 } }); const p = await c.newPage();
  for (const path of [...PAGES.map((x) => x[0]), ...extra]) {
    await p.goto(base + path, { waitUntil: 'networkidle' });
    const o = await p.evaluate(() => {
      const vw = document.documentElement.clientWidth; const bad = [];
      if (document.documentElement.scrollWidth > vw) bad.push('page scrollWidth ' + document.documentElement.scrollWidth);
      document.querySelectorAll('main *, header *, footer *').forEach((el) => { const r = el.getBoundingClientRect(); if (r.width && (r.right > vw + 0.5 || r.left < -0.5) && getComputedStyle(el).position !== 'absolute' && !el.closest('.photo') && !el.closest('.hp') && !el.closest('.skip') && !el.closest('.sheet')) bad.push(el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '→' + Math.round(r.right)); });
      // text closer than 16px to an edge
      document.querySelectorAll('main p, main h1, main h2, main h3, main a, main label').forEach((el) => { const r = el.getBoundingClientRect(); if (r.width && el.closest('.wrap') && (r.left < 16 || vw - r.right < 16)) bad.push('edge ' + el.tagName + ' "' + el.textContent.trim().slice(0, 30) + '" ' + Math.round(r.left) + '/' + Math.round(vw - r.right)); });
      return bad.slice(0, 6);
    });
    if (o.length) report.overflow.push({ w, path, o });
  }
  await c.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
