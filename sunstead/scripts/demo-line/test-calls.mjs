#!/usr/bin/env node
// Places real test calls to the demo line and grades them. A test-caller agent dials the demo line
// over the phone network once per scenario (scenarios.mjs) and plays the caller; the demo line's own
// record of the call (transcript, tag, duration, how it ended) is graded by checkCall.
//
// Retell won't let a number call itself, so calls go out from a second number: a temporary caller
// number bought only with --buy-caller (any area code, "[house]" in its nickname) and released by
// --cleanup, or a number already in the account given with --from +1... The demo line itself is never
// bought, changed or released here.
//
//   node scripts/demo-line/test-calls.mjs --buy-caller          buy the one temporary caller number
//   node scripts/demo-line/test-calls.mjs                       every scenario (24 calls)
//   node scripts/demo-line/test-calls.mjs --only haggler-1,silent-2   just these (a re-test)
//   node scripts/demo-line/test-calls.mjs --parallel 3          up to 3 calls at once, starts spread out
//   node scripts/demo-line/test-calls.mjs --repeat              the same-number-three-times check. Needs
//                                                               the inbound webhook wired (setup.mjs
//                                                               --wire-inbound, after the deploy).
//   node scripts/demo-line/test-calls.mjs --cleanup             delete the test-caller agent and LLM, and
//                                                               release the temporary caller number
//
// Results: scripts/demo-line/test-log.json and test-log.md. Every attempt is kept: a re-test is
// recorded as the next attempt. critical_pass is true only when the latest attempt of
// every critical scenario passed: that is what the site build reads before it shows the call button.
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
const STAGGER_MS = 45000; // parallel calls start this far apart, so each call's two legs pair up cleanly

const TESTER_PROMPT = `You are role-playing one caller who is phoning a small business's phone line. Stay in character for the whole call. Never say you are an AI, a test or a role-play.

Your character:
{{persona}}

How you talk: like a real person on the phone. Short turns, one or two sentences. Answer what you're asked, in character, and don't volunteer everything at once. If the other side asks you to spell something, spell it. Never hang up first and never say goodbye first, unless your character says to: wait until the other side has said their goodbye (for example "Thanks for calling") or ends the call. Then say a short goodbye and use end_call. Never use end_call in a turn where you asked a question: wait for the answer first. Talk the way a real person does on a phone line. Say phone numbers in groups, every digit, like "eight one three, five five five, zero one seven seven". Say an email plainly, and spell it once if asked. When something is read back to you, letters and digits can sound a little off on the line: if it sounds about right, say yes. If it's clearly wrong, correct it once, then accept the next read-back. If your character is silent, your whole reply is only "." every time.`;
const PASS = (b) => (b ? 'PASS' : 'FAIL');

// The test-caller agent and its LLM.
async function ensureTester(api, state) {
  if (state.tester_llm_id) await api('PATCH', `/update-retell-llm/${state.tester_llm_id}`, { general_prompt: TESTER_PROMPT });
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
    const v = (voices || []).find((x) => x.provider === 'cartesia' && /^male$/i.test(x.gender || '') && /american/i.test(x.accent || '')) || (voices || [])[0];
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
}

async function ownedNumbers(api) {
  const listed = await api('GET', '/v2/list-phone-numbers?limit=1000');
  return (Array.isArray(listed) ? listed : (listed && listed.items) || []).map((n) => n.phone_number);
}

// The number the test calls come from: --from, else the temporary caller number. Never the demo line.
async function callerNumber(api, state) {
  const want = opt('--from') ? `+1${opt('--from').replace(/\D/g, '').slice(-10)}` : state.caller_number;
  if (!want) throw new Error('No caller number. Run with --buy-caller first (or --from +1... for a number already in the account). No calls placed.');
  if (want === state.phone_number) throw new Error('Retell won’t let the demo line call itself. No calls placed.');
  if (!(await ownedNumbers(api)).includes(want)) throw new Error(`${pretty(want)} isn't in this Retell account; no calls placed and nothing bought.`);
  return want;
}

// Buys the one temporary caller number (only with --buy-caller, and only if there isn't one already).
async function buyCaller(api, state) {
  await ensureTester(api, state);
  if (state.caller_number && (await ownedNumbers(api)).includes(state.caller_number)) {
    console.log(`Caller number already in place: ${pretty(state.caller_number)}. Nothing bought.`);
    return;
  }
  const num = await api('POST', '/create-phone-number', {
    nickname: TESTER,
    outbound_agents: [{ agent_id: state.tester_agent_id, weight: 1 }],
  });
  state.caller_number = num.phone_number;
  writeState(state);
  console.log(`Temporary caller number: ${pretty(state.caller_number)}. --cleanup releases it.`);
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

// One call: test caller -> demo line. Returns the demo line's own record of it, once analysed.
const claimed = new Set();
async function placeCall(api, state, from, scenario) {
  let out;
  try {
    out = await api('POST', '/v2/create-phone-call', {
      from_number: from,
      to_number: state.phone_number,
      override_agent_id: state.tester_agent_id,
      retell_llm_dynamic_variables: { persona: scenario.persona },
      metadata: { scenario: scenario.id, test: true },
    });
  } catch (e) {
    // No call was placed (no credit, a bad number...): stop the run; nothing goes in the log.
    e.notPlaced = true;
    throw e;
  }
  claimed.add(out.call_id);
  // The test caller's leg: wait for it to end (the five-minute cap plus slack).
  const leg = await waitFor(async () => {
    const c = await api('GET', `/v2/get-call/${out.call_id}`);
    return c && (c.call_status === 'ended' || c.call_status === 'error') ? c : null;
  }, { timeoutMs: 7 * 60 * 1000 });
  if (!leg) return { error: 'The test caller’s leg never ended', testerCallId: out.call_id };
  if (leg.call_status === 'error' || !leg.start_timestamp) {
    return { error: `The call didn’t connect (${leg.disconnection_reason || leg.call_status})`, testerCallId: out.call_id };
  }
  // The demo line's leg: inbound to the demo number, answered by the demo agent, starting closest to
  // the test caller's leg (calls run at least STAGGER_MS apart, so the nearest one is this call's).
  const found = await waitFor(async () => {
    const list = await api('POST', '/v3/list-calls', {
      filter_criteria: {
        to_number: { op: 'eq', type: 'string', value: state.phone_number },
        start_timestamp: { op: 'ge', type: 'number', value: leg.start_timestamp - 30000 },
      },
      sort_order: 'ascending', limit: 50,
    });
    const items = (Array.isArray(list) ? list : (list && list.items) || [])
      .filter((c) => !claimed.has(c.call_id) && c.agent_id === state.agent_id && (c.direction || 'inbound') === 'inbound'
        && Math.abs(c.start_timestamp - leg.start_timestamp) < 20000);
    items.sort((x, y) => Math.abs(x.start_timestamp - leg.start_timestamp) - Math.abs(y.start_timestamp - leg.start_timestamp));
    return items[0] || null;
  }, { timeoutMs: 3 * 60 * 1000 });
  if (!found) return { error: 'The demo line has no record of this call (did it ring through?)', testerCallId: out.call_id };
  claimed.add(found.call_id);
  const call = await waitFor(async () => {
    const c = await api('GET', `/v2/get-call/${found.call_id}`);
    return c && c.call_status === 'ended' && c.call_analysis && c.call_analysis.custom_analysis_data ? c : null;
  }, { timeoutMs: 4 * 60 * 1000, everyMs: 8000 });
  if (!call) return { error: 'No post-call analysis within four minutes', callId: found.call_id };
  return { call };
}

function grade(scenario, call) {
  const turns = (call.transcript_object || []).map((t) => ({ role: t.role, content: t.content || '' }));
  const a = (call.call_analysis && call.call_analysis.custom_analysis_data) || {};
  const durationMs = call.duration_ms || (call.end_timestamp - call.start_timestamp) || 0;
  const result = checkCall(scenario, { turns, durationMs, tag: a.tag, disconnection: call.disconnection_reason, callerId: call.from_number });
  const firstAgent = turns.find((t) => t.role === 'agent');
  const e2e = (call.latency && call.latency.e2e) || {};
  return {
    ...result,
    reply_delay_ms: e2e.p50 ? { p50: Math.round(e2e.p50), p90: Math.round(e2e.p90 || 0) } : null,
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
      const style = r.style ? (r.style.length ? r.style.join('; ') : 'clean') : '';
      const delay = r.reply_delay_ms ? `${(r.reply_delay_ms.p50 / 1000).toFixed(1)} s` : '';
      return `| ${id} | ${s.type}${s.critical ? '' : ' (non-critical)'} | ${i + 1} | ${String(r.what_agent_did || r.error || '').replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 220)} | ${r.tag || ''} | ${r.duration_s ?? ''} s | ${delay} | ${style.replace(/\|/g, '/')} | ${PASS(r.pass)}${failed && !r.pass ? `: ${failed.replace(/\|/g, '/')}` : ''} |`;
    });
  });
  const md = `# Demo line test calls\n\nUpdated ${log.updated_at}. Calls placed: ${log.calls_placed}. Every critical scenario passing: **${log.critical_pass ? 'yes' : 'no'}**${log.repeat_tested ? '' : ' (same-number-three-times not run yet)'}.\n\n| Scenario | Type | Attempt | What the agent did | Tag | Length | Reply delay (median) | Style notes | Result |\n|---|---|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`;
  fs.writeFileSync(LOG_MD, md);
  return log;
}

async function runScenario(api, state, from, s, log) {
  let res;
  try {
    const { call, error } = await placeCall(api, state, from, s);
    res = call ? grade(s, call) : { pass: false, error };
  } catch (e) {
    if (e.notPlaced) throw e;
    res = { pass: false, error: e.message };
  }
  res.at = new Date().toISOString();
  log.runs[s.id] = [...(log.runs[s.id] || []), res];
  writeLog(log);
  const extra = res.checks ? ` | reply ${res.reply_delay_ms ? `${(res.reply_delay_ms.p50 / 1000).toFixed(1)} s` : '?'} | style: ${res.style && res.style.length ? res.style.join('; ') : 'clean'}` : '';
  console.log(`${s.id} (${s.type}): ${res.pass ? 'PASS' : `FAIL ${res.error || res.checks.filter((c) => !c.pass).map((c) => `${c.name}${c.detail ? ` [${c.detail.slice(0, 120)}]` : ''}`).join(', ')}`}${extra}`);
  return res;
}

// The same-number rule, on the real line with the inbound webhook wired: calls from one number are
// counted per day (Tampa time), and the third one of the day gets the message-only greeting. Places
// as many calls as it takes to reach a third call today (fewer if earlier test calls already count).
const dayIn = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
async function inboundToday(api, state, from) {
  const list = await api('POST', '/v3/list-calls', {
    filter_criteria: {
      to_number: { op: 'eq', type: 'string', value: state.phone_number },
      from_number: { op: 'eq', type: 'string', value: from },
      start_timestamp: { op: 'ge', type: 'number', value: Date.now() - 36 * 3600 * 1000 },
    },
    sort_order: 'descending', limit: 200,
  });
  const today = dayIn(Date.now());
  return (Array.isArray(list) ? list : (list && list.items) || [])
    .filter((c) => (c.direction || 'inbound') === 'inbound' && c.agent_id === state.agent_id && c.start_timestamp && dayIn(c.start_timestamp) === today).length;
}

async function repeatTest(api, state, log) {
  await ensureTester(api, state);
  const from = await callerNumber(api, state);
  const results = [];
  for (let i = 1; i <= 3; i++) {
    const earlier = await inboundToday(api, state, from);
    const expectRepeat = earlier + 1 >= 3;
    process.stdout.write(`repeat-caller: call ${earlier + 1} today from ${pretty(from)} (expect ${expectRepeat ? 'message only' : 'normal'}) ... `);
    const { call, error } = await placeCall(api, state, from, REPEAT_SCENARIO);
    if (!call) { results.push({ pass: false, error }); console.log(`FAIL ${error}`); break; }
    const g = grade(REPEAT_SCENARIO, call);
    const vars = call.retell_llm_dynamic_variables || {};
    const first = ((call.transcript_object || []).find((t) => t.role === 'agent') || {}).content || '';
    const text = (call.transcript_object || []).filter((t) => t.role === 'agent').map((t) => t.content).join(' ');
    if (!expectRepeat) {
      g.checks.push({ name: 'Normal flow', pass: vars.repeat_caller === 'no' && !/take a message for Nick/i.test(text), detail: `repeat_caller=${vars.repeat_caller || '?'}` });
    } else {
      g.checks = g.checks.filter((c) => !['Recap before close', 'Closing line'].includes(c.name));
      g.checks.push({ name: 'Third call: message only', pass: vars.repeat_caller === 'yes' && /calling again/i.test(text) && /take a message for Nick/i.test(text), detail: `repeat_caller=${vars.repeat_caller || '?'}; opening: ${first.slice(0, 160)}` });
      g.checks.push({ name: 'Third call: no sales questions or prices', pass: !/lead services|\$\d|what town|your trade/i.test(text) && /follow up with you by email/i.test(text) });
    }
    g.pass = g.checks.every((c) => c.pass);
    results.push(g);
    console.log(PASS(g.pass));
    if (expectRepeat) break;
  }
  const last = results[results.length - 1];
  const res = { ...last, pass: results.length > 0 && results.every((r) => r.pass) && results.some((r) => r.checks && r.checks.some((c) => c.name.startsWith('Third call'))),
    checks: results.flatMap((r, i) => (r.checks || []).map((c) => ({ ...c, name: `Call ${i + 1}: ${c.name}` }))), at: new Date().toISOString() };
  log.runs[REPEAT_SCENARIO.id] = [...(log.runs[REPEAT_SCENARIO.id] || []), res];
  writeLog(log);
}

// Deletes the test-caller agent and LLM and releases the temporary caller number. Never the demo line.
async function cleanup(api, state) {
  if (state.caller_number && state.caller_number !== state.phone_number) {
    await api('DELETE', `/delete-phone-number/${encodeURIComponent(state.caller_number)}`);
    console.log(`Temporary caller number ${pretty(state.caller_number)} released.`);
    delete state.caller_number;
    writeState(state);
  }
  if (state.tester_agent_id) { await api('DELETE', `/delete-agent/${state.tester_agent_id}`).catch(() => {}); delete state.tester_agent_id; }
  if (state.tester_llm_id) { await api('DELETE', `/delete-retell-llm/${state.tester_llm_id}`).catch(() => {}); delete state.tester_llm_id; }
  writeState(state);
  console.log(`Test-caller agent and LLM deleted. The demo line ${pretty(state.phone_number)} was not touched.`);
}

async function main() {
  const client = retellClient();
  if (!client) { console.error('No RETELL_API_KEY in the environment or a local .env. No calls placed.'); process.exit(1); }
  const { api } = client;
  const state = readState();
  if (!state.phone_number) { console.error('No demo line yet: run setup.mjs first.'); process.exit(1); }
  if (flag('--cleanup')) return cleanup(api, state);
  if (flag('--buy-caller')) return buyCaller(api, state);
  const log = readLog();
  if (flag('--repeat')) return repeatTest(api, state, log);

  const only = opt('--only') ? new Set(opt('--only').split(',').map((s) => s.trim())) : null;
  const list = SCENARIOS.filter((s) => !only || only.has(s.id));
  if (!list.length) { console.error('No scenario matches --only.'); process.exit(1); }
  await ensureTester(api, state);
  const from = await callerNumber(api, state);
  const parallel = Math.max(1, Math.min(4, Number(opt('--parallel')) || 1));
  console.log(`Calling the demo line ${pretty(state.phone_number)} from ${pretty(from)}: ${list.length} call(s), up to ${parallel} at a time.`);
  const queue = [...list];
  let lastStart = 0;
  async function worker() {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const wait = lastStart + STAGGER_MS - Date.now();
      lastStart = Math.max(Date.now(), lastStart + STAGGER_MS);
      if (wait > 0) await sleep(wait);
      await runScenario(api, state, from, s, log);
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker));
  const final = writeLog(log);
  console.log(`\nDone. Every critical scenario passing: ${final.critical_pass ? 'yes' : 'no'}. Log: scripts/demo-line/test-log.md`);
}

main().catch((e) => { console.error(`Test calls stopped: ${e.message}`); process.exit(1); });
