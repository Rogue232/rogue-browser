// A small, dependency-free PDF writer for the monthly report: one US Letter page (a second only if the
// content runs long), Helvetica and Helvetica-Bold, filled rectangles, rules and text in the Sunstead palette.
// Text is limited to the WinAnsi character set; typographic quotes and dashes are mapped to it.
const W = 612, H = 792, M = 54; // page and margin, in points

// Glyph widths (1/1000 em) for ASCII 32-126, from the standard Helvetica AFM files.
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

const COLORS = {
  ink: [0x29, 0x24, 0x20], muted: [0x6b, 0x65, 0x5d], teal: [0x1d, 0x7f, 0x71], cream: [0xfa, 0xf3, 0xe3], card: [0xff, 0xfd, 0xf7],
  line: [0xe2, 0xd8, 0xc4], sky: [0x2c, 0xa6, 0xbe], teal2: [0x2f, 0xb3, 0xa1], sun: [0xf2, 0xc2, 0x30], orange: [0xe8, 0x6a, 0x2c], orangeInk: [0xa8, 0x44, 0x1a], white: [0xff, 0xff, 0xff],
};

function ascii(s) {
  return String(s == null ? '' : s)
    .replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-')
    .replace(/…/g, '...').replace(/ /g, ' ').replace(/·/g, '·').replace(/→/g, '->')
    .replace(/[^\x20-\x7e·]/g, '');
}
function esc(s) { return ascii(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/·/g, '\\267'); }
function width(text, size, bold) {
  const table = bold ? BOLD : HELV;
  let w = 0;
  for (const ch of ascii(text)) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? table[c - 32] : 278; }
  return (w * size) / 1000;
}
function wrap(text, size, bold, maxW) {
  const words = ascii(text).split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (width(next, size, bold) <= maxW || !cur) cur = next; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}
const rgb = (c) => c.map((v) => (v / 255).toFixed(3)).join(' ');

class Doc {
  constructor() { this.pages = []; this.newPage(); }
  newPage() { this.ops = []; this.pages.push(this.ops); this.y = H - M; }
  rect(x, y, w, h, color) { this.ops.push(`${rgb(color)} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`); }
  line(x1, y1, x2, y2, color, lw = 0.75) { this.ops.push(`${rgb(color)} RG ${lw} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`); }
  text(x, y, str, { size = 10, bold = false, color = COLORS.ink, align = 'left' } = {}) {
    let tx = x;
    if (align === 'right') tx = x - width(str, size, bold);
    if (align === 'center') tx = x - width(str, size, bold) / 2;
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${tx.toFixed(2)} ${y.toFixed(2)} Td (${esc(str)}) Tj ET`);
  }
  // Wrapped paragraph from the current y; moves y down. Returns the number of lines.
  para(str, { x = M, w = W - 2 * M, size = 10, bold = false, color = COLORS.ink, lead = 1.45 } = {}) {
    const lines = wrap(str, size, bold, w);
    for (const l of lines) { this.ensure(size * lead); this.text(x, this.y - size, l, { size, bold, color }); this.y -= size * lead; }
    return lines.length;
  }
  ensure(h) { if (this.y - h < M + 30) { this.footer(); this.newPage(); } }
  footer() {}
  toBuffer() {
    const objs = [];
    const add = (s) => { objs.push(s); return objs.length; };
    const catalog = add(null), pagesId = add(null);
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const kids = [];
    for (const ops of this.pages) {
      const stream = ops.join('\n');
      const content = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
    const offsets = [];
    objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = Buffer.byteLength(out, 'latin1');
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info << /Producer (Sunstead Studio) >> >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  }
}

// view: the report as reports.js view() returns it: { business, monthLabel, planName, tiles: [{ label,
// value, note }], sections: [{ title, rows: [[label, value]] , note }], note, footnote, sample }.
function renderReport(view) {
  const d = new Doc();
  const stripe = [COLORS.sky, COLORS.teal2, COLORS.sun, COLORS.orange];
  const drawChrome = () => {
    d.rect(0, 0, W, H, COLORS.cream);
    stripe.forEach((c, i) => d.rect((W / 4) * i, H - 6, W / 4 + 0.5, 6, c));
  };
  drawChrome();
  d.footer = () => {
    d.line(M, M + 18, W - M, M + 18, COLORS.line);
    d.text(M, M + 4, 'Site by Sunstead Studio  ·  sunsteadstudio.com', { size: 8.5, color: COLORS.muted });
    d.text(W - M, M + 4, view.monthLabel ? `${view.business} · ${view.monthLabel}` : '', { size: 8.5, color: COLORS.muted, align: 'right' });
  };
  const origNew = d.newPage.bind(d);
  d.newPage = () => { origNew(); drawChrome(); d.y = H - M; };

  d.y = H - M - 4;
  d.text(M, d.y - 10, 'Sunstead Studio', { size: 10, bold: true, color: COLORS.teal });
  if (view.sample) d.text(W - M, d.y - 10, 'Sample report with made-up numbers. Not a real client', { size: 10, bold: true, color: COLORS.orangeInk, align: 'right' });
  d.y -= 34;
  d.text(M, d.y - 22, `${view.monthLabel} report`, { size: 26, bold: true });
  d.y -= 36;
  d.text(M, d.y - 12, `${view.business}${view.planName ? `  ·  ${view.planName} plan` : ''}`, { size: 12, color: COLORS.muted });
  d.y -= 34;

  // Headline numbers: up to four tiles in a row.
  const tiles = view.tiles || [];
  if (tiles.length) {
    const gap = 10, tw = (W - 2 * M - gap * (tiles.length - 1)) / tiles.length, th = 78;
    tiles.forEach((t, i) => {
      const x = M + i * (tw + gap), y = d.y - th;
      d.rect(x, y, tw, th, COLORS.card);
      d.line(x, y, x + tw, y, COLORS.line); d.line(x, y + th, x + tw, y + th, COLORS.line);
      d.text(x + 12, y + th - 18, t.label, { size: 9, color: COLORS.muted });
      const big = String(t.value);
      d.text(x + 12, y + th - 48, big, { size: big.length > 10 ? 13 : 24, bold: true, color: t.missing ? COLORS.muted : COLORS.ink });
      if (t.note) d.text(x + 12, y + 12, t.note, { size: 8.5, color: COLORS.muted });
    });
    d.y -= th + 26;
  }

  // Sections: two columns when they fit on this page (the usual case: a one-page report), read left
  // column top to bottom, then right. If they don't fit, one full-width column that runs onto page 2.
  const sections = view.sections || [];
  const ROW = 19, HEAD = 22, GAP = 18;
  const sectionHeight = (s, w) => {
    let h = HEAD + (s.rows || []).length * ROW;
    for (const r of s.rows || []) if (r[2]) h += 14;
    if (s.note) h += 4 + wrap(s.note, 9, false, w).length * 9 * 1.45;
    return h + GAP;
  };
  const drawSection = (s, x, w) => {
    d.text(x, d.y - 12, s.title, { size: 12.5, bold: true });
    d.y -= HEAD;
    for (const [label, value, sub] of s.rows || []) {
      d.ensure(ROW);
      d.line(x, d.y, x + w, d.y, COLORS.line, 0.5);
      d.text(x, d.y - 13.5, label, { size: 10 });
      d.text(x + w, d.y - 13.5, String(value), { size: 10, bold: true, align: 'right' });
      d.y -= ROW;
      if (sub) { d.text(x, d.y - 8, sub, { size: 8.5, color: COLORS.muted }); d.y -= 14; }
    }
    if (s.note) { d.y -= 4; d.para(s.note, { x, w, size: 9, color: COLORS.muted }); }
    d.y -= GAP;
  };
  const colGap = 28, cw = (W - 2 * M - colGap) / 2;
  const heights = sections.map((s) => sectionHeight(s, cw));
  const total = heights.reduce((a, b) => a + b, 0);
  let split = 0, best = Infinity, run = 0;
  for (let i = 0; i <= sections.length; i++) {
    const left = run, right = total - run, tall = Math.max(left, right);
    if (tall < best) { best = tall; split = i; }
    if (i < sections.length) run += heights[i];
  }
  const tailH = (view.note ? 30 + wrap(view.note, 10.5, false, W - 2 * M - 28).length * 15 + 18 : 0)
    + (view.footnote ? wrap(view.footnote, 8.5, false, W - 2 * M).length * 8.5 * 1.45 : 0);
  if (sections.length > 1 && d.y - best - tailH > M + 30) {
    const top = d.y;
    sections.slice(0, split).forEach((s) => drawSection(s, M, cw));
    const leftEnd = d.y;
    d.y = top;
    sections.slice(split).forEach((s) => drawSection(s, M + cw + colGap, cw));
    d.y = Math.min(leftEnd, d.y);
  } else {
    for (const s of sections) {
      d.ensure(40 + (s.rows || []).length * ROW);
      drawSection(s, M, W - 2 * M);
    }
  }

  if (view.note) {
    const lines = wrap(view.note, 10.5, false, W - 2 * M - 28);
    const bh = 30 + lines.length * 15;
    d.ensure(bh + 10);
    d.rect(M, d.y - bh, W - 2 * M, bh, COLORS.card);
    d.rect(M, d.y - bh, 3, bh, COLORS.teal);
    d.text(M + 16, d.y - 18, view.noteTitle || 'What we are changing', { size: 10.5, bold: true });
    let yy = d.y - 34;
    for (const l of lines) { d.text(M + 16, yy, l, { size: 10.5 }); yy -= 15; }
    d.y -= bh + 18;
  }
  if (view.footnote) d.para(view.footnote, { size: 8.5, color: COLORS.muted });
  d.footer();
  return d.toBuffer();
}

module.exports = { renderReport, width, wrap, ascii, Doc };
