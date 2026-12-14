#!/usr/bin/env node
// Writes the standalone Google Business Profile packs: one self-contained HTML page per client, to
// send before they have a portal login (or to print).
//
//   node scripts/gbp-pack.cjs            writes client-site-kit/gbp/<key>-pack.html for every pack
//   node scripts/gbp-pack.cjs lincoln    writes one
//
// The facts come from netlify/lib/gbp-packs.js (read from each client's own website; what the site
// doesn't say is asked for, never guessed). The steps, the wording and Google's links are the same
// ones the portal's Google profile page uses (portal/lib/gbp-core.js), so the two can't drift apart.
// The address to invite as Manager is read from netlify/lib/email.js. tests/gbp.test.js fails when a
// committed pack no longer matches what this script would write: run it again after changing either file.
const fs = require('node:fs');
const path = require('node:path');
const G = require('../portal/lib/gbp-core.js');
const { packs } = require('../netlify/lib/gbp-packs.js');
const { OWNER } = require('../netlify/lib/email.js');

const OUT = path.join(__dirname, '..', 'client-site-kit', 'gbp');
const ADDRESS = 'Sunstead Studio, 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Sizes are in rem and the root grows with the window from 1600px up, like the site and the portal,
// so the page fills a wide screen instead of sitting in a narrow column.
const CSS = `
:root{--cream:#FAF3E3;--paper:#FFFDF7;--ink:#292420;--ink-2:rgba(41,36,32,.8);--ink-3:rgba(41,36,32,.7);--line:rgba(41,36,32,.11);--line-2:rgba(41,36,32,.2);--line-3:rgba(41,36,32,.32);
  --action:#1D7F71;--action-ink:#165F55;--action-wash:#E2F0EB;--sun-ink:#9A4016;--sun-wash:#FCE8DA;--r:0.75rem;--r-lg:1rem;
  --stripe:linear-gradient(90deg,#2CA6BE 0 25%,#2FB3A1 25% 50%,#F2C230 50% 75%,#E86A2C 75% 100%);--ease-out:cubic-bezier(0.23,1,0.32,1)}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;accent-color:var(--action)}
@media (min-width:1600px){html{font-size:clamp(100%,calc(100% + (100vw - 1600px) * 0.0064),187.5%)}}
body{margin:0;background:var(--cream);color:var(--ink);font:400 1rem/1.55 "Hanken Grotesk",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;overflow-x:clip;-webkit-font-smoothing:antialiased}
h1,h2,h3,p,ol,ul{margin:0}
h1,h2,h3{text-wrap:balance}
p{text-wrap:pretty}
a{color:var(--action-ink);text-underline-offset:0.2em}
a:focus-visible,button:focus-visible{outline:2px solid var(--action);outline-offset:2px;border-radius:0.25rem}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.stripe{height:0.375rem;background:var(--stripe)}
.wrap{padding-inline:clamp(1.25rem,4vw,4rem)}
.top{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:0.25rem 1.5rem;padding-block:1.125rem;border-bottom:1px solid var(--line)}
.brand{font-weight:600;font-size:1.0625rem;letter-spacing:-0.01em}
.doc{font-size:.9375rem;color:var(--ink-3)}
.intro{padding-block:clamp(2rem,5vw,3.75rem) clamp(1.5rem,3vw,2.5rem);display:grid;gap:1rem}
h1{font-size:clamp(1.875rem,1.2rem + 2.6vw,3.25rem);line-height:1.05;font-weight:600;letter-spacing:-0.02em;max-width:22ch}
.lead{font-size:clamp(1.0625rem,1rem + .35vw,1.25rem);color:var(--ink-2);max-width:64ch}
.cols{display:grid;gap:1.25rem;padding-bottom:clamp(2.5rem,6vw,4.5rem)}
@media (min-width:1024px){.cols{grid-template-columns:minmax(0,5fr) minmax(0,8fr);gap:clamp(1.5rem,2.5vw,2.75rem);align-items:start}.side{position:sticky;top:1.25rem}}
.side{display:grid;gap:1.25rem}
.card{background:var(--paper);border:1px solid var(--line);border-radius:var(--r-lg);padding:clamp(1.125rem,2.2vw,1.625rem)}
.card h2{font-size:1.1875rem;font-weight:600;line-height:1.25;margin-bottom:0.625rem}
.card p{color:var(--ink-2)}
.card p + p{margin-top:0.625rem}
.need{border-color:rgba(232,106,44,.4);background:var(--sun-wash)}
.need ol{margin-top:0.75rem;padding-left:1.25rem;display:grid;gap:0.5rem;color:var(--ink)}
.how{list-style:none;padding:0;display:grid;gap:0.625rem;color:var(--ink-2)}
.how b{color:var(--ink);font-weight:600}
.steps{padding:clamp(1.125rem,2.2vw,1.875rem)}
.gp-steps{list-style:none;margin:0;padding:0;display:grid}
.gp-step{display:grid;grid-template-columns:2rem minmax(0,1fr);gap:0.875rem;padding:1.25rem 0;border-top:1px solid var(--line)}
.gp-step:first-child{border-top:0;padding-top:0.25rem}
.gp-step:last-child{padding-bottom:0}
.gp-num{width:2rem;height:2rem;border-radius:50%;display:grid;place-items:center;border:1.5px solid var(--line-3);font-weight:600;font-size:.9375rem;font-variant-numeric:tabular-nums}
.gp-body{min-width:0;display:grid;gap:0.625rem}
.gp-body h3{font-size:1.125rem;font-weight:600;line-height:1.3;padding-top:0.1875rem}
.gp-body p{color:var(--ink-2);max-width:68ch}
.gp-fields{display:grid;border:1px solid var(--line);border-radius:var(--r);background:#fff;overflow:hidden}
.gp-field{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0.5rem 0.875rem;align-items:start;padding:0.75rem 0.875rem;border-top:1px solid var(--line)}
.gp-field:first-child{border-top:0}
.gp-field-main{min-width:0;display:grid;gap:2px}
.gp-label{font-size:.8125rem;color:var(--ink-3)}
.gp-value{font-weight:500;overflow-wrap:anywhere}
.gp-line{display:block}
.gp-note{font-size:.875rem;color:var(--ink-3)}
.gp-missing{color:var(--sun-ink)}
.gp-field.is-missing{background:var(--sun-wash)}
.gp-copy{min-width:5rem;min-height:2.75rem;padding:0 0.875rem;border:1px solid var(--line-2);border-radius:0.625rem;background:#fff;color:var(--ink);font:500 .9375rem/1 inherit;font-family:inherit;cursor:pointer;transition:border-color .15s ease,transform .16s var(--ease-out)}
.gp-copy:active{transform:scale(.97)}
.gp-copy.is-copied{border-color:var(--action);color:var(--action-ink)}
@media (hover:hover) and (pointer:fine){.gp-copy:hover{border-color:var(--ink)}}
.gp-links{display:flex;flex-wrap:wrap;gap:0 1.25rem}
.gp-links a{display:inline-flex;align-items:center;min-height:2.75rem;font-weight:500}
.gp-after{font-size:.9375rem;color:var(--ink);padding:0.75rem 0.875rem;border-radius:var(--r);background:var(--action-wash)}
footer{border-top:1px solid var(--line);padding-block:1.5rem 2.25rem;display:grid;gap:0.375rem;font-size:.9375rem;color:var(--ink-3)}
footer a{display:inline-flex;align-items:center;min-height:2.75rem}
@media (max-width:640px){.gp-step{grid-template-columns:1.75rem minmax(0,1fr);gap:0.625rem}.gp-num{width:1.75rem;height:1.75rem;font-size:.875rem}.gp-fields{margin-left:-2.375rem}.gp-copy{min-width:4.5rem}}
@media (prefers-reduced-motion:reduce){*{transition:none !important}}
@media print{body{background:#fff}.gp-copy,.stripe{display:none}.side{position:static}.card{break-inside:avoid;border-color:#bbb}.gp-step{break-inside:avoid}a{color:inherit}}
`.trim();

// Copy buttons: the clipboard where the browser allows it, the old selection trick where it doesn't
// (a page opened from an email attachment).
const SCRIPT = `
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-copy]'); if (!b) return;
  var text = b.getAttribute('data-copy'), label = b.querySelector('[data-copy-label]');
  function done(ok) {
    label.textContent = ok ? 'Copied' : 'Select and copy';
    b.classList.toggle('is-copied', ok);
    setTimeout(function () { label.textContent = 'Copy'; b.classList.remove('is-copied'); }, 2000);
  }
  function old() {
    var t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (err) {}
    document.body.removeChild(t); b.focus(); done(ok);
  }
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { done(true); }, old); else old();
});
`.trim();

function render(key) {
  const pk = packs[key];
  if (!pk) throw new Error(`No pack named "${key}". Packs: ${Object.keys(packs).join(', ')}`);
  const pack = G.pack(pk.details, { managerEmail: OWNER });
  // A suggestion is said beside the field it belongs to, so it never reads as a fact.
  for (const step of pack.steps) for (const f of step.fields) if (pk.suggested && pk.suggested[f.label]) f.note = [f.note, pk.suggested[f.label]].filter(Boolean).join(' ');
  const steps = G.packHtml(pack, esc, { buttons: false, after: {
    verifying: 'Once you have started, reply to the email this pack came with and tell us which method Google gave you.',
    manager_added: 'Reply to the email this pack came with once the invite is sent. We accept it on our end and confirm back to you. Until we have confirmed it, we are not managing anything.',
  } }).replace(/ class="btn btn-ghost btn-sm gp-copy"/g, ' class="gp-copy"').replace(/ class="link"/g, '');
  const n = pk.ask.length;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(pk.business)}: Google Business Profile pack</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400..700&display=swap" rel="stylesheet">
<style>
${CSS}
</style>
</head>
<body>
<div class="stripe" aria-hidden="true"></div>
<header class="top wrap"><span class="brand">Sunstead Studio</span><span class="doc">Google Business Profile pack</span></header>
<main class="wrap">
  <div class="intro">
    <h1>${esc(pk.business)} on Google</h1>
    <p class="lead">Everything Google asks for, in the order it asks, with a copy button beside each answer. You create and verify the profile on your own Google account, so it is yours. Then you add us as a Manager and we keep it accurate.</p>
  </div>
  <div class="cols">
    <aside class="side" aria-label="Before you start">
      <section class="card need">
        <h2>First, ${n} ${n === 1 ? 'answer' : 'answers'} we need from you</h2>
        <p>We filled this pack from ${esc(pk.source)} on ${esc(pk.readOn)}. These aren't on your website, so we ask instead of guessing. Reply to the email this came with.</p>
        <ol>${pk.ask.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>
      </section>
      <section class="card">
        <h2>How this works</h2>
        <ul class="how">
          <li><b>You own the profile.</b> It is created and verified on your Google account. Google asks the owner to verify, so we can't do that step for you.</li>
          <li><b>We are a Manager, never an Owner.</b> ${esc(G.MANAGER_RULE)}</li>
          <li><b>Real reviews only.</b> ${esc(G.REVIEWS_RULE)}</li>
        </ul>
      </section>
      <section class="card">
        <h2>What to expect</h2>
        <p>${esc(G.EXPECT)}</p>
      </section>
    </aside>
    <section class="card steps" aria-labelledby="stepsH">
      <h2 id="stepsH" class="sr-only">The five steps</h2>
      ${steps}
    </section>
  </div>
</main>
<footer class="wrap">
  <span>${esc(ADDRESS)}</span>
  <a href="https://sunsteadstudio.com">Site by Sunstead Studio</a>
</footer>
<script>
${SCRIPT}
</script>
</body>
</html>
`;
}

const fileFor = (key) => path.join(OUT, `${key}-pack.html`);

if (require.main === module) {
  const keys = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(packs);
  fs.mkdirSync(OUT, { recursive: true });
  for (const key of keys) {
    const html = render(key);
    fs.writeFileSync(fileFor(key), html);
    const pack = G.pack(packs[key].details, { managerEmail: OWNER });
    console.log(`${path.relative(process.cwd(), fileFor(key))}: ${pack.steps.length} steps, ${pack.unknown.length} fields still to be answered (${pack.unknown.join(', ') || 'none'})`);
  }
}

module.exports = { render, fileFor, OUT };
