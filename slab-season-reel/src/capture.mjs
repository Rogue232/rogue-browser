// Renders the phone-screen frames for every layer the timeline asks for.
// Usage: node src/capture.mjs [--frames 30,690,...]
import fs from 'fs';
import { chromium } from './pw.mjs';
import { layerKey, DPR } from './capture-keys.mjs';

const { frames, geo, beats } = JSON.parse(fs.readFileSync('build/frames.json', 'utf8'));
const OUT = 'build/screens';
fs.mkdirSync(OUT, { recursive: true });

const only = (() => { const i = process.argv.indexOf('--frames'); return i > 0 ? new Set(process.argv[i + 1].split(',').map(Number)) : null; })();
const wanted = frames.filter(f => !only || only.has(f.f));

const jobs = new Map();
for (const f of wanted) for (const l of [...(f.layers || []), ...(f.tear ? [f.tear] : [])]) {
  const k = layerKey(l); if (!jobs.has(k) && !fs.existsSync(`${OUT}/${k}.jpg`)) jobs.set(k, l);
}
console.log('layers to capture', jobs.size);

// Virtual clock: Monday Dec 14 2026, 9:58:27 PM ET at t = 0, advancing with the timeline.
const BASE = Date.UTC(2026, 11, 15, 2, 58, 27);
const initReal = `(() => {
  const RealDate = Date, BASE = ${BASE};
  class VDate extends RealDate { constructor(...a) { if (a.length === 0) super(BASE + (window.__vt || 0) * 1000); else super(...a); }
    static now() { return BASE + (window.__vt || 0) * 1000; } }
  window.Date = VDate; window.__noMailto = true;
  const born = new Map();
  window.__setTime = (vt) => {
    window.__vt = vt; if (window.__slabTick) window.__slabTick();
    for (const a of document.getAnimations()) {
      if (!born.has(a)) {
        const name = a.animationName || '';
        const inf = a.effect && a.effect.getTiming().iterations === Infinity;
        born.set(a, name === 'mq' ? ${beats.start - 0.55} : name === 'viewIn' ? ${beats.should - 0.05} : inf ? -3.1 : vt);
      }
      a.pause(); a.currentTime = Math.max(0, (vt - born.get(a)) * 1000);
    }
  };
})();`;

const b = await chromium.launch();
async function mk(file, init) {
  const ctx = await b.newContext({ viewport: { width: geo.css.w, height: geo.css.h }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  await p.goto('file://' + process.cwd() + '/' + file, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  return p;
}
const gp = await mk('sites/generic.html');
const rp = await mk('sites/real.html', initReal);
let route = 'home', formState = 'none';

async function setRoute(h) {
  if (route === h) return;
  await rp.evaluate(h => { location.hash = '#' + h; }, h);
  await rp.waitForFunction(h => !document.querySelector(`[data-view="${h}"]`).hidden, h);
  route = h;
}
async function setForm(state, press) {
  if (state !== formState) {
    await rp.evaluate(st => {
      const q = s => document.querySelector(s);
      q('#f-name').value = 'Jordan T.'; q('#f-contact').value = 'jt@example.com';
      q('input[name="deal"][value="Sell"]').checked = true;
      q('#f-price').value = '$400, or trade toward Pokémon';
      q('#f-cards').value = '2023 Prizm Wembanyama rookie, PSA 10';
      if (st === 'submitted') q('#reqForm').requestSubmit(); else q('#reqResult').hidden = true;
      document.activeElement && document.activeElement.blur();
    }, state);
    formState = state;
  }
  await rp.evaluate(pr => { const s = document.querySelector('#reqForm .btn-volt'); s.style.transform = pr ? 'translateY(1px) scale(.985)' : ''; s.style.background = pr ? 'var(--volt-hi)' : ''; }, !!press);
}

let n = 0; const t0 = Date.now();
const sorted = [...jobs.entries()].sort((a, b) => (a[1].vt || 0) - (b[1].vt || 0));
for (const [k, l] of sorted) {
  let p = gp;
  if (l.site === 'real') {
    p = rp;
    await setRoute(l.hash);
    if (l.hash === 'faq') await setForm(l.form, l.press);
    await rp.evaluate(vt => window.__setTime(vt), l.vt);
  }
  await p.evaluate(y => { document.scrollingElement.scrollTop = y; }, l.y);
  if (l.site === 'real') await rp.evaluate(vt => window.__setTime(vt), l.vt);
  await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await p.screenshot({ path: `${OUT}/${k}.jpg`, type: 'jpeg', quality: 93, caret: 'hide' });
  if (++n % 100 === 0) console.log(n, '/', jobs.size, ((Date.now() - t0) / n).toFixed(0) + 'ms each');
}
await b.close();
console.log('captured', n);
