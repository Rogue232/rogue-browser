// Composites every frame (phone, site layers, camera, glitch, captions, end card) to build/frames/.
// Usage: node src/compose.mjs [--frames 30,690,...] [--out dir] [--png]
import fs from 'fs';
import path from 'path';
import { chromium } from './pw.mjs';
import { layerKey } from './capture-keys.mjs';

const { frames, geo, beats } = JSON.parse(fs.readFileSync('build/frames.json', 'utf8'));
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const only = arg('--frames') ? new Set(arg('--frames').split(',').map(Number)) : null;
const OUT = arg('--out', 'build/frames');
const PNG = process.argv.includes('--png');
fs.mkdirSync(OUT, { recursive: true });
const root = process.cwd();
const src = l => 'file://' + path.join(root, 'build/screens', layerKey(l) + '.jpg');

const b = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const p = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
p.on('pageerror', e => console.error('pageerror', e.message));
await p.goto('file://' + root + '/src/compose.html');
await p.evaluate(([g, bt]) => { window.__geo = g; window.__beats = bt; return window.ready; }, [geo, beats]);
let n = 0; const t0 = Date.now();
for (const f of frames) {
  if (only && !only.has(f.f)) continue;
  const name = `${OUT}/f_${String(f.f).padStart(5, '0')}.${PNG ? 'png' : 'jpg'}`;
  if (!only && fs.existsSync(name)) continue;
  const fr = { ...f, layers: f.layers && f.layers.map(l => ({ src: src(l), w: l.w })), tearSrc: f.tear ? src(f.tear) : null };
  await p.evaluate(fr => window.render(fr), fr);
  await p.screenshot({ path: name, type: PNG ? 'png' : 'jpeg', ...(PNG ? {} : { quality: 95 }) });
  if (++n % 100 === 0) console.log(n, ((Date.now() - t0) / n).toFixed(0) + 'ms/frame');
}
await b.close();
console.log('composed', n);
