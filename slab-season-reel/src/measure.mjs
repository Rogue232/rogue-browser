// Measures element positions (document CSS px) on both sites at the phone viewport.
import { chromium } from './pw.mjs';
import fs from 'fs';
export const VIEW = { width: 390, height: 736 };
const root = process.cwd();
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: VIEW, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const p = await ctx.newPage();
const rect = `(el)=>{ if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.left,y:r.top+scrollY,w:r.width,h:r.height}; }`;
await p.goto('file://' + root + '/sites/generic.html', { waitUntil: 'networkidle' });
await p.evaluate(() => document.fonts.ready);
const generic = await p.evaluate(`(()=>{const R=${rect};const q=s=>document.querySelector(s);
  const p=[...document.querySelectorAll('.card p')][0]; const t=p.firstChild; const i=t.textContent.indexOf('[GRADE]');
  const rg=document.createRange(); rg.setStart(t,i); rg.setEnd(t,i+7); const gr=rg.getBoundingClientRect();
  const lg=q('.logo'); const t2=lg.firstChild; const r2=document.createRange(); r2.setStart(t2,0); r2.setEnd(t2,2); const sp=r2.getBoundingClientRect();
  return { doc: document.documentElement.scrollHeight, logo:R(lg), sparkle:{x:sp.left,y:sp.top+scrollY,w:sp.width,h:sp.height}, follow:R(q('nav .btn')), hero:R(q('.hero')),
   h1:R(q('.hero h1')), getStarted:R(q('.hero .btn.ghost')), heroImg:R(q('.hero img')), cards:R(q('#cards')),
   card1:R(q('.card')), grade1:{x:gr.left,y:gr.top+scrollY,w:gr.width,h:gr.height}, cards2:R(document.querySelectorAll('.card')[1]),
   why:R(document.querySelectorAll('section')[1]), cta:R(q('.cta')), footer:R(q('footer')) };})()`);
await p.goto('file://' + root + '/sites/real.html', { waitUntil: 'networkidle' });
await p.evaluate(() => document.fonts.ready);
const real = await p.evaluate(`(()=>{const R=${rect};const q=s=>document.querySelector(s);
  const slabs=[...document.querySelectorAll('#nextBreaks .slab')].map(R);
  return { doc: document.documentElement.scrollHeight, label:R(q('.label')), nav:R(q('.nav')), fan:R(q('.fan')), heroCard:R(q('#heroCard')),
   heroH:R(q('#home-h')), heroSub:R(q('.hero-sub')), actions:R(q('.hero-actions')), countbar:R(q('.countbar')), nextH:R(q('#next-h')), slabs,
   slabCats:[...document.querySelectorAll('#nextBreaks .sl-cat')].map(e=>e.textContent),
   pullsH:R(q('#pulls-h')), marquee:R(q('.marquee')), catsH:R(q('#cats-h')), cats:R(q('.cats')), howH:R(q('#howt-h')), dock:R(q('.dock')) };})()`);
await p.goto('file://' + root + '/sites/real.html#faq', { waitUntil: 'networkidle' });
await p.evaluate(() => { window.__noMailto = true; });
const faq = await p.evaluate(`(()=>{const R=${rect};const q=s=>document.querySelector(s);
  return { doc: document.documentElement.scrollHeight, form:R(q('.form-card')), formH:R(q('#req-h')), name:R(q('#f-name')), submit:R(q('#reqForm .btn-volt')), result:R(q('#reqResult')) };})()`);
fs.writeFileSync('build/layout.json', JSON.stringify({ view: VIEW, generic, real, faq }, null, 1));
console.log(JSON.stringify({ generic, real, faq }));
await b.close();
