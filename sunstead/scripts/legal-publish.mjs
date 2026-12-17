// Writes netlify/lib/legal-versions.json: every published version of the Terms, the Privacy Policy and
// the Cancellation page, with its effective date and the SHA-256 of its text. Run after changing
// VERSION in netlify/lib/legal.js:  npm run legal:publish
// It also rewrites the rows for the legal_documents table between the `-- legal_documents:start` and
// `-- legal_documents:end` markers in supabase/migration-legal-dec17.sql and supabase/schema.sql, and
// prints them: once the migration has been run, a later version is added by running the printed insert
// in the Supabase SQL editor (the table is append-only, so the insert never changes an older row).
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const FILE = path.join(ROOT, 'netlify/lib/legal-versions.json');
// legal.js reads the file this script writes, so make sure one exists first.
try { readFileSync(FILE); } catch { writeFileSync(FILE, '[]\n'); }
const { LEGAL, PREVIOUS, archivePath } = require(path.join(ROOT, 'netlify/lib/legal.js'));
const text = require(path.join(ROOT, 'netlify/lib/legal-text.js'));

const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
// The Dec 13 versions are the pages as they were published, kept word for word in site-src/legal/.
const frozen = (doc) => text.untag(readFileSync(path.join(ROOT, `site-src/legal/${doc}-${PREVIOUS}.html`), 'utf8').replace(/<details class="legal-nav"[\s\S]*?<\/details>/, ''));

let before = [];
try { before = JSON.parse(readFileSync(FILE, 'utf8')); } catch { before = []; }
const rows = before.filter((r) => !(r.version === LEGAL[r.document].version)).map((r) => ({ ...r, current: false }));
const has = (doc, v) => rows.some((r) => r.document === doc && r.version === v);
for (const doc of ['terms', 'privacy']) {
  if (!has(doc, PREVIOUS)) rows.push({ document: doc, version: PREVIOUS, number: 1, effective: PREVIOUS, sha256: sha(frozen(doc)), path: archivePath(doc, PREVIOUS), current: false });
}
for (const doc of text.DOC_KEYS) {
  rows.push({ document: doc, version: LEGAL[doc].version, number: LEGAL[doc].number, effective: LEGAL[doc].version, sha256: text.hash(doc), path: LEGAL[doc].path, current: true });
}
rows.sort((a, b) => a.document.localeCompare(b.document) || a.version.localeCompare(b.version));
writeFileSync(FILE, JSON.stringify(rows, null, 2) + '\n');
console.log(`wrote ${path.relative(ROOT, FILE)} (${rows.length} versions)`);
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const insert = 'insert into public.legal_documents (document, version, number, effective_on, sha256, path) values\n' +
  rows.map((r) => `  (${q(r.document)}, ${q(r.version)}, ${r.number}, ${q(r.effective)}, ${q(r.sha256)}, ${q(r.path)})`).join(',\n') + '\non conflict (document, version) do nothing;';
const BLOCK = /(-- legal_documents:start\n)[\s\S]*?(\n-- legal_documents:end)/;
for (const rel of ['supabase/migration-legal-dec17.sql', 'supabase/schema.sql']) {
  const file = path.join(ROOT, rel);
  let sql; try { sql = readFileSync(file, 'utf8'); } catch { continue; }
  if (!BLOCK.test(sql)) { console.log(`${rel}: no legal_documents block (skipped)`); continue; }
  const next = sql.replace(BLOCK, (_, a, b) => `${a}${insert}${b}`);
  if (next !== sql) { writeFileSync(file, next); console.log(`updated the legal_documents rows in ${rel}`); }
}
console.log('\n-- rows for public.legal_documents:');
console.log(insert);
