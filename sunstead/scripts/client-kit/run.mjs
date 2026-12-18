// The one routine behind `npm run client:check <slug>` and `npm run client:build <slug>`.
//   check: reads the file, builds the pages into a temporary folder, prints the pass/fail list.
//   build: the same checks first; only if every one passes is dist/<slug>/ written and zipped.
// Neither sends an email, calls a service or touches a live site. Deploying is a separate command.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIST, CLIENTS, TIERS, readClient, loadTemplate, loadTier, planFacts } from './lib/core.mjs';
import { buildSite } from './lib/site.mjs';
import { inputChecks, outputChecks } from './lib/checks.mjs';
import { zipFolder } from './lib/zip.mjs';
import { writeRegistry } from './lib/registry.mjs';

const line = (r) => {
  const rows = [`${r.pass ? 'PASS' : 'FAIL'}  ${r.label}`];
  for (const d of r.detail) rows.push(`        - ${d}`);
  for (const w of r.warn || []) rows.push(`        note: ${w}`);
  return rows.join('\n');
};

function writeTodo(dir, slug, client, todo, failed) {
  if (!fs.existsSync(dir)) return;
  const rows = [`# To do: ${slug}`, '', 'Written by the checker each time it runs. Don’t edit: fix client.json and run it again.', ''];
  if (!todo.blocking.length && !failed.length && !todo.beforeLive.length) rows.push('Nothing. Every check passes.');
  if (todo.blocking.length) rows.push(`## Stops the ${client ? client.stage : ''} build`, '', ...todo.blocking.map((t) => `- [ ] ${t}`), '');
  if (failed.length) rows.push('## Failed checks', '', ...failed.flatMap((r) => r.detail.map((d) => `- [ ] ${r.label}: ${d}`)), '');
  if (todo.beforeLive.length) rows.push('## Needed before the site goes live (a preview builds without these)', '', ...todo.beforeLive.map((t) => `- [ ] ${t}`), '');
  fs.writeFileSync(path.join(dir, 'todo.md'), `${rows.join('\n').trimEnd()}\n`);
}

export async function run(mode, slug, { log = console.log } = {}) {
  const started = Date.now();
  if (!slug) { log(`Usage: npm run client:${mode} <slug>`); return { ok: false, results: [] }; }
  const { client, dir, errors } = readClient(slug);
  const T = client && client.template ? await loadTemplate(client.template) : null;
  const usable = client && T && errors.length === 0;
  log(`\n${mode === 'build' ? 'Building' : 'Checking'} ${slug}${client ? ` (${client.stage || '?'}, ${client.tier || '?'}, ${client.template || '?'} ${client.build || ''})` : ''}\n`);

  const input = inputChecks({ slug, client: usable ? client : null, errors, T });
  let results = [...input.results];
  const inputOk = input.results.every((r) => r.pass);
  let built = null; let out = null;

  if (inputOk) {
    const M = await loadTier(client.tier);
    out = mode === 'build' ? path.join(DIST, slug) : fs.mkdtempSync(path.join(os.tmpdir(), `client-check-${slug}-`));
    if (mode === 'build') await writeRegistry();
    built = await buildSite({ client, slug, dir, out, T, M });
    results = results.concat(outputChecks({ out, client, slug, built, T }));
  }
  for (const r of results) log(line(r));
  const failed = results.filter((r) => !r.pass);
  writeTodo(dir, slug, client, input.todo, failed.filter((r) => r.id !== 'todo' && r.id !== 'schema'));

  if (!inputOk) log(`\n${results.length} checks run, the rest wait until client.json is right.`);
  const ok = failed.length === 0;
  log(`\n${ok ? `All ${results.length} checks pass.` : `${failed.length} of ${results.length} checks failed. Nothing was built.`}`);
  if (input.todo.beforeLive.length && ok) log(`${input.todo.beforeLive.length} thing${input.todo.beforeLive.length === 1 ? '' : 's'} still needed before live: see clients/${slug}/todo.md`);

  const zipFile = path.join(DIST, `${slug}.zip`);
  if (mode === 'check') { if (out) fs.rmSync(out, { recursive: true, force: true }); return { ok, results }; }
  if (!ok) { fs.rmSync(path.join(DIST, slug), { recursive: true, force: true }); fs.rmSync(zipFile, { force: true }); return { ok, results }; }

  const zip = zipFolder(out, zipFile);
  const plan = planFacts(client.tier);
  log(`
Built   dist/${slug}/   (${built.pages.length} pages, ${zip.files.length} files)
ZIP     dist/${slug}.zip   (${(zip.bytes / 1048576).toFixed(2)} MB, every file at the ZIP root)
Stage   ${client.stage}${client.stage === 'preview' ? ': noindex, no GA4, form to the studio inbox only' : `: https://${client.domain.name}`}
Plan    ${TIERS[client.tier].label}: ${plan.monthly_price}/mo${plan.setup_fee ? `, ${plan.setup_fee} setup` : ''}, up to ${plan.updates_per_month} small updates a month (read from the catalog)
Alerts  form "${built.alerts.form}" → ${built.alerts.to.join(', ')}${built.alerts.cc ? `, copy to ${built.alerts.cc}` : ''}
Time    ${((Date.now() - started) / 1000).toFixed(1)}s
Next    npm run client:deploy ${slug}   (uploads this ZIP${client.stage === 'live' ? '; a live site asks first' : ' as the preview'})`);
  return { ok, results, zip: zipFile, out, built };
}

const [, self, mode, slug] = process.argv;
if (self && self.endsWith('run.mjs')) {
  if (!['check', 'build'].includes(mode)) { console.log('Usage: node scripts/client-kit/run.mjs <check|build> <slug>'); process.exit(2); }
  if (!fs.existsSync(CLIENTS)) fs.mkdirSync(CLIENTS, { recursive: true });
  run(mode, slug).then((r) => process.exit(r.ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
}
