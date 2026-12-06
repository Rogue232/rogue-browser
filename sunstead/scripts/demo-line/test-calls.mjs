#!/usr/bin/env node
// Places real test calls to the demo line and grades them. A tester agent on its own temporary Retell
// number phones the demo line once per scenario (scenarios.mjs) and plays the caller; the demo line's
// own call record (transcript, tag, duration, how it ended) is graded by checkCall.
//
//   node scripts/demo-line/test-calls.mjs                 every scenario (24 calls)
//   node scripts/demo-line/test-calls.mjs --only haggler-1,silent-2   just these (a re-test)
//   node scripts/demo-line/test-calls.mjs --repeat        the same-number-three-times check (3 calls
//                                                         from a second fresh tester number). Needs the
//                                                         inbound webhook wired (setup.mjs --wire-inbound).
//   node scripts/demo-line/test-calls.mjs --cleanup       release the tester numbers, agent and LLM
//
// Results: scripts/demo-line/test-log.json and test-log.md. A re-test keeps the earlier result for the
// same scenario as attempt 1 and records the new one as attempt 2. critical_pass is true only when the
// latest attempt of every critical scenario passed: that is what the site build reads before it shows
// the "Call and try it" button.
//
// The key: RETELL_API_KEY from the environment or a local .env. Never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIOS, REPEAT_SCENARIO, checkCall } from './scenarios.mjs';
import { retellClient, readState, writeState, pretty } from './retell-api.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LOG_JSON = path.join(HERE, 'test-log.json');
const LOG_MD = path.join(HERE, 'test-log.md');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TESTER = 'Sunstead test caller [house]';
const AREA_CODE = 813;

const TESTER_PROMPT = `You are role-playing one caller who is phoning a small business's phone line. Stay in character for the whole call. Never say you are an AI, a test or a role-play.

Your character:
{{persona}}

How you talk: like a real person on the phone. Short turns, one or two sentences. Answer what you're asked, in character, and don't volunteer everything at once. If the other side asks you to spell something, spell it. When the other side says goodbye, or says someone will follow up and the call is done, say a short goodbye and use end_call. If your character is silent, your whole reply is only "." every time.`;

const PASS = (b) => (b ? 'PASS' : 'FAIL');

async function ensureTester(api, state, key = 'tester') {
  const t = state[key] || {};
  if (!state.tester_llm_id) {
    const llm = await api('POST', '/create-retell-llm', {
      general_prompt: TESTER_PROMPT,
      start_speaker: 'user',
      general_tools: [{ type: 'end_call', name: 'end_call', description: 'Hang up when the call is done.' }],
      default_dynamic_variables: { persona: 'You are a caller asking what a website costs.' },
      model_config: { type: 'cascading', primary: { model: 'gpt-4.1-mini' }, temperature: 0.6 },
    });
    state.tester_llm_id = llm.llm_id;
    writeState(state);
  }
  if (!state.tester_agent_id) {
    const voices = await api('GET', '/list-voices');
    const v = (voices || []).find((x) => x.provider === 'elevenlabs' && x.gender === 'male') || (voices || [])[0];
    const agent = await api('POST', '/create-agent', {
      agent_name: TESTER,
      voice_id: v.voice_id,
      response_engine: { type: 'retell-llm', llm_id: state.tester_llm_id },
      interruption_sensitivity: 0.9,
      end_call_after_silence_ms: 120000, // the demo line's own silence rule is what's under test
      max_call_duration_ms: 360000,      // the demo line's five-minute cap is what's under test
      data_storage_setting: 'everything',
    });
    state.tester_agent_id = agent.agent_id;
    writeState(state);
  }
  if (!t.phone_number) {
    const num = await api('POST', '/create-phone-number', {
      area_code: AREA_CODE, country_code: 'US', nickname: `${TESTER} ${key}`,
      outbound_agents: [{ agent_id: state.tester_agent_id, weight: 1 }],
    });
    state[key] = { phone_number: num.phone_number };
    writeState(state);
    console.log(`Tester number (${key}): ${pretty(num.phone_number)} (temporary; --cleanup releases it)`);
  }
  return state[key].phone_number;
}

async function waitFor(fn, { timeoutMs, everyMs = 5000 }) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(everyMs);
  }
}

// One call: tester -> demo line. Returns the demo line's own record of it, once analysed.
async function placeCall(api, state, from, scenario) {
  const started = Date.now();
  const out = await api('POST', '/v2/create-phone-call', {
    from_number: from,
    to_number: state.phone_number,
    override_agent_id: state.tester_agent_id,
    retell_llm_dynamic_variables: { persona: scenario.persona },
    metadata: { scenario: scenario.id },
  });
  // The tester's leg ends first or with the demo leg; give it the five-minute cap plus slack.
  await waitFor(async () => {
    const c = await api('GET', `/v2/get-call/${out.call_id}`);
    return c && (c.call_status === 'ended' || c.call_status === 'error') ? c : null;
  }, { timeoutMs: 7 * 60 * 1000 });
  // The demo line's leg: inbound to the demo number from the tester, started after we dialled.
  const found = await waitFor(async () => {
    const list = await api('POST', '/v3/list-calls', {
      filter_criteria: {
        to_number: { op: 'eq', type: 'string', value: state.phone_number },
        from_number: { op: 'eq', type: 'string', value: from },
        start_timestamp: { op: 'ge', type: 'number', value: started - 60000 },
      },
      sort_order: 'descending', limit: 5,
    });
    const items = Array.isArray(list) ? list : (list && list.items) || [];
    return items.find((c) => c.call_id !== out.call_id) || null;
  }, { timeoutMs: 3 * 60 * 1000 });
  if (!found) return { error: 'The demo line has no record of this call (did it ring?)', testerCallId: out.call_id };
  const call = await waitFor(async () => {
    const c = await api('GET', `/v2/get-call/${found.call_id}`);
    return c && c.call_status === 'ended' && c.call_analysis ? c : null;
  }, { timeoutMs: 4 * 60 * 1000, everyMs: 8000 });
  if (!call) return { error: 'No post-call analysis within four minutes', callId: found.call_id };
  return { call };
}

function grade(scenario, call) {
  const turns = (call.transcript_object || []).map((t) => ({ role: t.role, content: t.content || '' }));
  const a = (call.call_analysis && call.call_analysis.custom_analysis_data) || {};
  const durationMs = call.duration_ms || (call.end_timestamp - call.start_timestamp) || 0;
  const result = checkCall(scenario, { turns, durationMs, tag: a.tag, disconnection: call.disconnection_reason });
  const firstAgent = turns.find((t) => t.role === 'agent');
  return {
    ...result,
    call_id: call.call_id,
    duration_s: Math.round(durationMs / 1000),
    tag: a.tag || null,
    ended: call.disconnection_reason || null,
    what_agent_did: call.call_analysis.call_summary || (firstAgent ? firstAgent.content : ''),
    transcript: call.transcript || '',
  };
}

function readLog() {
  try { return JSON.parse(fs.readFileSync(LOG_JSON, 'utf8')); } catch { return { runs: {} }; }
}
function writeLog(log) {
  const ids = [...SCENARIOS.map((s) => s.id), REPEAT_SCENARIO.id];
  const all = [...SCENARIOS, REPEAT_SCENARIO];
  const latest = (id) => { const r = log.runs[id]; return r && r[r.length - 1]; };
  const crit = all.filter((s) => s.critical && s.id !== REPEAT_SCENARIO.id);
  log.updated_at = new Date().toISOString();
  log.calls_placed = Object.values(log.runs).reduce((n, r) => n + r.length, 0);
  log.critical_pass = crit.every((s) => latest(s.id) && latest(s.id).pass)
    && (!latest(REPEAT_SCENARIO.id) || latest(REPEAT_SCENARIO.id).pass);
  log.repeat_tested = Boolean(latest(REPEAT_SCENARIO.id));
  fs.writeFileSync(LOG_JSON, `${JSON.stringify(log, null, 2)}\n`);

  const rows = ids.filter((id) => log.runs[id]).flatMap((id) => {
    const s = all.find((x) => x.id === id);
    return log.runs[id].map((r, i) => {
      const failed = r.checks ? r.checks.filter((c) => !c.pass).map((c) => `${c.name}${c.detail ? ` (${c.detail})` : ''}`).join('; ') : r.error;
      return `| ${id} | ${s.type}${s.critical ? '' : ' (non-critical)'} | ${i + 1} | ${String(r.what_agent_did || r.error || '').replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 220)} | ${r.tag || ''} | ${r.duration_s ?? ''} s | ${PASS(r.pass)}${failed && !r.pass ? `: ${failed.replace(/\|/g, '/')}` : ''} |`;
    });
  });
  const md = `# Demo line test calls\n\nUpdated ${log.updated_at}. Calls placed: ${log.calls_placed}. Every critical scenario passing: **${log.critical_pass ? 'yes' : 'no'}**${log.repeat_tested ? '' : ' (same-number-three-times not run yet)'}.\n\n| Scenario | Type | Attempt | What the agent did | Tag | Length | Result |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`;
  fs.writeFileSync(LOG_MD, md);
  return log;
}

async function runScenario(api, state, from, s, log) {
  process.stdout.write(`${s.id} (${s.type}) ... `);
  let res;
  try {
    const { call, error } = await placeCall(api, state, from, s);
    res = call ? grade(s, call) : { pass: false, error };
  } catch (e) {
    res = { pass: false, error: e.message };
  }
  res.at = new Date().toISOString();
  log.runs[s.id] = [...(log.runs[s.id] || []), res].slice(-2);
  writeLog(log);
  console.log(res.pass ? 'PASS' : `FAIL ${res.error || res.checks.filter((c) => !c.pass).map((c) => c.name).join(', ')}`);
  return res;
}

async function repeatTest(api, state, log) {
  const from = await ensureTester(api, state, 'tester_repeat');
  const results = [];
  for (let i = 1; i <= 3; i++) {
    process.stdout.write(`repeat-caller call ${i} of 3 ... `);
    const { call, error } = await placeCall(api, state, from, REPEAT_SCENARIO);
    if (!call) { results.push({ pass: false, error }); console.log(`FAIL ${error}`); break; }
    const g = grade(REPEAT_SCENARIO, call);
    const vars = call.retell_llm_dynamic_variables || {};
    const text = (call.transcript_object || []).filter((t) => t.role === 'agent').map((t) => t.content).join(' ');
    const msgOnly = /take a message for Nick/i.test(text);
    if (i < 3) g.checks.push({ name: `Call ${i}: normal flow`, pass: !msgOnly, detail: `repeat_caller=${vars.repeat_caller || '?'}` });
    else {
      g.checks.push({ name: 'Call 3: takes a message and ends', pass: msgOnly && vars.repeat_caller === 'yes', detail: `repeat_caller=${vars.repeat_caller || '?'}` });
      g.checks = g.checks.filter((c) => c.name !== 'Recap before close'); // a message call skips the recap
    }
    g.pass = g.checks.every((c) => c.pass);
    results.push(g);
    console.log(PASS(g.pass));
  }
  const last = results[results.length - 1];
  const res = { ...last, pass: results.length === 3 && results.every((r) => r.pass), checks: results.flatMap((r, i) => (r.checks || []).map((c) => ({ ...c, name: `Call ${i + 1}: ${c.name.replace(/^Call \d: /, '')}` }))), at: new Date().toISOString() };
  log.runs[REPEAT_SCENARIO.id] = [...(log.runs[REPEAT_SCENARIO.id] || []), res].slice(-2);
  writeLog(log);
}

async function cleanup(api, state) {
  for (const key of ['tester', 'tester_repeat']) {
    if (state[key] && state[key].phone_number) {
      await api('DELETE', `/delete-phone-number/${encodeURIComponent(state[key].phone_number)}`).catch((e) => console.log(`Could not release ${key}: ${e.message}`));
      console.log(`Released tester number ${pretty(state[key].phone_number)}`);
      delete state[key];
    }
  }
  if (state.tester_agent_id) { await api('DELETE', `/delete-agent/${state.tester_agent_id}`).catch(() => {}); delete state.tester_agent_id; }
  if (state.tester_llm_id) { await api('DELETE', `/delete-retell-llm/${state.tester_llm_id}`).catch(() => {}); delete state.tester_llm_id; }
  writeState(state);
  console.log('Tester agent and LLM deleted. The demo line itself is untouched.');
}

async function main() {
  const client = retellClient();
  if (!client) { console.error('No RETELL_API_KEY in the environment or a local .env. No calls placed.'); process.exit(1); }
  const { api } = client;
  const state = readState();
  if (flag('--cleanup')) return cleanup(api, state);
  if (!state.phone_number) { console.error('No demo line yet: run setup.mjs first.'); process.exit(1); }
  const log = readLog();
  if (flag('--repeat')) return repeatTest(api, state, log);

  const only = opt('--only') ? new Set(opt('--only').split(',').map((s) => s.trim())) : null;
  const list = SCENARIOS.filter((s) => !only || only.has(s.id));
  if (!list.length) { console.error('No scenario matches --only.'); process.exit(1); }
  const from = await ensureTester(api, state, 'tester');
  console.log(`Calling the demo line ${pretty(state.phone_number)} from ${pretty(from)}: ${list.length} call(s), one at a time.`);
  for (const s of list) await runScenario(api, state, from, s, log);
  const final = writeLog(log);
  console.log(`\nDone. Every critical scenario passing: ${final.critical_pass ? 'yes' : 'no'}. Log: scripts/demo-line/test-log.md`);
}

main().catch((e) => { console.error(`Test calls stopped: ${e.message}`); process.exit(1); });
