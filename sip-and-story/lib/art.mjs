// Ink line-art drawn in the language of the shop's mural: brick patches,
// potted plants, the arched yellow window, the street lamp.
// Everything is generated at build time with a seeded random so the lines
// wobble like brushwork but come out identical on every build.
//
// Classes:  .i-s  a stroke that can "draw itself" (pathLength=1)
//           .i-f  a filled shape that fades in after the strokes
//           .glow panes and globes that light up when the shop is open

const f = (n) => +n.toFixed(1);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A tiny drawing context: collects elements and numbers them for stagger.
function pen(seed = 1) {
  const r = rng(seed);
  const out = [];
  let i = 0;
  const j = (amt) => (r() - 0.5) * 2 * amt;
  return {
    r,
    j,
    out,
    stroke(d, w = 3, extra = '') {
      out.push(`<path class="i-s" pathLength="1" d="${d}" stroke-width="${w}" style="--i:${i++}" ${extra}/>`);
    },
    fill(d, color, { stroke = true, w = 3, cls = '' } = {}) {
      out.push(
        `<path class="i-f ${cls}" d="${d}" fill="${color}" ${stroke ? `stroke="currentColor" stroke-width="${w}"` : 'stroke="none"'} style="--i:${i++}"/>`
      );
    },
    raw(s) {
      out.push(s);
    },
    skip(n = 1) {
      i += n;
    },
    // a nearly straight line with a slight hand-drawn bow
    line(x1, y1, x2, y2, bow = 1.6) {
      const mx = (x1 + x2) / 2 + j(bow);
      const my = (y1 + y2) / 2 + j(bow);
      return `M${f(x1)} ${f(y1)}Q${f(mx)} ${f(my)} ${f(x2)} ${f(y2)}`;
    },
  };
}

function svg(viewBox, body, { cls = '', label = '' } = {}) {
  const [, , w, h] = viewBox.split(' ').map(Number);
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true" focusable="false"';
  return `<svg class="ink ${cls}" viewBox="${viewBox}" width="${w}" height="${h}" ${a11y} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

/* ---------- bricks ---------- */

// Adds a patch of bricks to a pen. `keep(nx, ny, row)` decides which bricks
// survive, which is what gives each patch its crumbling silhouette.
function addBricks(p, { x = 0, y = 0, w, h, bw = 64, bh = 26, gap = 8, keep = () => true, sw = 4, jitter = 2.2, avoid = [] }) {
  const rows = Math.floor((h + gap) / (bh + gap));
  for (let row = 0; row < rows; row++) {
    const by = y + row * (bh + gap);
    let bx = x - (row % 2 ? bw * (0.35 + p.r() * 0.3) : p.r() * 8);
    while (bx < x + w) {
      const width = bw * (0.78 + p.r() * 0.5);
      const x1 = Math.max(bx, x);
      const x2 = Math.min(bx + width, x + w);
      bx += width + gap;
      if (x2 - x1 < bw * 0.3) continue;
      const nx = ((x1 + x2) / 2 - x) / w;
      const ny = (by + bh / 2 - y) / h;
      if (avoid.some(([ax1, ax2, ay = -1e9]) => x2 > ax1 && x1 < ax2 && by + bh > ay)) continue;
      if (!keep(nx, ny, row, p.r)) continue;
      const c = [
        [x1, by],
        [x2, by],
        [x2, by + bh],
        [x1, by + bh],
      ].map(([px, py]) => [f(px + p.j(jitter)), f(py + p.j(jitter))]);
      p.stroke(`M${c[0]}L${c[1]}L${c[2]}L${c[3]}Z`, sw);
    }
  }
}

// keep-functions for patch silhouettes
const crumble = {
  // solid at the left edge, breaking up toward the right
  fromLeft: (reach = 0.85) => (nx, ny, row, r) => nx + (r() - 0.5) * 0.5 < reach - Math.abs(ny - 0.5) * 0.5,
  fromRight: (reach = 0.85) => (nx, ny, row, r) => 1 - nx + (r() - 0.5) * 0.5 < reach - Math.abs(ny - 0.5) * 0.5,
  // climbs out of a bottom-left corner
  cornerBL: (nx, ny, row, r) => nx * 0.9 + (1 - ny) * 0.9 + (r() - 0.5) * 0.3 < 0.82,
  cornerBR: (nx, ny, row, r) => (1 - nx) * 0.9 + (1 - ny) * 0.9 + (r() - 0.5) * 0.3 < 0.82,
  cornerTL: (nx, ny, row, r) => nx * 0.9 + ny * 0.9 + (r() - 0.5) * 0.3 < 0.8,
  cornerTR: (nx, ny, row, r) => (1 - nx) * 0.9 + ny * 0.9 + (r() - 0.5) * 0.3 < 0.8,
  scatter: (density = 0.55) => (nx, ny, row, r) => r() < density,
};

export function brickPatch({ w = 420, h = 150, shape = 'fromLeft', seed = 7, cls = '', bw, bh, gap, sw } = {}) {
  const p = pen(seed);
  const keep = ['fromLeft', 'fromRight', 'scatter'].includes(shape) ? crumble[shape]() : crumble[shape];
  addBricks(p, { x: 4, y: 4, w: w - 8, h: h - 8, keep, ...(bw && { bw }), ...(bh && { bh }), ...(gap && { gap }), ...(sw && { sw }) });
  return svg(`0 0 ${w} ${h}`, p.out.join(''), { cls: `ink--bricks ${cls}` });
}

/* ---------- pots and plants ---------- */

function addPot(p, cx, top, { w = 84, h = 72, color = 'var(--copper)', band = 'zigzag' } = {}) {
  const rimH = 15;
  const half = w / 2;
  const body = `M${f(cx - half + 6)} ${f(top + rimH)}L${f(cx + half - 6)} ${f(top + rimH)}L${f(cx + half - 17 + p.j(1.5))} ${f(top + h)}L${f(cx - half + 17 + p.j(1.5))} ${f(top + h)}Z`;
  const rim = `M${f(cx - half + p.j(1))} ${f(top + p.j(1))}L${f(cx + half + p.j(1))} ${f(top + p.j(1))}L${f(cx + half - 2)} ${f(top + rimH)}L${f(cx - half + 2)} ${f(top + rimH)}Z`;
  p.fill(body, color);
  p.fill(rim, color);
  const by = top + rimH + (h - rimH) * 0.42;
  if (band === 'zigzag') {
    let d = `M${f(cx - half + 13)} ${f(by + 7)}`;
    const n = 7;
    const step = (w - 26) / n;
    for (let k = 1; k <= n; k++) d += `L${f(cx - half + 13 + step * k - step / 2)} ${f(by - 7 + p.j(1))}L${f(cx - half + 13 + step * k)} ${f(by + 7 + p.j(1))}`;
    p.stroke(d, 2.4);
  } else if (band === 'cross') {
    for (let k = -1; k <= 1; k++) {
      const x = cx + k * (w * 0.24);
      p.stroke(`M${f(x - 6)} ${f(by - 6)}L${f(x + 6)} ${f(by + 6)}M${f(x + 6)} ${f(by - 6)}L${f(x - 6)} ${f(by + 6)}`, 2.4);
    }
  } else if (band === 'line') {
    p.stroke(p.line(cx - half + 12, by, cx + half - 12, by), 2.4);
  }
}

function addShrub(p, cx, base, { height = 170, spread = 70, stems = 5 } = {}) {
  for (let s = 0; s < stems; s++) {
    const t = stems === 1 ? 0.5 : s / (stems - 1);
    const tx = cx + (t - 0.5) * 2 * spread + p.j(8);
    const ty = base - height * (0.72 + 0.28 * Math.sin(t * Math.PI)) + p.j(8);
    const qx = cx + (t - 0.5) * spread * 0.5;
    const qy = base - height * 0.45;
    p.stroke(`M${f(cx + (t - 0.5) * 14)} ${f(base)}Q${f(qx)} ${f(qy)} ${f(tx)} ${f(ty)}`, 2.6);
    const leaves = 7;
    for (let k = 1; k <= leaves; k++) {
      const u = 0.22 + (k / leaves) * 0.78;
      const x = (1 - u) * (1 - u) * (cx + (t - 0.5) * 14) + 2 * (1 - u) * u * qx + u * u * tx;
      const y = (1 - u) * (1 - u) * base + 2 * (1 - u) * u * qy + u * u * ty;
      const side = k % 2 ? 1 : -1;
      const ang = -90 + (t - 0.5) * 70 + side * 58 + p.j(12);
      const lx = x + Math.cos((ang * Math.PI) / 180) * 9;
      const ly = y + Math.sin((ang * Math.PI) / 180) * 9;
      p.raw(
        `<ellipse class="i-f" cx="${f(lx)}" cy="${f(ly)}" rx="9.5" ry="5.6" transform="rotate(${f(ang)} ${f(lx)} ${f(ly)})" fill="var(--green)" stroke="currentColor" stroke-width="2" style="--i:${Math.round(k + s * 2)}"/>`
      );
    }
  }
}

function addAloe(p, cx, base, { height = 110, blades = 7, spread = 62 } = {}) {
  const order = [...Array(blades).keys()].sort((a, b) => Math.abs(b - (blades - 1) / 2) - Math.abs(a - (blades - 1) / 2));
  for (const k of order) {
    const t = k / (blades - 1);
    const ang = (-90 + (t - 0.5) * 2 * spread + p.j(5)) * (Math.PI / 180);
    const len = height * (0.7 + 0.3 * Math.sin(t * Math.PI)) + p.j(8);
    const tx = cx + Math.cos(ang) * len;
    const ty = base + Math.sin(ang) * len;
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    const wd = 9;
    const bx = cx + (t - 0.5) * 30;
    const d = `M${f(bx - nx * wd)} ${f(base - ny * wd * 0.2)}Q${f((bx + tx) / 2 - nx * wd * 1.3)} ${f((base + ty) / 2 - ny * wd * 1.3)} ${f(tx)} ${f(ty)}Q${f((bx + tx) / 2 + nx * wd * 1.3)} ${f((base + ty) / 2 + ny * wd * 1.3)} ${f(bx + nx * wd)} ${f(base + ny * wd * 0.2)}Z`;
    p.fill(d, 'var(--green)', { w: 2.4 });
  }
}

function addCactus(p, cx, base, { height = 170 } = {}) {
  const top = base - height;
  p.stroke(`M${f(cx)} ${f(base)}L${f(cx + p.j(2))} ${f(top)}`, 24);
  p.stroke(`M${f(cx)} ${f(base - height * 0.42)}L${f(cx - 34)} ${f(base - height * 0.42)}L${f(cx - 36)} ${f(base - height * 0.78)}`, 15);
  p.stroke(`M${f(cx)} ${f(base - height * 0.28)}L${f(cx + 32)} ${f(base - height * 0.28)}L${f(cx + 34)} ${f(base - height * 0.62)}`, 15);
}

function addPedestal(p, cx, top, { w = 96, h = 120 } = {}) {
  addBricks(p, { x: cx - w / 2, y: top, w, h, bw: 44, bh: 22, gap: 6, jitter: 1.6 });
  p.stroke(p.line(cx - w / 2 - 10, top - 5, cx + w / 2 + 10, top - 5), 3.4);
}

export function plant(kind = 'shrub', { pedestal = false, seed = 3, cls = '' } = {}) {
  const p = pen(seed);
  const cx = 110;
  const potTop = 196;
  const potH = 72;
  const pedH = pedestal ? 128 : 0;
  if (kind === 'shrub') {
    addShrub(p, cx, potTop + 2);
    addPot(p, cx, potTop, { band: 'zigzag' });
  } else if (kind === 'aloe') {
    addAloe(p, cx, potTop + 4);
    addPot(p, cx, potTop, { band: 'cross', color: 'var(--burgundy-soft)' });
  } else if (kind === 'cactus') {
    addCactus(p, cx, potTop + 2);
    addPot(p, cx, potTop, { band: 'line' });
  } else if (kind === 'sprout') {
    addAloe(p, cx, potTop + 4, { height: 70, blades: 5, spread: 48 });
    addPot(p, cx, potTop, { band: 'zigzag', w: 70, h: 60 });
  }
  if (pedestal) addPedestal(p, cx, potTop + potH + 8, { h: pedH - 10 });
  return svg(`0 0 220 ${potTop + potH + pedH + 6}`, p.out.join(''), { cls: `ink--plant ${cls}` });
}

/* ---------- the arched window ---------- */

function addArchWindow(p, ox = 0, oy = 0) {
  const X = (n) => f(n + ox);
  const Y = (n) => f(n + oy);
  // outer and inner arch
  p.stroke(`M${X(30)} ${Y(300)}V${Y(130)}A100 100 0 0 1 ${X(230)} ${Y(130)}V${Y(300)}`, 4);
  p.stroke(`M${X(50)} ${Y(300)}V${Y(132)}A80 80 0 0 1 ${X(210)} ${Y(132)}V${Y(300)}`, 3);
  // brick voussoirs around the arch
  for (let a = 180; a <= 360; a += 15) {
    const rad = (a * Math.PI) / 180;
    const cx = 130;
    const cy = 131;
    p.stroke(`M${X(cx + Math.cos(rad) * 82)} ${Y(cy + Math.sin(rad) * 82)}L${X(cx + Math.cos(rad) * 98 + p.j(1))} ${Y(cy + Math.sin(rad) * 98 + p.j(1))}`, 2.4);
  }
  for (let y = 162; y < 300; y += 30) {
    p.stroke(`M${X(31)} ${Y(y)}H${X(49)}`, 2.4);
    p.stroke(`M${X(211)} ${Y(y)}H${X(229)}`, 2.4);
  }
  // fanlight with scrollwork, as painted over the shop door
  p.stroke(`M${X(50)} ${Y(150)}H${X(210)}`, 3);
  p.stroke(`M${X(130)} ${Y(146)}C${X(130)} ${Y(112)} ${X(96)} ${Y(98)} ${X(88)} ${Y(118)}C${X(83)} ${Y(132)} ${X(102)} ${Y(138)} ${X(106)} ${Y(126)}C${X(108)} ${Y(119)} ${X(99)} ${Y(116)} ${X(97)} ${Y(122)}`, 2.6);
  p.stroke(`M${X(130)} ${Y(146)}C${X(130)} ${Y(112)} ${X(164)} ${Y(98)} ${X(172)} ${Y(118)}C${X(177)} ${Y(132)} ${X(158)} ${Y(138)} ${X(154)} ${Y(126)}C${X(152)} ${Y(119)} ${X(161)} ${Y(116)} ${X(163)} ${Y(122)}`, 2.6);
  p.stroke(`M${X(130)} ${Y(104)}C${X(122)} ${Y(92)} ${X(110)} ${Y(96)} ${X(114)} ${Y(106)}M${X(130)} ${Y(104)}C${X(138)} ${Y(92)} ${X(150)} ${Y(96)} ${X(146)} ${Y(106)}`, 2.4);
  p.stroke(`M${X(66)} ${Y(146)}C${X(62)} ${Y(132)} ${X(72)} ${Y(124)} ${X(78)} ${Y(132)}M${X(194)} ${Y(146)}C${X(198)} ${Y(132)} ${X(188)} ${Y(124)} ${X(182)} ${Y(132)}`, 2.4);
  // the two yellow shutters
  for (const x of [64, 136]) {
    p.fill(`M${X(x + p.j(1))} ${Y(166)}L${X(x + 60)} ${Y(166 + p.j(1))}L${X(x + 60)} ${Y(286)}L${X(x)} ${Y(286)}Z`, 'var(--glow)', { cls: 'glow', w: 3 });
    p.stroke(`M${X(x + 30)} ${Y(167)}V${Y(285)}`, 2.6);
    p.stroke(`M${X(x + 1)} ${Y(206)}H${X(x + 59)}M${X(x + 1)} ${Y(246)}H${X(x + 59)}`, 2.6);
  }
  // sill
  p.stroke(`M${X(18)} ${Y(301)}H${X(242)}`, 5);
  p.stroke(`M${X(28)} ${Y(314)}H${X(232)}`, 3);
}

export function archWindow({ seed = 11, cls = '', label = '' } = {}) {
  const p = pen(seed);
  addArchWindow(p);
  return svg('0 0 260 324', p.out.join(''), { cls: `ink--window ${cls}`, label });
}

/* ---------- the street lamp ---------- */

function addLamp(p, ox = 0, oy = 0) {
  const X = (n) => f(n + ox);
  const Y = (n) => f(n + oy);
  p.stroke(`M${X(80)} ${Y(404)}V${Y(128)}`, 7);
  p.stroke(`M${X(54)} ${Y(408)}H${X(106)}`, 6);
  p.stroke(`M${X(64)} ${Y(404)}L${X(71)} ${Y(372)}H${X(89)}L${X(96)} ${Y(404)}`, 4);
  p.stroke(`M${X(72)} ${Y(330)}H${X(88)}M${X(72)} ${Y(322)}H${X(88)}`, 3);
  // scroll arms
  p.stroke(`M${X(80)} ${Y(186)}C${X(60)} ${Y(186)} ${X(36)} ${Y(180)} ${X(36)} ${Y(158)}`, 4);
  p.stroke(`M${X(80)} ${Y(186)}C${X(100)} ${Y(186)} ${X(124)} ${Y(180)} ${X(124)} ${Y(158)}`, 4);
  p.stroke(`M${X(80)} ${Y(210)}C${X(64)} ${Y(210)} ${X(54)} ${Y(202)} ${X(56)} ${Y(194)}C${X(58)} ${Y(187)} ${X(67)} ${Y(190)} ${X(64)} ${Y(196)}`, 2.6);
  p.stroke(`M${X(80)} ${Y(210)}C${X(96)} ${Y(210)} ${X(106)} ${Y(202)} ${X(104)} ${Y(194)}C${X(102)} ${Y(187)} ${X(93)} ${Y(190)} ${X(96)} ${Y(196)}`, 2.6);
  // globes
  const globe = (cx, cy, r) =>
    p.raw(`<circle class="i-f glow" cx="${X(cx)}" cy="${Y(cy)}" r="${r}" fill="var(--glow)" stroke="currentColor" stroke-width="3" style="--i:14"/>`);
  globe(36, 138, 19);
  globe(124, 138, 19);
  globe(80, 100, 24);
  p.stroke(`M${X(26)} ${Y(158)}H${X(46)}M${X(114)} ${Y(158)}H${X(134)}M${X(68)} ${Y(126)}H${X(92)}`, 4);
  p.stroke(`M${X(80)} ${Y(76)}V${Y(62)}`, 4);
}

export function lamp({ seed = 5, cls = '' } = {}) {
  const p = pen(seed);
  addLamp(p);
  return svg('0 0 160 414', p.out.join(''), { cls: `ink--lamp ${cls}` });
}

/* ---------- the row of cross marks painted above the storefront ---------- */

export function crossRow({ count = 16, seed = 21, cls = '' } = {}) {
  const p = pen(seed);
  const step = 46;
  for (let k = 0; k < count; k++) {
    const x = 22 + k * step + p.j(2);
    const flip = k % 2 ? -1 : 1;
    p.stroke(`M${f(x)} ${f(6 + p.j(1.5))}V${f(28)}q0 7 ${f(-6 * flip)} 6`, 4);
    p.stroke(`M${f(x - 9)} ${f(16 + p.j(1.5))}h18`, 4);
  }
  return svg(`0 0 ${count * step} 42`, p.out.join(''), { cls: `ink--crosses ${cls}` });
}

/* ---------- a gold bow, like the ones along the top of the shelves ---------- */

export function bow({ cls = '' } = {}) {
  const body = [
    `<path class="i-f" d="M60 44C34 12 6 22 12 44C17 62 44 58 60 44Z" fill="var(--brass)" stroke="currentColor" stroke-width="2.6"/>`,
    `<path class="i-f" d="M60 44C86 12 114 22 108 44C103 62 76 58 60 44Z" fill="var(--brass)" stroke="currentColor" stroke-width="2.6"/>`,
    `<path class="i-f" d="M54 50C48 82 40 108 28 136L42 130L48 142C60 112 62 80 62 52Z" fill="var(--brass)" stroke="currentColor" stroke-width="2.6"/>`,
    `<path class="i-f" d="M66 50C72 82 80 108 92 136L78 130L72 142C62 112 60 80 60 52Z" fill="var(--brass)" stroke="currentColor" stroke-width="2.6"/>`,
    `<path class="i-f" d="M52 36h16v17H52z" fill="var(--brass)" stroke="currentColor" stroke-width="2.6"/>`,
  ].join('');
  return svg('0 0 120 148', body, { cls: `ink--bow ${cls}` });
}

/* ---------- the rolling ladder on its brass rail ---------- */

export function ladder({ seed = 9, cls = '' } = {}) {
  const p = pen(seed);
  p.raw(`<path class="i-s rail" pathLength="1" d="M0 14H240" stroke="var(--brass)" stroke-width="6" style="--i:0"/>`);
  p.skip();
  p.stroke(`M96 6L70 372`, 5);
  p.stroke(`M150 6L158 372`, 5);
  for (let k = 0; k < 8; k++) {
    const y = 56 + k * 40;
    const u = (y - 6) / 366;
    p.stroke(p.line(96 - 26 * u, y, 150 + 8 * u, y + p.j(1.5)), 4);
  }
  p.raw(`<circle class="i-f" cx="96" cy="14" r="8" fill="var(--brass)" stroke="currentColor" stroke-width="2.6"/>`);
  p.raw(`<circle class="i-f" cx="150" cy="14" r="8" fill="var(--brass)" stroke="currentColor" stroke-width="2.6"/>`);
  return svg('0 0 240 380', p.out.join(''), { cls: `ink--ladder ${cls}` });
}

/* ---------- the fireplace corner (stands in until a photo arrives) ---------- */

export function fireplace({ seed = 31, cls = '', label = '' } = {}) {
  const p = pen(seed);
  // brick surround with the firebox left open
  const inFirebox = (x, y) => {
    const dx = x - 210;
    if (y > 232) return Math.abs(dx) < 86;
    return dx * dx + (y - 232) * (y - 232) < 86 * 86;
  };
  addBricks(p, {
    x: 62,
    y: 104,
    w: 296,
    h: 246,
    bw: 52,
    bh: 24,
    gap: 7,
    keep: (nx, ny) => !inFirebox(62 + nx * 296, 104 + ny * 246),
  });
  // mantel
  p.fill(`M40 78L380 76L382 100L38 101Z`, 'var(--paper)', { w: 4 });
  p.stroke(`M52 101V112M368 101V112`, 3);
  // firebox arch and flame
  p.stroke(`M136 350V232A74 74 0 0 1 284 232V350`, 4);
  p.fill(
    `M210 346C168 346 160 304 182 280C184 300 200 300 196 268C214 284 244 292 232 320C246 314 256 330 248 346Z`,
    'var(--glow)',
    { cls: 'glow', w: 3 }
  );
  p.stroke(`M200 346C192 332 198 320 208 314C206 326 220 330 216 346`, 2.6);
  // hearth
  p.stroke(`M14 352H560`, 5);
  // a frame on the mantel and a small plant
  p.stroke(`M88 28H150V76H88Z`, 3);
  p.stroke(`M100 40H138V66H100Z`, 2.2);
  addAloe(p, 318, 58, { height: 44, blades: 5, spread: 50 });
  p.fill(`M300 58H336L331 76H305Z`, 'var(--copper)', { w: 2.6 });
  // the leather armchair
  p.fill(`M420 300V226C420 196 446 188 476 188C506 188 532 196 532 226V300Z`, 'var(--copper)', { w: 3.4 });
  p.fill(`M402 350V280C402 262 432 262 432 280V350Z`, 'var(--copper)', { w: 3.4 });
  p.fill(`M520 350V280C520 262 550 262 550 280V350Z`, 'var(--copper)', { w: 3.4 });
  p.fill(`M432 296H520V350H432Z`, 'var(--copper)', { w: 3.4 });
  p.stroke(`M434 318H518`, 2.6);
  p.stroke(`M476 204V214M456 236V246M496 236V246M476 262V272`, 2.6);
  return svg('0 0 574 362', p.out.join(''), { cls: `ink--fireplace ${cls}`, label });
}

/* ---------- composed scenes ---------- */

// A low run of bricks stepping up toward one side, with a plant on a pedestal.
export function cornerScene({ kind = 'shrub', seed = 41, side = 'left', cls = '' } = {}) {
  const p = pen(seed);
  const W = 520;
  const H = 420;
  // the plant stands at the tall end; bricks step down and away from it
  const cx = side === 'left' ? 78 : W - 78;
  const step = (nx, ny, row, r) => {
    const d = side === 'left' ? nx : 1 - nx;
    return d < 0.1 + 0.9 * Math.pow(ny, 1.25) + (r() - 0.5) * 0.12;
  };
  const bx = side === 'left' ? cx + 66 : 6;
  addBricks(p, { x: bx, y: 212, w: W - 144 - 6, h: H - 216, keep: step });
  addPedestal(p, cx, 292, { h: H - 296 });
  if (kind === 'shrub') addShrub(p, cx, 214, { height: 150, spread: 62 });
  else if (kind === 'aloe') addAloe(p, cx, 216, { height: 100 });
  else addCactus(p, cx, 214, { height: 150 });
  addPot(p, cx, 212, { band: kind === 'aloe' ? 'cross' : 'zigzag', color: kind === 'aloe' ? 'var(--burgundy-soft)' : 'var(--copper)' });
  return svg(`0 0 ${W} ${H}`, p.out.join(''), { cls: `ink--corner ${cls}` });
}

// The wide mural: bricks, plants on pedestals, the arched window, the lamp.
export function muralScene({ seed = 51, cls = '' } = {}) {
  const p = pen(seed);
  const W = 1500;
  const H = 440;
  // brick patches
  addBricks(p, { x: 0, y: 300, w: 440, h: 136, keep: crumble.cornerBL, avoid: [[226, 354]] });
  addBricks(p, { x: 380, y: 20, w: 240, h: 116, keep: crumble.cornerTR, bw: 54 });
  addBricks(p, { x: 860, y: 336, w: 360, h: 100, keep: crumble.scatter(0.62), avoid: [[916, 1046]] });
  // left pedestal + aloe
  addPedestal(p, 290, 306, { h: 130 });
  addAloe(p, 290, 232, { height: 96 });
  addPot(p, 290, 228, { band: 'cross', color: 'var(--burgundy-soft)' });
  // arched window
  addArchWindow(p, 600, 112);
  // cactus on the sill side
  addPedestal(p, 502, 352, { w: 88, h: 84 });
  addCactus(p, 502, 282, { height: 130 });
  addPot(p, 502, 280, { band: 'line', w: 74, h: 62 });
  // shrub
  addPedestal(p, 980, 330, { h: 106 });
  addShrub(p, 980, 254, { height: 140, spread: 58 });
  addPot(p, 980, 252, { band: 'zigzag' });
  // lamp
  addLamp(p, 1250, 26);
  // ground line
  p.stroke(`M0 438H${W}`, 5);
  return svg(`0 0 ${W} ${H}`, p.out.join(''), { cls: `ink--mural ${cls}` });
}

// Wobbly underline used under the current nav item and big links.
export function squiggle({ cls = '' } = {}) {
  return `<svg class="squiggle ${cls}" viewBox="0 0 120 8" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M2 5C22 2 40 6.5 60 4.2S100 2.4 118 4.6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}

/* ---------- the logo mark, redrawn as vector line art ---------- */

// Traced from the shop's own logo (photos-original/IMG_2197-logo.jpg): a steaming cup
// resting on a book inside an arched window, in a wavy frame. Clean geometry, no wobble,
// so it stays sharp at any size. Colour comes from the CSS `color` of the element.
const LOGO_FRAME_TOP = 'M318.0 147.6C317.6 146.4 316.6 142.8 315.5 140.5C314.4 138.3 312.8 136.4 311.5 134.2C310.3 132.0 308.8 130.1 308.0 127.5C307.2 124.9 307.0 122.0 306.8 118.6C306.7 115.3 307.5 111.0 307.0 107.6C306.5 104.3 305.5 100.9 303.9 98.5C302.2 96.2 299.4 94.8 296.9 93.3C294.5 91.8 291.6 90.9 289.2 89.3C286.8 87.6 284.5 86.1 282.6 83.7C280.6 81.2 279.3 77.5 277.4 74.5C275.5 71.5 273.7 67.8 271.2 65.8C268.7 63.8 265.4 63.0 262.3 62.5C259.2 62.0 255.7 62.9 252.6 62.8C249.4 62.7 246.3 62.8 243.4 61.9C240.4 61.0 237.6 59.1 234.6 57.5C231.6 55.9 228.6 53.2 225.4 52.3C222.3 51.4 218.9 51.4 215.8 52.3C212.6 53.2 209.6 55.9 206.6 57.5C203.6 59.1 200.8 61.0 197.8 61.9C194.9 62.8 191.8 62.7 188.6 62.8C185.5 62.9 182.0 62.0 178.9 62.5C175.8 63.0 172.5 63.8 170.0 65.8C167.5 67.8 165.7 71.5 163.8 74.5C161.9 77.5 160.6 81.2 158.6 83.7C156.7 86.1 154.4 87.6 152.0 89.3C149.6 90.9 146.7 91.8 144.3 93.3C141.8 94.8 139.0 96.2 137.3 98.5C135.7 100.9 134.7 104.3 134.2 107.6C133.7 111.0 134.5 115.3 134.4 118.6C134.2 122.0 134.0 124.9 133.2 127.5C132.4 130.1 130.9 132.0 129.7 134.2C128.4 136.4 126.8 138.3 125.7 140.5C124.6 142.8 123.6 146.4 123.2 147.6';
const LOGO_FRAME_BOTTOM = 'M318.0 234.4C317.6 235.6 316.6 239.2 315.5 241.5C314.4 243.7 312.8 245.6 311.5 247.8C310.3 250.0 308.8 251.9 308.0 254.5C307.2 257.1 307.0 260.0 306.8 263.4C306.7 266.7 307.5 271.0 307.0 274.4C306.5 277.7 305.5 281.1 303.9 283.5C302.2 285.8 299.4 287.2 296.9 288.7C294.5 290.2 291.6 291.1 289.2 292.7C286.8 294.4 284.5 295.9 282.6 298.3C280.6 300.8 279.3 304.5 277.4 307.5C275.5 310.5 273.7 314.2 271.2 316.2C268.7 318.2 265.4 319.0 262.3 319.5C259.2 320.0 255.7 319.1 252.6 319.2C249.4 319.3 246.3 319.2 243.4 320.1C240.4 321.0 237.6 322.9 234.6 324.5C231.6 326.1 228.6 328.8 225.4 329.7C222.3 330.6 218.9 330.6 215.8 329.7C212.6 328.8 209.6 326.1 206.6 324.5C203.6 322.9 200.8 321.0 197.8 320.1C194.9 319.2 191.8 319.3 188.6 319.2C185.5 319.1 182.0 320.0 178.9 319.5C175.8 319.0 172.5 318.2 170.0 316.2C167.5 314.2 165.7 310.5 163.8 307.5C161.9 304.5 160.6 300.8 158.6 298.3C156.7 295.9 154.4 294.4 152.0 292.7C149.6 291.1 146.7 290.2 144.3 288.7C141.8 287.2 139.0 285.8 137.3 283.5C135.7 281.1 134.7 277.7 134.2 274.4C133.7 271.0 134.5 266.7 134.4 263.4C134.2 260.0 134.0 257.1 133.2 254.5C132.4 251.9 130.9 250.0 129.7 247.8C128.4 245.6 126.8 243.7 125.7 241.5C124.6 239.2 123.6 235.6 123.2 234.4';

function sparkle(x, y, s) {
  return `<path class="logo-f" d="M${x} ${f(y - s)}Q${x} ${y} ${f(x + s)} ${y}Q${x} ${y} ${x} ${f(y + s)}Q${x} ${y} ${f(x - s)} ${y}Q${x} ${y} ${x} ${f(y - s)}Z"/>`;
}

export function logoMark({ cls = '', label = '' } = {}) {
  const lines = [
    // wavy frame, open at the sides
    LOGO_FRAME_TOP,
    LOGO_FRAME_BOTTOM,
    // arched window: sides run down into the book
    'M155.5 252.5V150.6A65.1 65.1 0 0 1 285.7 150.6V245',
    // shutter lines, broken where the steam passes
    'M183.5 95.5H257.7',
    'M170.6 108.9H270.6',
    'M161.8 122.4H211M244.5 122.4H279.4',
    'M157.3 135.8H193M223 135.8H283.9',
    'M155.5 149.2H229.5M258 149.2H285.7',
    'M155.5 162.6H185.5M212 162.6H285.7',
    // steam, which runs down into the side of the cup
    'M219.5 115.6H221A6.6 6.6 0 0 1 227.6 122.2A6.6 6.6 0 0 1 221 128.8H213.7A6.75 6.75 0 0 0 213.7 142.3H236A6.7 6.7 0 0 1 236 155.7H205A6.9 6.9 0 0 0 205 169.5H248.6A6.7 6.7 0 0 1 255.3 176.2V210.6',
    // cup: bowl, rim, coffee, handle
    'M186.5 189.3V210.6A34.4 34.4 0 0 0 255.3 210.6',
    'M220.9 182.5A34.4 6.8 0 0 0 186.5 189.3A34.4 6.8 0 0 0 255.3 189.3',
    'M186.5 208.4C198 218.5 210 218.3 221 213.6C232 208.9 244 206.6 255.3 210.6',
    'M255.3 189.3H268.5A13.1 13.1 0 0 1 268.5 215.5H261.5',
    // book: rounded spine on the left, page ends on the right
    'M287 245H163A7.5 7.5 0 0 0 155.5 252.5V263A7.5 7.5 0 0 0 163 270.5H287',
    'M287 245A12.75 12.75 0 0 0 287 270.5',
    'M167.5 254H274.8',
    'M167.5 261.5H183.5M202.5 261.5H274.2',
    // rule under the mark
    'M176.5 294.3H203.5M238.5 294.3H265.5',
  ];
  const fills = [
    '<path class="logo-f" d="M189 254.4H198V265L193.5 261L189 265Z"/>',
    sparkle(221, 294.3, 4),
    sparkle(122, 191.8, 4.4),
    sparkle(319.6, 191.8, 4.4),
    sparkle(170.8, 186.5, 2.8),
    sparkle(273.8, 230.5, 2.6),
    sparkle(271.3, 173.3, 1.7),
    sparkle(176.8, 229.3, 1.7),
    '<circle class="logo-f" cx="122" cy="170" r="1.2"/><circle class="logo-f" cx="122" cy="213.4" r="1.2"/>',
    '<circle class="logo-f" cx="319.6" cy="170" r="1.2"/><circle class="logo-f" cx="319.6" cy="213.4" r="1.2"/>',
  ];
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true" focusable="false"';
  return `<svg class="logo-mark ${cls}" viewBox="108 44 225.6 294" ${a11y}><g fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${lines
    .map((d) => `<path d="${d}"/>`)
    .join('')}</g><g fill="currentColor">${fills.join('')}</g></svg>`;
}
