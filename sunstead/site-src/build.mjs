// Writes every public page as static HTML, plus sitemap.xml. Run: npm run build
// Pages are committed and deployed as written; Netlify does not run this (manual zip deploys).
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT, ORIGIN } from './lib.mjs';
import {
  home, plans, how, faq, about, contact, thanks, welcome, welcomeFrontDesk, welcomeFiles, notFound, previewPage,
  welcomeBuildOnePager, welcomeBuildWebsite, welcomeBuildOnePagerFrontDesk, welcomeBuildWebsiteFrontDesk, welcomeFilesOnePager, welcomeFilesWebsite,
} from './pages.mjs';
import { barbershop, tattoo, pressureWashing, stPete, management, ig, igThanks } from './seo.mjs';
import { terms, privacy, cancel, ARCHIVE } from './legal.mjs';

// [url path, render, file, in sitemap]
const PAGES = [
  ['/', home, 'index.html', true],
  ['/plans/', plans, 'plans/index.html', true],
  ['/how-it-works/', how, 'how-it-works/index.html', true],
  ['/faq/', faq, 'faq/index.html', true],
  ['/about/', about, 'about/index.html', true],
  ['/contact/', contact, 'contact/index.html', true],
  ['/contact/thanks/', thanks, 'contact/thanks/index.html', false],
  ['/welcome/', welcome, 'welcome/index.html', false],
  ['/welcome/front-desk/', welcomeFrontDesk, 'welcome/front-desk/index.html', false],
  ['/welcome/files/', welcomeFiles, 'welcome/files/index.html', false],
  ['/welcome/build/one-pager/', welcomeBuildOnePager, 'welcome/build/one-pager/index.html', false],
  ['/welcome/build/website/', welcomeBuildWebsite, 'welcome/build/website/index.html', false],
  ['/welcome/build/one-pager/front-desk/', welcomeBuildOnePagerFrontDesk, 'welcome/build/one-pager/front-desk/index.html', false],
  ['/welcome/build/website/front-desk/', welcomeBuildWebsiteFrontDesk, 'welcome/build/website/front-desk/index.html', false],
  ['/welcome/files/one-pager/', welcomeFilesOnePager, 'welcome/files/one-pager/index.html', false],
  ['/welcome/files/website/', welcomeFilesWebsite, 'welcome/files/website/index.html', false],
  ['/preview/', previewPage, 'preview/index.html', false],
  ['/barbershop-websites-tampa/', barbershop, 'barbershop-websites-tampa/index.html', true],
  ['/tattoo-shop-websites-tampa/', tattoo, 'tattoo-shop-websites-tampa/index.html', true],
  ['/pressure-washing-websites-tampa/', pressureWashing, 'pressure-washing-websites-tampa/index.html', true],
  ['/small-business-websites-st-petersburg/', stPete, 'small-business-websites-st-petersburg/index.html', true],
  ['/website-management-tampa/', management, 'website-management-tampa/index.html', true],
  ['/ig/', ig, 'ig/index.html', true],
  ['/ig/thanks/', igThanks, 'ig/thanks/index.html', false],
  ['/terms/', terms, 'terms/index.html', true],
  ['/privacy/', privacy, 'privacy/index.html', true],
  ['/cancel/', cancel, 'cancel/index.html', true],
  // the version before each legal page: readable, never in the sitemap
  ...ARCHIVE.map(([p, render, file]) => [p, render, file, false]),
  ['/404.html', notFound, '404.html', false],
];

const LASTMOD = process.env.SITE_LASTMOD || '2026-12-07';
for (const [, render, file] of PAGES) {
  const out = path.join(ROOT, file);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, render());
  console.log('wrote', file);
}

const priority = (p) => (p === '/' ? '1.0' : ['/plans/', '/contact/'].includes(p) ? '0.9' : ['/terms/', '/privacy/', '/cancel/'].includes(p) ? '0.3' : '0.8');
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${PAGES.filter((p) => p[3]).map(([p]) => `  <url>
    <loc>${ORIGIN}${p}</loc>
    <lastmod>${LASTMOD}</lastmod>
    <priority>${priority(p)}</priority>
  </url>`).join('\n')}
</urlset>
`;
writeFileSync(path.join(ROOT, 'sitemap.xml'), sitemap);
console.log('wrote sitemap.xml');
