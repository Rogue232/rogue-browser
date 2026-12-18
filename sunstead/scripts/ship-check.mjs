// The last gate before a production deploy of the legal pages:  npm run ship:check
// It refuses (exit 1) while any of these is true:
//   - the legal entity name or the county is still a placeholder
//   - a TODO is still printed in the Terms, the Privacy Policy or the cancellation page
//   - a built legal page still shows a placeholder or a TODO
//   - a published fingerprint no longer matches the text (run npm run legal:publish)
//   - the migration's legal_documents rows don't match the published versions
//   - a version that hasn't shipped yet isn't dated today (new clients agree to the version dated the day it
//     ships; once it is live, LIVE_VERSION in netlify/lib/legal.js, later deploys keep its date)
// Pass --preview to list the same findings without failing (a preview deploy may carry TODOs).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const T = require(path.join(ROOT, 'netlify/lib/legal-text.js'));
const { LEGAL, VERSION, LIVE_VERSION, VERSIONS } = require(path.join(ROOT, 'netlify/lib/legal.js'));

export function findings({ today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()), live = LIVE_VERSION } = {}) {
  const out = [];
  const PLACEHOLDER = /\[[A-Z][A-Z ]+\]/;
  if (PLACEHOLDER.test(T.ENTITY)) out.push(`The legal entity name is still a placeholder: ${T.ENTITY} (ENTITY in netlify/lib/legal-text.js).`);
  if (PLACEHOLDER.test(T.COUNTY)) out.push(`The county is still a placeholder: ${T.COUNTY} (COUNTY in netlify/lib/legal-text.js).`);
  for (const key of T.DOC_KEYS) for (const t of T.todos(key)) out.push(`TODO in ${key}, section ${t.section}: ${t.todo}`);
  for (const key of T.DOC_KEYS) {
    const file = path.join(ROOT, LEGAL[key].path.replace(/^\//, ''), 'index.html');
    let html = '';
    try { html = readFileSync(file, 'utf8'); } catch { out.push(`${LEGAL[key].path} has not been built (npm run build).`); continue; }
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    if (PLACEHOLDER.test(main.replace(/<[^>]+>/g, ' '))) out.push(`The built page ${LEGAL[key].path} still shows a placeholder.`);
    if (/class="doc-todo"/.test(main)) out.push(`The built page ${LEGAL[key].path} still shows a TODO.`);
    const pub = VERSIONS.find((v) => v.document === key && v.version === LEGAL[key].version);
    if (!pub) out.push(`${key} ${LEGAL[key].version} is not in netlify/lib/legal-versions.json (npm run legal:publish).`);
    else if (pub.sha256 !== T.hash(key)) out.push(`${key} ${LEGAL[key].version}: the text changed after it was published (npm run legal:publish).`);
  }
  const sql = readFileSync(path.join(ROOT, 'supabase/migration-legal-dec17.sql'), 'utf8');
  for (const v of VERSIONS) if (!sql.includes(`'${v.document}', '${v.version}', ${v.number}, '${v.effective}', '${v.sha256}'`)) out.push(`The migration's legal_documents rows are missing ${v.document} ${v.version} as published (npm run legal:publish).`);
  if (VERSION !== live && VERSION !== today) out.push(`The effective date is ${VERSION} and today is ${today}: set VERSION in netlify/lib/legal.js to the deploy date, then npm run legal:publish and npm run build.`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const preview = process.argv.includes('--preview');
  const list = findings();
  if (!list.length) { console.log('ship:check passed: no placeholders, no TODOs, fingerprints match.'); process.exit(0); }
  console.log(`${preview ? 'Preview only. Before production' : 'NOT READY FOR PRODUCTION'}: ${list.length} ${list.length === 1 ? 'item' : 'items'}`);
  list.forEach((l, i) => console.log(`${String(i + 1).padStart(2)}. ${l}`));
  process.exit(preview ? 0 : 1);
}
