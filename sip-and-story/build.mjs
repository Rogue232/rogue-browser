#!/usr/bin/env node
// Builds the static site into dist/ from content.json. No dependencies.
//   node build.mjs
import { readFile, writeFile, mkdir, rm, cp, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { page } from './lib/layout.mjs';
import * as views from './lib/pages.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, 'dist');
const c = JSON.parse(await readFile(join(root, 'content.json'), 'utf8'), (key, value) =>
  // curly apostrophes in visible copy; leave URLs, emails and private notes alone
  typeof value === 'string' && !key.startsWith('_') && !/^(https?:|\/)|@.*\./.test(value) ? value.replace(/'/g, '\u2019') : value
);

await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, 'assets'), { recursive: true });
await cp(join(root, 'assets'), join(dist, 'assets'), { recursive: true });

const css = await readFile(join(root, 'static/styles.css'), 'utf8');
const js = await readFile(join(root, 'static/main.js'), 'utf8');
const version = createHash('sha1').update(css).update(js).digest('hex').slice(0, 8);
await writeFile(join(dist, 'assets/styles.css'), css);
await writeFile(join(dist, 'assets/main.js'), js);

const routes = [
  { path: '/', view: 'home', title: c.home.title, description: c.site.description, bodyClass: 'p-home' },
  { path: '/books/', view: 'books', title: c.books.title, description: c.books.description, bodyClass: 'p-books' },
  { path: '/cafe/', view: 'cafe', title: c.cafe.title, description: c.cafe.description, bodyClass: 'p-cafe' },
  { path: '/events/', view: 'events', title: c.events.title, description: c.events.description, bodyClass: 'p-events' },
  { path: '/visit/', view: 'visit', title: c.visit.title, description: c.visit.description, bodyClass: 'p-visit' },
  { path: '/our-story/', view: 'story', title: c.story.title, description: c.story.description, bodyClass: 'p-story' },
  { path: '/thanks/', view: 'thanks', title: `${c.system.thanks.headline} | ${c.site.name}`, description: c.system.thanks.text, bodyClass: 'p-plain', noindex: true },
  { path: '/404.html', view: 'notFound', title: `${c.system.notFound.title} | ${c.site.name}`, description: c.system.notFound.text, bodyClass: 'p-plain', noindex: true },
];

for (const r of routes) {
  const html = page(c, { ...r, body: views[r.view](c), version });
  const file = r.path.endsWith('.html') ? join(dist, r.path) : join(dist, r.path, 'index.html');
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, html);
}

// sitemap, robots, headers, favicon
const today = new Date().toISOString().slice(0, 10);
const indexable = routes.filter((r) => !r.noindex);
await writeFile(
  join(dist, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexable
    .map((r) => `  <url><loc>${c.site.url}${r.path}</loc><lastmod>${today}</lastmod></url>`)
    .join('\n')}\n</urlset>\n`
);
await writeFile(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${c.site.url}/sitemap.xml\n`);
await writeFile(
  join(dist, '_headers'),
  `/assets/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n/assets/img/*\n  Cache-Control: public, max-age=2592000\n/assets/*.css\n  Cache-Control: public, max-age=31536000, immutable\n/assets/*.js\n  Cache-Control: public, max-age=31536000, immutable\n/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: SAMEORIGIN\n`
);
await cp(join(root, 'static/favicon.svg'), join(dist, 'favicon.svg'));

// report page weights
async function size(p) {
  try {
    return (await stat(p)).size;
  } catch {
    return 0;
  }
}
const files = await readdir(dist, { recursive: true });
let total = 0;
for (const f of files) total += await size(join(dist, f));
console.log(`Built ${routes.length} pages into dist/ (${(total / 1024).toFixed(0)} KB on disk, asset version ${version})`);
