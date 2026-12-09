// Usage: node tools/shoot.mjs <baseURL> <outDir>
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || 'playwright');
import fs from 'node:fs';
const [base, out] = process.argv.slice(2);
const pages = [['home','/'],['services','/services/'],['work','/work/'],['about','/about/'],['contact','/contact/'],['crew','/contact/crew/'],['subcontractors','/contact/subcontractors/']];
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const [w,h] of [[390,844],[1440,900]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const [name, path] of pages) {
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 40)); } window.scrollTo(0, 0); });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: true });
  }
  await ctx.close();
}
await browser.close();
console.log('done', out);
