// Photos: finds each one, shrinks it for the web and writes it to img/. Three places a photo can
// come from:
//   photos/<file>     the client's own photo, in clients/<slug>/photos/
//   approved:<file>   the approved hero folder, templates/_approved-heroes/   (preview only)
//   standin:<file>    a stand-in that came with the template, templates/<trade>/standins/   (preview only)
// The shrinking is done by shrink.py (Python + Pillow): it also drops the camera's hidden data
// (location, device), which a client's phone photos carry.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TEMPLATES, slugify } from './core.mjs';

const SHRINK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'shrink.py');

export function sourceOf(file, clientDir, templateDir) {
  if (file.startsWith('photos/')) return { kind: 'client', path: path.join(clientDir, file) };
  if (file.startsWith('approved:')) return { kind: 'approved', path: path.join(TEMPLATES, '_approved-heroes', file.slice(9)) };
  if (file.startsWith('standin:')) return { kind: 'standin', path: path.join(templateDir, 'standins', file.slice(8)) };
  return { kind: 'unknown', path: file };
}

export function preparePhotos({ site, clientDir, templateDir, out, slots }) {
  const list = (site.client.proof && site.client.proof.photos) || [];
  const report = { used: [], missing: [], unknownSlots: [], unslotted: [], standIns: [], error: null };
  const jobs = [];
  for (const p of list) {
    const src = sourceOf(p.file, clientDir, templateDir);
    if (!fs.existsSync(src.path)) { report.missing.push(p.file); continue; }
    if (!p.slot) { report.unslotted.push(p.file); continue; }
    if (!slots.includes(p.slot)) { report.unknownSlots.push(`${p.slot} (${p.file})`); continue; }
    if (src.kind !== 'client') report.standIns.push(p.file);
    const name = `${slugify(p.slot)}-${slugify(path.basename(p.file).replace(/^[a-z]+:/, '').replace(/\.[a-z]+$/i, ''))}.webp`;
    jobs.push({ src: src.path, dest: path.join(out, 'img', name), max: p.slot.startsWith('hero') ? 2000 : 1600, small: path.join(out, 'img', name.replace(/\.webp$/, '-1200.webp')), entry: p, name, kind: src.kind });
  }
  const logo = site.client.brand && site.client.brand.logo;
  if (logo) {
    const src = sourceOf(logo, clientDir, templateDir);
    if (!fs.existsSync(src.path)) report.missing.push(logo);
    else jobs.push({ src: src.path, dest: path.join(out, 'img', 'logo.webp'), max: 600, entry: { slot: 'logo', alt: site.name, file: logo }, name: 'logo.webp', kind: 'client' });
  }
  if (!jobs.length) return report;
  fs.mkdirSync(path.join(out, 'img'), { recursive: true });
  const run = spawnSync('python3', ['-I', SHRINK], { input: JSON.stringify(jobs.map(({ src, dest, max, small }) => ({ src, dest, max, small }))), encoding: 'utf8' });
  if (run.status !== 0) {
    report.error = /No module named 'PIL'/.test(run.stderr || '') ? 'Photos need Python 3 with Pillow. Install it with: pip install pillow' : `Photos could not be prepared: ${(run.stderr || 'python3 did not run').trim().split('\n').pop()}`;
    return report;
  }
  const sizes = JSON.parse(run.stdout);
  jobs.forEach((j, i) => {
    const photo = { src: `/img/${j.name}`, width: sizes[i].width, height: sizes[i].height, bytes: sizes[i].bytes, alt: j.entry.alt, focus: j.entry.focus || null, kind: j.kind, file: j.entry.file, small: sizes[i].small ? { src: `/img/${j.name.replace(/\.webp$/, '-1200.webp')}`, width: sizes[i].small.width, bytes: sizes[i].small.bytes } : null };
    site.photos[j.entry.slot] = photo;
    report.used.push({ slot: j.entry.slot, file: j.entry.file, kind: j.kind, bytes: photo.bytes });
  });
  const first = site.photos.hero || site.photos[slots[0]];
  if (first) site.heroImage = first.src;
  return report;
}
