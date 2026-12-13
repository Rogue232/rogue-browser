// Builds the per-frame plan for the reel from the edited voiceover's word timestamps.
// Everything downstream (site capture, compositor, audio cues) reads build/frames.json.
import fs from 'fs';

export const FPS = 30;
export const DUR = 55.5;
export const NF = Math.round(DUR * FPS);

// ---------- geometry (canvas px) ----------
export const GEO = {
  W: 1080, H: 1920,
  phone: { x: 100, y: 100, w: 880, h: 1740, r: 112 },
  screen: { x: 116, y: 116, w: 848, h: 1708, r: 96 },
  status: 108,                      // status bar height in canvas px
  css: { w: 390, h: 736 },          // site viewport in CSS px
};
GEO.k = GEO.screen.w / GEO.css.w;   // CSS px -> canvas px
GEO.siteY = GEO.screen.y + GEO.status;
export const vp2c = (x, y) => [GEO.screen.x + x * GEO.k, GEO.siteY + y * GEO.k];

// ---------- easing (Emil Kowalski curves) ----------
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = t => ((ax * t + bx) * t + cx) * t, sy = t => ((ay * t + by) * t + cy) * t;
  const dx = t => (3 * ax * t + 2 * bx) * t + cx;
  return x => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) { const e = sx(t) - x; const d = dx(t); if (Math.abs(e) < 1e-6 || !d) break; t -= e / d; }
    let lo = 0, hi = 1; for (let i = 0; i < 30 && Math.abs(sx(t) - x) > 1e-6; i++) { if (sx(t) < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return sy(t);
  };
}
export const ease = {
  out: bezier(0.23, 1, 0.32, 1),
  inOut: bezier(0.77, 0, 0.175, 1),
  drawer: bezier(0.32, 0.72, 0, 1),
  expoOut: bezier(0.16, 1, 0.3, 1),
  glide: bezier(0.65, 0, 0.35, 1),
  sine: x => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x))),
  lin: x => Math.min(1, Math.max(0, x)),
};
const clamp01 = x => Math.min(1, Math.max(0, x));
const lerp = (a, b, p) => a + (b - a) * p;
const prog = (t, t0, t1) => clamp01((t - t0) / (t1 - t0));

// seeded rng
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ---------- words ----------
const raw = JSON.parse(fs.readFileSync('audio/vo_words.json', 'utf8')).flatMap(s => s.words.map(w => ({ w: w.w.trim(), s: w.s, e: w.e })));
// Whisper pins a segment's first word to the segment start; correct "It" from the energy map.
const itIdx = raw.findIndex(w => w.w === 'it' && w.s > 27);
if (itIdx >= 0) raw[itIdx].s = 28.36;
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const CHUNKS = [
  'The worst mistake|your business can make|is trusting a 16-year-old|to vibe code you a website|that leads nowhere.',
  'He typed one prompt,|the AI said, “great idea,”|and built you the same website|it built for a dentist in Ohio.',
  'Purple gradient,|sparkle emoji in the logo,|five stars from customers|who don’t exist,',
  'a Get Started button|that starts nothing,|your phone number wrong,|your hours from two years ago.',
  'It doesn’t look like your business,|it looks like a screen saver.',
  'Now watch the same shop|built by somebody who|actually looked at the code.',
  'Same cards, same counter,|a website with a pulse.',
  'No more looking like a template.|Start looking like you,|because your business|should look like your business.',
].join('|').split('|');

export const WORDS = []; // display words with timing
export const CAPS = [];  // caption chunks {words:[idx], t0, t1}
{
  let wi = 0;
  for (const chunk of CHUNKS) {
    const idxs = [];
    for (const disp of chunk.split(' ')) {
      const target = norm(disp); let acc = ''; const start = raw[wi];
      let end = raw[wi];
      while (acc.length < target.length && wi < raw.length) { acc += norm(raw[wi].w); end = raw[wi]; wi++; }
      if (acc !== target) throw new Error(`caption align failed at "${disp}" got "${acc}"`);
      idxs.push(WORDS.length); WORDS.push({ text: disp, orig: disp, s: start.s, e: end.e });
    }
    const last = WORDS[idxs.at(-1)];
    last.text = last.text.replace(/[.,]([”’]?)$/, '$1').replace(/,”$/, '”');
    CAPS.push({ words: idxs });
  }
  for (const c of CAPS) c.t0 = Math.max(0, WORDS[c.words[0]].s - 0.12);
  for (let i = 0; i < CAPS.length; i++) {
    const c = CAPS[i];
    const next = CAPS[i + 1];
    const lastE = WORDS[c.words.at(-1)].e;
    c.t1 = next ? Math.min(next.t0, lastE + 0.5) : lastE + 0.45;
  }
}
const T = name => { // first display word whose text starts with name (case-insensitive), after optional index
  const w = WORDS.find(w => norm(w.orig) === norm(name)); if (!w) throw new Error('no word ' + name); return w.s;
};
const Tn = (name, nth) => WORDS.filter(w => norm(w.orig) === norm(name))[nth].s;

// ---------- key beats ----------
export const B = {
  nowhere: T('nowhere.'), leads: T('leads'),
  sameWeb: Tn('same', 0), ohioEnd: WORDS.find(w => w.orig === 'Ohio.').e,
  purple: T('Purple'), sparkle: T('sparkle'), five: T('five'), stars: T('stars'),
  getA: Tn('a', 3), starts: T('starts'), nothing: T('nothing,'), phone: T('phone'), hours: T('hours'),
  it: 28.36, screen: T('screen'), saverEnd: WORDS.find(w => w.orig === 'saver.').e,
  now: T('Now'), watch: T('watch'),
  codeEnd: WORDS.find(w => w.orig === 'code.').e,
  cards: Tn('same', 2), counter: Tn('same', 3), pulse: T('pulse.'), websiteP: Tn('website', 2),
  noMore: T('No'), template: T('template.'), start: T('Start'), because: T('because'), should: T('should'),
  bizEnd: WORDS.at(-1).e,
  sunstead: 47.82, websites: 48.66, prices: 50.66, dm: 52.02, preview: 52.82,
};
B.cut = B.watch;              // smash cut lands on "watch"
B.glitch0 = B.now - 0.06;

// ---------- layout ----------
const L = JSON.parse(fs.readFileSync('build/layout.json', 'utf8'));
const G = L.generic, R = L.real, F = L.faq;
const V = GEO.css.h;
const center = r => [r.x + r.w / 2, r.y + r.h / 2];

// ---------- Act 1: generic site scroll (janky) ----------
const jr = rng(7);
const ticks = [0]; { let t = 0; while (t < 40) { const r = jr(); t += r < 0.08 ? 0.26 : 0.066 + jr() * 0.1; ticks.push(t); } }
const jankT = t => { let lo = 0, hi = ticks.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ticks[m] <= t) lo = m; else hi = m - 1; } return ticks[lo]; };

const gMax = G.doc - V;
const yGrade = G.grade1.y - 400;
const yGet = G.getStarted.y - 400;
const yFoot = gMax;
const yCta = Math.min(gMax, G.cta.y + G.cta.h / 2 - V * 0.5);
const GSEG = [ // [t0, t1, y0, y1, easing]
  [2.0, 6.0, 0, 330, ease.sine],
  [7.2, 11.7, 330, 1430, ease.sine],
  [11.8, 14.6, 1430, 1760, ease.lin],       // stutter zone
  [14.82, 14.98, 1760, 0, ease.lin],         // janky snap back to top for "purple gradient"
  [17.98, 18.32, 0, yGrade, ease.inOut],
  [20.78, 21.12, yGrade, yGet, ease.inOut],
  [23.9, 24.2, yGet, yFoot, ease.inOut],
  [27.9, 28.3, yFoot, yCta, ease.sine],
];
function genericY(t) {
  const tq = jankT(t);
  let y = 0;
  for (const [t0, t1, y0, y1, e] of GSEG) { if (tq >= t0) y = lerp(y0, y1, e(prog(tq, t0, t1))); }
  // stutter: scroll hiccups back and forth on "the same website it built for a dentist in Ohio"
  if (t >= B.sameWeb && t < B.ohioEnd + 0.1) {
    const k = Math.floor((t - B.sameWeb) * 30);
    const r = rng(1000 + Math.floor(k / 3))();
    if (r < 0.28) y -= 18 + r * 60;
  }
  return Math.max(0, Math.min(gMax, y));
}

// ---------- Act 2: real site scroll (smooth) ----------
const yHero = 272;
const yFan = 162;
const yCount = R.countbar.y + R.countbar.h / 2 - 330;
const yNext = R.nextH.y - 86;
const yDowntown = R.slabs[1].y - 84;
const yPulls = R.pullsH.y - 86;
const yCats = R.catsH.y - 76;
const yForm0 = F.submit.y - 340;
const yForm1 = F.submit.y - 250;
const RSEG = [ // [t0, t1, y0, y1, easing]  (home view)
  [B.cut, B.cut + 1.15, 1720, yHero, ease.expoOut],
  [B.cut + 1.15, B.cards - 0.2, yHero, yHero + 18, ease.sine],
  [B.cards - 0.18, B.cards + 0.42, yHero + 18, yFan, ease.glide],
  [B.counter - 0.24, B.counter + 0.5, yFan, yCount, ease.glide],
  [B.noMore - 0.2, B.noMore + 0.5, yCount, yNext, ease.glide],
  [B.noMore + 0.62, B.noMore + 1.3, yNext, yDowntown, ease.glide],
  [B.noMore + 1.3, B.start - 0.2, yDowntown, yDowntown + 14, ease.sine],
  [B.start - 0.2, B.start + 0.48, yDowntown + 14, yPulls, ease.glide],
  [B.because - 0.22, B.because + 0.45, yPulls, yCats, ease.glide],
  [B.because + 0.42, B.should + 0.2, yCats, yCats + 40, ease.sine],
];
function realY(t) { let y = 1720; for (const [t0, t1, y0, y1, e] of RSEG) if (t >= t0) y = lerp(y0, y1, e(prog(t, t0, t1))); return y; }
const FORM_CUT = B.should - 0.05;           // cross-dissolve (with blur) into the sell / trade form
const XF = 0.2;
const tPress = B.should + 0.62, tResult = tPress + 0.14;
function formY(t) { return lerp(yForm0, yForm1, ease.inOut(prog(t, tResult + 0.25, tResult + 0.95))); }

// ---------- camera ----------
// punch: zoom toward an element, pulling it toward a target point; ease-out in, ease-in-out release
const PUNCH = [];
const punch = (t, hold, s, rect, pull = 0.35, tin = 0.13, tout = 0.3) => PUNCH.push({ t, t1: t + hold, s, c: center(rect), pull, tin, tout });
// Act 1 roast punches (CSS coords are viewport coords at the scroll position at that moment)
punch(B.purple, 1.05, 1.12, { x: 0, y: 77, w: 390, h: 520 }, 0.0);
punch(B.sparkle, 1.5, 1.75, { x: G.sparkle.x, y: G.sparkle.y, w: G.sparkle.w, h: G.sparkle.h }, 0.55);
punch(B.stars + 0.05, 2.1, 1.6, { x: G.grade1.x, y: G.grade1.y - yGrade, w: G.grade1.w, h: G.grade1.h }, 0.5);
punch(B.starts, 1.25, 1.32, { x: G.getStarted.x, y: G.getStarted.y - yGet, w: G.getStarted.w, h: G.getStarted.h }, 0.45);
punch(B.phone + 0.04, 1.7, 1.5, { x: 20, y: G.footer.y - yFoot + 30, w: 350, h: 40 }, 0.5, 0.13, 0.2);
punch(B.hours - 0.02, 1.62, 1.62, { x: 20, y: G.footer.y - yFoot + 30, w: 350, h: 40 }, 0.5, 0.13, 0.28);
const DRIFT = [ // slow pushes [t0,t1,s0,s1,rect,pull,easing]
  [0, 2.0, 1.0, 1.025, { x: 0, y: 0, w: 390, h: V }, 0, ease.sine],
  [0, 2.0, 1.0, 1.0, null],
  [B.it - 0.05, B.cut, 1.0, 1.32, { x: G.cta.x, y: G.cta.y - yCta, w: G.cta.w, h: G.cta.h }, 0.2, ease.sine],
  [B.cards + 0.2, B.counter - 0.25, 1.0, 1.07, { x: R.heroCard.x, y: R.heroCard.y - yFan, w: R.heroCard.w, h: R.heroCard.h }, 0.2, ease.inOut],
  [B.websiteP - 0.1, B.noMore - 0.2, 1.0, 1.09, { x: R.countbar.x, y: R.countbar.y - yCount, w: R.countbar.w, h: R.countbar.h }, 0.25, ease.inOut],
];
const SC = GEO;
function camera(t) {
  let s = 1, fx = SC.W / 2, fy = SC.H / 2, pull = 0, tgt = [SC.W / 2, 860];
  // drifts (with release)
  for (const d of DRIFT) {
    const [t0, t1, s0, s1, rect, pl, e] = d; if (!rect) continue;
    if (t >= t0 && t < t1 + 0.45) {
      const p = t < t1 ? e(prog(t, t0, t1)) : 1;
      let ss = lerp(s0, s1, p);
      if (t >= t1) ss = lerp(s1, 1, ease.inOut(prog(t, t1, t1 + 0.45)));
      if (t1 === B.cut && t >= t1) ss = s1; // hard cut keeps the scale until the cut
      const [cx, cy] = vp2c(...center(rect));
      s = ss; fx = cx; fy = cy; pull = pl * ((ss - 1) / Math.max(1e-6, s1 - 1));
    }
  }
  if (t >= B.cut) { /* drift into the cut is cancelled by the cut */ if (t < B.cut + 0.01) { s = 1; } }
  for (const p of PUNCH) {
    if (t >= p.t && t < p.t1 + p.tout) {
      const a = t < p.t1 ? ease.out(prog(t, p.t, p.t + p.tin)) : 1 - ease.inOut(prog(t, p.t1, p.t1 + p.tout));
      const [cx, cy] = vp2c(...p.c);
      s = 1 + (p.s - 1) * a; fx = cx; fy = cy; pull = p.pull * a;
    }
  }
  // C: where the focus point ends up on canvas
  const C = [lerp(fx, tgt[0], pull), lerp(fy, tgt[1], pull)];
  return { s: +s.toFixed(5), fx, fy, cx: C[0], cy: C[1] };
}

// ---------- touches ----------
const TOUCH = [
  { a: B.leads - 0.45, at: B.leads + 0.02, up: B.leads + 0.14, gone: B.nowhere + 0.95, from: [300, 330], to: center({ ...G.follow }), tip: true },
  { a: B.getA + 0.15, at: B.getA + 1.05, up: B.getA + 1.2, gone: B.phone - 0.4, from: [250, 560], to: center({ ...G.getStarted, y: G.getStarted.y - yGet }) },
  { a: FORM_CUT + 0.12, at: tPress, up: tPress + 0.12, gone: tPress + 0.75, from: [300, 560], to: center({ ...F.submit, y: F.submit.y - yForm0 }), real: true },
];
function touch(t) {
  for (const k of TOUCH) {
    if (t < k.a || t > k.gone) continue;
    const move = ease.inOut(prog(t, k.a + 0.08, k.at - 0.05));
    const x = lerp(k.from[0], k.to[0], move), y = lerp(k.from[1], k.to[1], move);
    const op = Math.min(ease.out(prog(t, k.a, k.a + 0.18)), 1 - ease.out(prog(t, k.gone - 0.25, k.gone)));
    const press = t >= k.at && t < k.up ? ease.out(prog(t, k.at, k.at + 0.08)) : t >= k.up ? 1 - ease.out(prog(t, k.up, k.up + 0.12)) : 0;
    const ripple = t >= k.at ? prog(t, k.at, k.at + 0.5) : -1;
    const tip = k.tip && t >= k.up + 0.04 ? Math.min(ease.out(prog(t, k.up + 0.04, k.up + 0.2)), 1 - ease.out(prog(t, k.gone - 0.25, k.gone))) : 0;
    return { x, y, op, press, ripple, tip, tipAnchor: k.tip ? [G.follow.x + G.follow.w, G.follow.y + G.follow.h] : null };
  }
  return null;
}

// ---------- glitch ----------
function glitch(t) {
  // hard glitch into the cut
  if (t >= B.glitch0 && t < B.cut) {
    const p = prog(t, B.glitch0, B.cut);
    return { g: 0.25 + 0.75 * p * p, seed: Math.floor(t * 30), tear: p > 0.55 };
  }
  // one-frame aftershock right after the cut
  if (t >= B.cut && t < B.cut + 1 / 30) return { g: 0.35, seed: 999, tear: false };
  // slight stutter glitch on "the same website it built for a dentist in Ohio"
  if (t >= B.sameWeb && t < B.ohioEnd) {
    const k = Math.floor((t - B.sameWeb) * 30); const r = rng(500 + k)();
    if (r < 0.16) return { g: 0.06 + r * 0.5, seed: k, tear: false };
  }
  return null;
}

// ---------- end card ----------
const END = { t: B.sunstead - 0.02 };

// ---------- frames ----------
export function buildFrames() {
  const frames = [];
  for (let f = 0; f < NF; f++) {
    const t = f / FPS;
    const fr = { f, t: +t.toFixed(4) };
    // screens (layers with weights; subframes average for motion blur)
    if (t < B.cut) {
      fr.site = 'generic';
      fr.layers = [{ site: 'generic', y: genericY(t), w: 1 }];
    } else if (t < END.t + 0.5) {
      fr.site = 'real';
      const sub = (fn, extra) => {
        const y0 = fn(t), y1 = fn(t + 1 / FPS);
        // 180-degree shutter: enough subframes that ghosts sit ~1.2 CSS px apart (reads as blur, not copies)
        const d = Math.abs(y1 - y0) * 0.5;
        const n = d < 3 ? 1 : Math.min(16, Math.ceil(d / 1.2));
        const out = [];
        for (let i = 0; i < n; i++) { const ts = n === 1 ? t : t + ((i + 0.5) / n - 0.5) * 0.5 / FPS; out.push({ site: 'real', y: fn(ts), vt: +ts.toFixed(4), w: 1 / n, ...extra }); }
        return out;
      };
      const home = sub(realY, { hash: 'home' });
      const formState = t >= tResult ? 'submitted' : 'filled';
      const form = sub(formY, { hash: 'faq', form: formState, press: t >= tPress && t < tPress + 0.12 });
      if (t < FORM_CUT) fr.layers = home;
      else if (t < FORM_CUT + XF) {
        const a = ease.sine(prog(t, FORM_CUT, FORM_CUT + XF));
        fr.layers = [...home.map(l => ({ ...l, w: l.w * (1 - a) })), ...form.map(l => ({ ...l, w: l.w * a }))];
        fr.blur = Math.sin(Math.PI * a) * 6;
      } else fr.layers = form;
    }
    fr.cam = camera(t);
    fr.touch = touch(t);
    fr.glitch = glitch(t);
    if (fr.glitch && fr.glitch.tear) fr.tear = { site: 'real', hash: 'home', y: 1720, vt: B.cut, w: 1 };
    // captions
    const ci = CAPS.findIndex(c => t >= c.t0 && t < c.t1);
    if (ci >= 0 && t < B.sunstead - 0.05) {
      const c = CAPS[ci];
      fr.cap = {
        i: ci, enter: +prog(t, c.t0, c.t0 + 0.16).toFixed(3), exit: +prog(t, c.t1 - 0.08, c.t1).toFixed(3),
        words: c.words.map(wi => { const w = WORDS[wi]; return [w.text, t >= w.e ? 2 : t >= w.s - 0.03 ? 1 : 0]; }),
      };
    }
    // end card
    if (t >= END.t) fr.end = +(t - END.t).toFixed(4);
    fr.act = t < B.cut ? 1 : 2;
    frames.push(fr);
  }
  return frames;
}

if (process.argv[1] && process.argv[1].endsWith('timeline.mjs')) {
  const frames = buildFrames();
  fs.mkdirSync('build', { recursive: true });
  fs.writeFileSync('build/frames.json', JSON.stringify({ fps: FPS, dur: DUR, geo: GEO, beats: B, frames }));
  const map = {
    fps: FPS, duration_s: DUR, frames: NF,
    voiceover: 'audio/voiceover_edited.wav (timeline t=0 is the first sample; speech starts at 0.10 s)',
    beats: Object.fromEntries(Object.entries(B).map(([k, v]) => [k, +v.toFixed(3)])),
    captions: CAPS.map(c => ({ t0: +c.t0.toFixed(3), t1: +c.t1.toFixed(3), text: c.words.map(i => WORDS[i].text).join(' ') })),
    words: WORDS.map(w => ({ text: w.text, s: +w.s.toFixed(3), e: +w.e.toFixed(3) })),
    act1_scroll_segments: GSEG.map(([t0, t1, y0, y1]) => ({ t0, t1, y0: Math.round(y0), y1: Math.round(y1) })),
    act2_scroll_segments: RSEG.map(([t0, t1, y0, y1]) => ({ t0: +t0.toFixed(3), t1: +t1.toFixed(3), y0: Math.round(y0), y1: Math.round(y1) })),
    punches: PUNCH.map(p => ({ t: +p.t.toFixed(3), until: +p.t1.toFixed(3), scale: p.s })),
    form: { cut: +FORM_CUT.toFixed(3), press: +tPress.toFixed(3), success: +tResult.toFixed(3) },
    end_card: { start: +END.t.toFixed(3) },
  };
  fs.writeFileSync('timing-map.json', JSON.stringify(map, null, 1));
  const keys = new Set(frames.flatMap(f => (f.layers || []).map(l => JSON.stringify(l))));
  console.log('frames', NF, 'beats', JSON.stringify(map.beats));
}
