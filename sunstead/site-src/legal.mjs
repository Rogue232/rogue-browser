// PENDING ATTORNEY REVIEW before first paying client.
//
// The legal pages: /terms/, /privacy/, /cancel/, and the version before each at /terms/2026-12-13/ and
// /privacy/2026-12-13/. This file only lays the text out. The words are netlify/lib/legal-text.js (the
// owner's plain-language terms of Dec 17, 2026), the versions and dates are netlify/lib/legal.js, and
// every price in the text comes from the catalog. Don't type a clause, a date or a price here.
//
// The reader is a contractor on a phone who wants three answers in under a minute: what happens if I
// cancel, who owns my website and domain, what you do with my customers' calls and emails. So each page
// opens with "The short version" (those three answers, each with a link to its section), then numbered
// sections, with the tables and the worked files examples set as plain ledgers.
//
// An earlier version is frozen HTML in site-src/legal/<doc>-<date>.html: the page as it was published,
// never edited, shown under a banner that says which version it is and links to the current one.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, page, breadcrumb } from './lib.mjs';

const require = createRequire(import.meta.url);
const { LEGAL, VERSIONS, archivePath, longDate } = require(path.join(ROOT, 'netlify/lib/legal.js'));
const text = require(path.join(ROOT, 'netlify/lib/legal-text.js'));

const esc = (s) => String(s).replace(/&(?!amp;|nbsp;|#)/g, '&amp;').replace(/</g, '&lt;');

/* ------------------------------------------------------------------ blocks */
function table(t) {
  return `<table class="doc-table">
        <caption>${t.caption}</caption>
        <thead><tr>${t.head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
        <tbody>
${t.rows.map((r) => `          <tr><th scope="row">${r[0]}</th>${r.slice(1).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('\n')}
        </tbody>
      </table>`;
}

// A worked example, set like the bottom of an estimate: what was paid, the price to reach, what is left.
function ledger(l) {
  return `<figure class="ledger">
        <figcaption>A ${l.build} on ${l.plan}, ${l.months} paid ${l.months === 1 ? 'month' : 'months'}</figcaption>
        <table>
          <tbody>
${l.rows.map((r) => `            <tr${r[2] ? ` class="ledger__${r[2]}"` : ''}><th scope="row">${r[0]}</th><td>${r[1]}</td></tr>`).join('\n')}
          </tbody>
        </table>
        <p class="ledger__note">${l.aside}</p>
      </figure>`;
}

function block(b) {
  if (b.p) return `<p>${b.p}</p>`;
  if (b.h3) return `<h3 id="${b.id}">${b.h3}</h3>`;
  if (b.ul) return `<ul>${b.ul.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  if (b.steps) return `<ol class="doc-steps">${b.steps.map((x) => `<li>${x}</li>`).join('')}</ol>`;
  if (b.table) return table(b.table);
  if (b.ledger) return ledger(b.ledger);
  if (b.ledgers) return `<div class="ledgers">${b.ledgers.map(ledger).join('\n')}</div>`;
  if (b.todo) return `<p class="doc-todo"><strong>TODO</strong> ${b.todo}</p>`;
  if (b.cta) return `<p class="doc-cta"><a class="btn btn--primary" href="${b.cta[0]}">${b.cta[1]}</a></p>`;
  throw new Error('legal.mjs: a block with no known type: ' + JSON.stringify(b));
}

/* ------------------------------------------------------------------ a current document */
// The slip under the title: which version this is, the day it took effect, and where the one before it is.
function slip(key) {
  const v = LEGAL[key];
  const prev = v.previous
    ? `<div><dt>Previous version</dt><dd><a href="${archivePath(key, v.previous)}">${longDate(v.previous)}</a></dd></div>`
    : '';
  return `<dl class="doc-slip">
        <div><dt>Version</dt><dd>${v.number}</dd></div>
        <div><dt>Effective</dt><dd><time datetime="${v.version}">${v.updated}</time></dd></div>
        ${prev}
      </dl>`;
}

function shortVersion(s, key) {
  if (!s) return '';
  return `<section class="doc-short" aria-labelledby="${key}-short">
      <h2 id="${key}-short">${s.title}</h2>
      <div class="doc-short__grid">
${s.items.map((i) => `        <div class="doc-short__item">
          <h3>${i.q}</h3>
          <p>${i.a}</p>
          <ul>${i.links.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('')}</ul>
        </div>`).join('\n')}
      </div>
    </section>`;
}

function render(key, { description, related }) {
  const d = text.doc(key);
  const v = LEGAL[key];
  const nav = `<details class="legal-nav" data-open-wide>
        <summary>On this page</summary>
        <ol>${d.sections.map((s, n) => `<li><a href="#${s.id}">${n + 1}. ${s.title}</a></li>`).join('')}</ol>
      </details>`;
  const sections = d.sections.map((s, n) => `<section id="${s.id}" aria-labelledby="${s.id}-h">
        <h2 id="${s.id}-h"><span class="doc-num">${n + 1}</span> ${s.title}</h2>
        ${s.blocks.map(block).join('\n        ')}
      </section>`).join('\n      ');
  const body = `<section class="page-hero page-hero--text doc-page"><div class="wrap">
    <header class="doc-head">
      <h1>${d.title}</h1>
      ${slip(key)}
      <p class="doc-intro">${d.intro}</p>
    </header>
    ${shortVersion(d.summary, key)}
    <article class="legal doc">
      ${nav}
      ${sections}
      <p class="doc-related">${related}</p>
    </article>
  </div></section>`;
  return page({
    path: v.path,
    title: `${d.title} | Sunstead Studio`,
    description,
    body,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: d.title, path: v.path }])],
  });
}

export const terms = () => render('terms', {
  description: 'Sunstead Studio’s terms in plain words: plans and billing, cancelling and refunds, when your site files unlock, and who owns your domain.',
  related: 'See also the <a href="/privacy/">Privacy Policy</a> and <a href="/cancel/">how cancelling works</a>.',
});
export const privacy = () => render('privacy', {
  description: 'What Sunstead Studio collects, why, which providers handle it, how long we keep it, and how to see, export or delete your data.',
  related: 'See also the <a href="/terms/">Terms of Service</a> and <a href="/cancel/">how cancelling works</a>.',
});
export const cancel = () => render('cancellation', {
  description: 'How to cancel a Sunstead Studio plan online, when it takes effect, what you keep, and a worked files-balance example for each plan.',
  related: 'The full terms are in the <a href="/terms/#cancelling">Terms of Service</a>. What we do with your data is in the <a href="/privacy/">Privacy Policy</a>.',
});

/* ------------------------------------------------------------------ the version before */
// The page as it was published, word for word. Only its links to the other legal page change, so a
// reader of the Dec 13 Terms lands on the Dec 13 Privacy Policy, not today's.
function archived(key, version) {
  const v = LEGAL[key];
  const row = VERSIONS.find((r) => r.document === key && r.version === version);
  if (!row) throw new Error(`legal.mjs: ${key} ${version} is not in legal-versions.json`);
  const frozen = readFileSync(path.join(ROOT, `site-src/legal/${key}-${version}.html`), 'utf8')
    .replaceAll('href="/privacy.html', `href="${archivePath('privacy', version)}`)
    .replaceAll('href="/terms.html', `href="${archivePath('terms', version)}`);
  const p = archivePath(key, version);
  const body = `<section class="page-hero page-hero--text doc-page"><div class="wrap">
    <aside class="doc-archived" aria-label="About this version">
      <p><strong>This is an earlier version.</strong> It was published on ${longDate(version)} and was replaced on ${v.updated}. It is kept here so you can see what changed.</p>
      <p><a href="${v.path}">Read the current ${esc(v.title)}</a></p>
    </aside>
    ${frozen}
  </div></section>`;
  return page({
    path: p,
    current: v.path,
    title: `${v.title}, ${longDate(version)} version | Sunstead Studio`,
    description: `The ${v.title} of Sunstead Studio as published on ${longDate(version)}. This version has been replaced; the current one is linked at the top.`,
    body,
    noindex: true,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: v.title, path: v.path }, { name: `${longDate(version)} version`, path: p }])],
  });
}

// [url path, render, file] for every earlier version in legal-versions.json.
export const ARCHIVE = VERSIONS.filter((r) => !r.current).map((r) => [r.path, () => archived(r.document, r.version), `${r.path.slice(1)}index.html`]);
