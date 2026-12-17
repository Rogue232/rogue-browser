// The portal runs in the browser and cannot read netlify/lib/catalog.js, so it carries a copy of the
// offer (plan names, prices, bullets, the files table). That copy is never typed: this script writes
// it, from the catalog, into each file below between the `offer:start` and `offer:end` markers.
// `npm run build` runs it before the portal pages are inlined; tests/offer.test.js fails if a copy is
// stale. Change a name or a price in the catalog, run the build, and nothing else.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = ['portal/lib/plan-core.js', 'portal/lib/admin-core.js', 'portal/app.js'];
const START = '/* offer:start (generated from netlify/lib/catalog.js by `npm run build`; never edit by hand) */';
const END = '/* offer:end */';

export function offer() {
  const c = require(path.join(ROOT, 'netlify/lib/catalog.js'));
  const plan = (p) => ({
    key: p.key, name: p.name, cents: p.cents, freeMonth: !!p.freeMonth, yearly: !!p.yearly,
    ...(p.tagline ? { tagline: p.tagline } : {}), ...(p.label ? { label: p.label } : {}), ...(p.scope ? { scope: p.scope } : {}),
    ...(c.setupCents(p.key) ? { setupCents: c.setupCents(p.key) } : {}), ...(p.priceNote ? { priceNote: p.priceNote } : {}), ...(p.askOnly ? { askOnly: true } : {}),
    perks: [...(p.carry ? [p.carry] : []), ...(p.perks || [])],
  });
  // Every key an account may carry: the shown plans, plus the unsold Autopilot key (dark engine, test business).
  const keys = [...new Set([...c.SHOWN_PLANS, ...Object.keys(c.PLANS).filter((k) => !c.PLANS[k].legacy)])];
  return {
    planOrder: c.PLAN_ORDER, offeredPlans: c.OFFERED_PLANS, shownPlans: c.SHOWN_PLANS, yearlyPlans: c.YEARLY_PLANS,
    plans: Object.fromEntries(keys.map((k) => [k, plan(c.PLANS[k])])),
    legacyTo: Object.fromEntries(Object.values(c.PLANS).filter((p) => p.legacy).map((p) => [p.key, 'core'])),
    builds: Object.fromEntries(c.OFFERED_BUILDS.map((k) => [k, { name: c.BUILDS[k].name, cents: c.BUILDS[k].cents, noPlanCents: c.BUILDS[k].noPlanCents }])),
    offeredBuilds: c.OFFERED_BUILDS, extraPageCents: c.EXTRAS.extra_page.cents, phoneSetupCents: c.EXTRAS.phone_setup.cents,
    annualMultiple: c.ANNUAL_MULTIPLE, filesWindowDays: c.FILES_WINDOW_DAYS, filesTable: c.filesTable(),
    quotedBuilds: Object.values(c.QUOTED_BUILDS).map((q) => ({ key: q.key, name: q.name, note: 'Custom scope, quoted free' })),
  };
}
export const block = () => `${START}\n  var OFFER = ${JSON.stringify(offer())};\n  ${END}`;

// The block as it stands in a file, or null when the markers are missing.
export function current(file) {
  const src = readFileSync(path.join(ROOT, file), 'utf8');
  const a = src.indexOf(START), b = src.indexOf(END);
  return a === -1 || b === -1 ? null : src.slice(a, b + END.length);
}
export function sync() {
  const next = block();
  for (const file of FILES) {
    const p = path.join(ROOT, file);
    const src = readFileSync(p, 'utf8');
    const a = src.indexOf(START), b = src.indexOf(END);
    if (a === -1 || b === -1) throw new Error(`${file}: the offer:start / offer:end markers are missing`);
    const out = src.slice(0, a) + next + src.slice(b + END.length);
    if (out !== src) writeFileSync(p, out);
    console.log(`offer ${out === src ? 'already current' : 'written'} in ${file}`);
  }
}
export { FILES };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) sync();
