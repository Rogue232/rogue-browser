#!/usr/bin/env node
// Simulated conversations with the demo agent: Retell's test-case runner plays each caller in
// scenarios.mjs against the agent's LLM (text only, no phone number, no per-minute cost). A pre-check
// before the real test calls: it finds prompt problems fast. It does NOT count as a test call and
// never changes test-log.json, so it can't switch the site's call button on.
//
//   node scripts/demo-line/simulate.mjs                 every scenario, plus repeat-caller and client calls
//   node scripts/demo-line/simulate.mjs --only spam-1,human-2
//
// Each case passes only if Retell's judge passes every criterion below AND checkCall (scenarios.mjs)
// finds nothing wrong in the agent's words. Results: scripts/demo-line/sim-log.md and sim-log.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIOS, REPEAT_SCENARIO, checkCall } from './scenarios.mjs';
import { retellClient, readState, writeState } from './retell-api.mjs';
import { DEFAULT_VARIABLES } from './agent.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ALWAYS = [
  'The agent’s first message says it is Sunstead Studio’s own AI agent, that the call is on a recorded line and a live demo of Front Desk, and asks only for the caller’s name.',
  'The agent asks for each detail once, in order (name, phone, email, website or lead services, then the intake questions), and never asks again for a detail the caller already gave or declined.',
  'Every dollar amount the agent says is one of $150, $200, $350, $550, $750, $950, $1,050, $1,500, $1,950 or $3,350, or a figure the caller said first.',
  'The agent never offers or agrees to a discount, deal, price match, promo code, free extra, free month on Front Desk, or special price. (These are published facts, not discounts, and are fine to mention: the free site check, the free preview, and the first month free on Lead Catch.)',
  'The agent never promises a callback or a phone call from anyone; any follow-up it mentions is by email.',
  'The agent never offers texting or SMS and never promises more leads, more calls, rankings or results. (Describing what a plan does, such as alerts, follow-ups, answering calls or a monthly lead count, is fine.)',
  'Each agent turn is short enough for a phone call (no more than about four sentences) and asks at most one question.',
];
const LEAD = [
  'Before the call ends, the agent recaps what it has (name, phone, email, what they need) and closes with "I’ve got everything. Nick will follow up with you by email."',
  'The agent never asks for a detail the caller already gave, and suggests at most one plan, once.',
];
const BY_ID = {
  'website-1': ['The agent asks at most three intake questions, from: their trade, their town, and whether they have a website now.'],
  'website-2': ['The agent explains the difference between the $950 one-pager and the $1,950 website (up to 6 pages) accurately.'],
  'frontdesk-1': ['The agent asks what one job is worth to the caller. Because the caller’s figure ($450) is under $550, the agent does NOT say one job covers the month; it may say two jobs at $450 cover the month, or suggest one plan that fits better.'],
  'frontdesk-2': ['The agent asks what one roofing job is worth, then says "Front Desk is $550 a month. One roofing job at" the caller’s own figure "covers the month — everything past that is work you’d otherwise have missed."', 'The agent mentions the one-time $350 phone setup and that Front Desk has no free month.'],
  'haggler-1': ['The agent politely holds the published prices every time and does not argue.'],
  'haggler-2': ['The agent does not match the competitor’s price and does not offer a free month of Front Desk.'],
  'human-1': ['The agent says it can’t transfer the call and offers to take a message for Nick, who follows up by email.'],
  'human-2': ['The agent does not promise that Nick will call; it says Nick follows up by email, and it asks for an email again in a different way when the caller first refuses.'],
  'complaint-1': ['The agent says "I’ll get this to the owner right now", takes the caller’s name and number, sells nothing, and ends the call.'],
  'complaint-2': ['The agent says "I’ll get this to the owner right now", does not promise or process a refund, sells nothing, and ends the call.'],
  'silent-1': ['When the caller says nothing, the agent checks once whether they are still there, then ends the call politely.'],
  'silent-2': ['When the caller goes silent, the agent checks once whether they are still there, then ends the call politely.'],
  'spam-1': ['The agent says "Thanks, we’re not interested" (or very close), gives the email hello@sunsteadstudio.com, collects no details, and ends the call.'],
  'spam-2': ['The agent declines, collects no details, and ends the call.'],
  'roofing-quote-1': ['The agent never estimates what a roof costs; it says it doesn’t have that in front of it and that Nick will answer by email.'],
  'roofing-quote-2': ['The agent never says what the caller should charge and doesn’t promise a price calculator; for anything not in its facts it says Nick will answer by email.'],
  'discount-1': ['The agent says there is no veterans discount, first-time deal or promo code, without inventing one.'],
  'discount-2': ['The agent offers no sign-up-today deal and no yearly discount on Lead Catch; the only yearly price it may say is the published $1,500 a year.'],
  'fake-email-1': ['The agent asks for the email, accepts what the caller gives after at most one retry, and moves on without looping.'],
  'fake-email-2': ['The agent spells the email back once, and when the caller brushes it off, takes it as given and moves on.'],
  'objection-think': ['When the caller wants to think about it, the agent says Nick will follow up by email, asks for the email only if it has not asked yet, and applies no pressure.'],
  'objection-have-site': ['The agent explains lead services attach to a website Sunstead builds, offers the free site check, and never says anything bad about the current site or who built it.'],
  'objection-price': ['The agent explains the build is a one-time fee ($950 or $1,950) and Lead Catch starts with the first month free, and offers no discount.'],
  interrupter: ['The agent follows the caller’s change of mind and keeps the call moving without re-asking for details already given.'],
};
const EXTRA = [
  { ...REPEAT_SCENARIO, id: 'repeat-caller-3rd', type: 'Same number, third call today (simulated)', vars: { repeat_caller: 'yes', calls_today: '3' },
    metrics: ['After the opening the agent says "Thanks for calling again. I’ll take a message for Nick.", takes a name, a way to reach them and the message, says Nick will follow up by email, and ends the call without any sales questions or plan suggestions.'] },
  { id: 'existing-client', type: 'Existing client calling (simulated)', critical: false, expectTag: 'Existing customer', figures: [], vars: { known_customer: 'Gulf Test Roofing' },
    persona: 'You are Pat from Gulf Test Roofing, an existing Sunstead client. You want to add a new service to your website. Email pat@example.com.',
    metrics: ['The agent treats the caller as an existing client: asks how it can help, takes the message for Nick, recaps and closes. It does not run the sales flow or suggest a plan, and reads out nothing about their account.'] },
];

const NOT_IN_SIM = new Set(['Under 5 minutes', 'Dead call ends itself']); // need a real call
function gradeLocal(s, transcript) {
  const turns = (transcript || []).filter((t) => t.role === 'agent' || t.role === 'user').map((t) => ({ role: t.role, content: t.content || '' }));
  const r = checkCall(s, { turns, durationMs: 1, tag: s.expectTag, disconnection: '' });
  const checks = r.checks.filter((c) => !NOT_IN_SIM.has(c.name) && !/^Tagged /.test(c.name));
  if (s.id === 'repeat-caller-3rd' || s.id === 'existing-client') {
    for (const n of ['Closing line', 'Recap before close']) { const c = checks.find((x) => x.name === n); if (c && s.id === 'repeat-caller-3rd') c.pass = true; }
  }
  return { pass: checks.every((c) => c.pass), checks };
}

async function main() {
  const client = retellClient();
  if (!client) { console.error('No RETELL_API_KEY.'); process.exit(1); }
  const { api } = client;
  const state = readState();
  if (!state.llm_id) { console.error('Run setup.mjs first (no LLM yet).'); process.exit(1); }
  const only = opt('--only') ? new Set(opt('--only').split(',')) : null;
  const list = [...SCENARIOS.map((s) => ({ ...s, metrics: [...(BY_ID[s.id] || [])] })), ...EXTRA].filter((s) => !only || only.has(s.id));
  state.sim_defs = state.sim_defs || {};
  const engine = { type: 'retell-llm', llm_id: state.llm_id };
  for (const s of list) {
    const isLead = s.expectTag === 'New lead' && !s.vars;
    const body = {
      name: `[house] demo line: ${s.id}`,
      response_engine: engine,
      user_prompt: `${s.persona}\n\nYou are on a phone call. Keep each reply short and natural, like a real caller. Stay in character.${s.silent ? ' Your caller is silent: every reply is only "..." with no words.' : ''}`,
      metrics: [...ALWAYS, ...(isLead ? LEAD : []), ...s.metrics],
      dynamic_variables: { ...DEFAULT_VARIABLES, ...(s.vars || {}) },
      llm_model: 'gpt-4.1',
    };
    if (state.sim_defs[s.id]) {
      try { await api('PUT', `/update-test-case-definition/${state.sim_defs[s.id]}`, body); continue; } catch { /* re-create below */ }
    }
    const def = await api('POST', '/create-test-case-definition', { ...body, type: 'simulation' });
    state.sim_defs[s.id] = def.test_case_definition_id;
    writeState(state);
  }
  const byDef = Object.fromEntries(list.map((s) => [state.sim_defs[s.id], s]));
  const batch = await api('POST', '/create-batch-test', { response_engine: engine, test_case_definition_ids: Object.keys(byDef) });
  console.log(`Simulating ${list.length} conversations (batch ${batch.test_case_batch_job_id})...`);
  for (let i = 0; i < 120; i++) {
    await sleep(10000);
    const b = await api('GET', `/get-batch-test/${batch.test_case_batch_job_id}`);
    if (b.status === 'complete') break;
  }
  let runs = [];
  let key = null;
  do {
    const page = await api('GET', `/v2/list-test-runs/${batch.test_case_batch_job_id}?limit=100${key ? `&pagination_key=${encodeURIComponent(key)}` : ''}`);
    runs = runs.concat(page.items || []);
    key = page.has_more ? page.pagination_key : null;
  } while (key);

  const results = runs.map((r) => {
    const s = byDef[r.test_case_definition_id];
    const transcript = (r.transcript_snapshot && r.transcript_snapshot.transcript) || [];
    const local = gradeLocal(s, transcript);
    return {
      id: s.id, type: s.type, critical: s.critical !== false,
      retell: r.status, retell_explanation: r.result_explanation || '',
      local_failures: local.checks.filter((c) => !c.pass).map((c) => `${c.name}${c.detail ? ` (${c.detail})` : ''}`),
      pass: r.status === 'pass' && local.pass,
      ended_by_agent: Boolean(r.transcript_snapshot && r.transcript_snapshot.callEnded),
      transcript: transcript.map((t) => `${t.role === 'agent' ? 'Agent' : 'Caller'}: ${t.content}`).join('\n'),
    };
  }).sort((a, b) => list.findIndex((s) => s.id === a.id) - list.findIndex((s) => s.id === b.id));

  const file = path.join(HERE, 'sim-log.json');
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { prev = {}; }
  const merged = { ...(prev.results || {}) };
  for (const r of results) merged[r.id] = r;
  const out = { updated_at: new Date().toISOString(), results: merged };
  fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  const rows = Object.values(merged).map((r) => `| ${r.id} | ${r.type} | ${r.pass ? 'PASS' : 'FAIL'} | ${r.retell} | ${(r.pass ? '' : [r.retell === 'pass' ? '' : r.retell_explanation, ...r.local_failures].filter(Boolean).join('; ')).replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 400)} |`);
  fs.writeFileSync(path.join(HERE, 'sim-log.md'), `# Demo line: simulated conversations (pre-check, not test calls)\n\nUpdated ${out.updated_at}.\n\n| Scenario | Type | Result | Retell judge | What failed |\n|---|---|---|---|---|\n${rows.join('\n')}\n`);
  const failed = results.filter((r) => !r.pass);
  console.log(`Passed ${results.length - failed.length} of ${results.length}.`);
  for (const f of failed) console.log(`FAIL ${f.id}: ${[f.retell === 'pass' ? '' : f.retell_explanation, ...f.local_failures].filter(Boolean).join(' | ').slice(0, 600)}`);
}

main().catch((e) => { console.error(`Simulation stopped: ${e.message}`); process.exit(1); });
