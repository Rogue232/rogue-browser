#!/usr/bin/env node
// Runs the Autopilot activation test (netlify/lib/autopilot-activation.js) on this machine and prints
// exactly what ran. The real engine, form handler and tap function run; the database is an in-memory
// stand-in and the mail service is answered here, so nothing leaves this machine and nobody is
// emailed. It proves the logic. The proof on the live site is the same routine, run from
// Owner view → Fleet → Autopilot → "Run the activation test" after the deploy.
//
//   node scripts/autopilot-activation.cjs            # the report
//   node scripts/autopilot-activation.cjs --emails   # also print every email's full text
//   node scripts/autopilot-activation.cjs --json     # the report as JSON
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const { makeFakeDb } = require(path.join(ROOT, 'tests', 'helpers', 'fake-db.js'));

process.env.AUTOPILOT_ENABLED = 'on';
process.env.AUTOPILOT_LINK_SECRET = 'local-run-not-a-real-secret';
process.env.RESEND_API_KEY = 'local-run';
process.env.SITE_URL = 'https://sunsteadstudio.com';
delete process.env.FORM_FORWARD_SECRET;
delete process.env.AUTOPILOT_REPLY_DOMAIN;
delete process.env.AUTOPILOT_INBOUND_SECRET;

function setup() {
  const fake = makeFakeDb({
    unique: { autopilot_sends: [['lead_id', 'kind']], risk_flags: [['kind', 'source_id']], pod_switches: [['pod', 'scope']] },
    defaults: {
      autopilot_leads: { status: 'open', replied_at: null, sequence_stopped_at: null, review_requested_at: null, next_step: null, stop_reason: null },
      autopilot_sends: { attempts: 0 }, risk_flags: { resolved_at: null }, pod_runs: { finished_at: null },
    },
  });
  require(lib('supabase.js')).db = fake.db;
  const outbox = [];
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.host !== 'api.resend.com') throw new Error(`local run: unexpected outside call to ${u.host}`);
    const body = JSON.parse(init.body);
    outbox.push(body);
    return { ok: true, status: 200, json: async () => ({ id: `local_${outbox.length}` }), text: async () => '' };
  };
  return { fake, outbox };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const { fake, outbox } = setup();
  const quiet = console.log;
  if (!args.has('--verbose')) console.log = () => {}; // the handlers' own log lines
  const activation = require(lib('autopilot-activation.js'));
  const r = await activation.runAll({ by: 'local run' });
  console.log = quiet;
  if (args.has('--json')) { console.log(JSON.stringify(r, null, 2)); return r; }

  const mask = (s) => String(s).replace(/[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, (m) => (m === require(lib('email.js')).OWNER ? 'the studio inbox' : `${m.split('@')[0].slice(0, 2)}…@${m.split('@')[1]}`));
  console.log(`Autopilot activation test, local run ${r.runId || ''}`);
  console.log('');
  console.log('Before anything was sent');
  for (const c of (r.preflight && r.preflight.checks) || []) console.log(`  ${c.ok ? 'ok  ' : c.blocking ? 'STOP' : 'note'}  ${c.name}${c.detail ? `: ${mask(c.detail)}` : ''}`);
  if (!r.ran) { console.log('\nNot run: something above is not ready.'); process.exitCode = 1; return r; }
  let stage = '';
  for (const s of r.steps) {
    if (s.stage !== stage) { stage = s.stage; console.log(`\n${activation.STAGES.find((x) => x.name === stage).title}`); }
    console.log(`  ${s.ok ? 'pass' : 'FAIL'}  ${s.name}${s.got ? `  [${mask(s.got)}]` : ''}`);
  }
  console.log(`\nEmails that left (${r.mail.length}), in order`);
  r.mail.forEach((m, i) => console.log(`  ${i + 1}. ${m.result}  to ${mask(m.to)}  from ${mask(m.from).replace(/\s*<[^>]*>/, '')}  "${m.subject}"${m.autopilot ? '  (to the lead)' : ''}`));
  console.log(`\nOutside services called: ${r.hosts.map((h) => `${h.what} ${h.calls}×`).join(', ') || 'none'}`);
  console.log(`Left in the exception queue on purpose: ${fake.rows('risk_flags').filter((f) => !f.resolved_at).map((f) => `"${mask(f.title)}"`).join('; ') || 'nothing'}`);
  console.log(`\n${r.summary}`);
  if (args.has('--emails')) {
    console.log('\n================ every email, in full ================');
    outbox.forEach((m, i) => console.log(`\n--- ${i + 1}. To: ${mask(m.to.join(', '))} | From: ${mask(m.from)} | Reply-To: ${mask([].concat(m.reply_to).join(', '))}\nSubject: ${m.subject}\n\n${mask(m.text)}`));
  }
  if (!r.ok) process.exitCode = 1;
  return r;
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { setup, main };
