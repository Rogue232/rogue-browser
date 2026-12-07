#!/usr/bin/env node
// =================== Settings (change these, then run again) ===================
const AGENT_NAME = 'Maya';                 // the name the agent gives on every call (Nick's decision)
const AI_DISCLOSURE = "Sunstead Studio's own AI agent"; // said right after the name: "Hi, this is Maya, Sunstead Studio's own AI agent, on a recorded line. …"
const AREA_CODE = 813;                     // the demo line's area code. No other area code is tried.
const VOICE_ID = '11labs-Grace';           // the voice: ElevenLabs "Grace" (Nick's pick, Dec 7). '' = pick from the preferences below
const VOICE_MODEL = 'eleven_flash_v2';     // ElevenLabs Flash (English), the model the earlier Grace calls ran on. Never Multilingual v2 or v3
const VOICE_PREFER = { providers: ['cartesia', 'inworld'], gender: 'female', accent: /american|us/i, age: /middle/i };
const MODEL = { primary: 'gpt-4.1', tier: 'fast', backup: 'gpt-4.1-mini', temperature: 0.2 }; // fast tier: shorter pauses before each reply
const CALLERS_FROM = ['US'];               // countries allowed to call the demo line (Retell rejects the rest): a cost guardrail
// ===============================================================================
//
// Sets up (or updates) Sunstead's demo phone line on Retell: the prompt and knowledge, the voice
// agent, and one phone number in the 813 area code. Safe to run again: it updates what exists
// (ids kept in scripts/demo-line/.state.json, git-ignored) instead of making duplicates.
//
//   node scripts/demo-line/setup.mjs --dry-run        build the prompt from the live FAQ; no API calls
//   node scripts/demo-line/setup.mjs --number +1...   create or update the LLM and agent, and bind this
//                                                     existing number (already in the Retell account)
//   node scripts/demo-line/setup.mjs                  update everything, on the number already bound
//   node scripts/demo-line/setup.mjs --buy            only with no number at all: buy one 813 number
//   node scripts/demo-line/setup.mjs --skip-number    update the LLM and agent only (for prompt changes)
//   node scripts/demo-line/setup.mjs --wire-inbound   also point the number's inbound webhook at the
//                                                     site (repeat-caller rule). Only after the deploy
//                                                     that has RETELL_API_KEY set in Netlify.
//   node scripts/demo-line/setup.mjs --probe          check the deployed webhook: a signed post is
//                                                     accepted, an unsigned one is refused.
//
// The key: RETELL_API_KEY from the environment or a local .env (never printed, never committed).
// The demo number is written to sunstead/.env as DEMO_LINE_NUMBER (git-ignored) for the site build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { faqFromHtml, faqFingerprint, FAQ_FINGERPRINT, buildKnowledge, buildPrompt, opening, DEFAULT_VARIABLES, agentSettings, END_CALL_TOOL } from './agent.mjs';
import { retellClient, readState, writeState, setDotEnv, pretty, SITE } from './retell-api.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');
const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const ADOPT = (() => { const i = process.argv.indexOf('--number'); return i > 0 ? process.argv[i + 1] || '' : ''; })();
const WEBHOOK = `${SITE}/.netlify/functions/retell-webhook`;
const HOUSE = 'Sunstead demo line [house]'; // "[house]": Sunstead's own line, so the cost audit skips it

async function liveFaq() {
  const res = await fetch(`${SITE}/faq/`, { headers: { 'User-Agent': 'sunstead-demo-line-setup' } });
  if (!res.ok) throw new Error(`Could not fetch the live FAQ (HTTP ${res.status})`);
  const faq = faqFromHtml(await res.text());
  if (faq.length < 10) throw new Error(`The live FAQ gave only ${faq.length} questions; refusing to build the agent on partial knowledge`);
  // The agent's fact sheet (LINEUP in agent.mjs) was condensed from this FAQ. If the FAQ changed, the
  // sheet may be out of date: stop rather than let the agent quote old facts.
  const fp = faqFingerprint(faq);
  if (fp !== FAQ_FINGERPRINT) {
    throw new Error(`The live FAQ changed since the agent's fact sheet was written (fingerprint ${fp}, expected ${FAQ_FINGERPRINT}). `
      + 'Update LINEUP in scripts/demo-line/agent.mjs to match the FAQ, set FAQ_FINGERPRINT to the new value, then run this again. Nothing was changed.');
  }
  return faq;
}

function pickVoice(voices) {
  // ElevenLabs only on a Flash model (Nick's call): Multilingual v2 and the v3 models are slower and not what he chose.
  if (/^11labs-/i.test(VOICE_ID) && !/^eleven_flash_v2(_5)?$/.test(String(VOICE_MODEL))) throw new Error(`ElevenLabs voices run on a Flash model only, not ${VOICE_MODEL}; set VOICE_MODEL to eleven_flash_v2`);
  if (VOICE_ID) return voices.find((v) => v.voice_id === VOICE_ID) || { voice_id: VOICE_ID, voice_name: VOICE_ID, provider: '?' };
  const fits = voices.filter((v) => VOICE_PREFER.providers.includes(v.provider) && (!VOICE_PREFER.gender || v.gender === VOICE_PREFER.gender));
  const american = fits.filter((v) => VOICE_PREFER.accent.test(String(v.accent || '')));
  const adult = american.filter((v) => VOICE_PREFER.age.test(String(v.age || '')));
  const pool = adult.length ? adult : american.length ? american : fits;
  // Providers in order of preference.
  pool.sort((a, b) => VOICE_PREFER.providers.indexOf(a.provider) - VOICE_PREFER.providers.indexOf(b.provider));
  return pool[0] || null;
}

async function main() {
  const faq = await liveFaq();
  const knowledge = buildKnowledge();
  const prompt = buildPrompt({ agentName: AGENT_NAME, aiDisclosure: AI_DISCLOSURE, knowledge });
  const begin = opening({ agentName: AGENT_NAME, aiDisclosure: AI_DISCLOSURE });
  const settings = agentSettings({ webhookUrl: WEBHOOK });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'prompt.txt'), `${prompt}\n`);
  fs.writeFileSync(path.join(OUT, 'opening.txt'), `${begin}\n`);
  fs.writeFileSync(path.join(OUT, 'agent-settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
  console.log(`Knowledge: the fact sheet (checked against ${faq.length} live FAQ answers). Prompt: ${prompt.length} characters.`);
  console.log(`Opening: "${begin}"`);
  console.log(`Review: scripts/demo-line/out/prompt.txt`);
  if (DRY) { console.log('Dry run: nothing sent to Retell.'); return; }

  const client = retellClient();
  if (!client) {
    console.error('No RETELL_API_KEY in the environment or in a local .env file (sunstead/.env). Nothing was changed.');
    process.exit(1);
  }
  const { api, sign } = client;
  const state = readState();

  if (args.has('--probe')) return probe(sign);

  // 1. The LLM: prompt, opening (said word for word, first, on every call), end-call tool, model.
  const llmBody = {
    general_prompt: prompt,
    begin_message: begin, // the same words on every call
    start_speaker: 'agent',
    general_tools: [END_CALL_TOOL],
    default_dynamic_variables: DEFAULT_VARIABLES,
    model_config: { type: 'cascading', primary: { model: MODEL.primary, tier: MODEL.tier }, backup: { model: MODEL.backup }, temperature: MODEL.temperature },
  };
  const llm = state.llm_id ? await api('PATCH', `/update-retell-llm/${state.llm_id}`, llmBody) : await api('POST', '/create-retell-llm', llmBody);
  state.llm_id = llm.llm_id || state.llm_id;
  writeState(state);
  console.log(`LLM ready: ${state.llm_id}`);

  // 2. The voice.
  const voices = await api('GET', '/list-voices');
  const voice = pickVoice(Array.isArray(voices) ? voices : []);
  if (!voice) throw new Error('No voice matched the preferences; set VOICE_ID at the top of this file');
  console.log(`Voice: ${voice.voice_name} (${voice.provider}, ${voice.voice_id}, model ${VOICE_MODEL || 'default'})${voice.preview_audio_url ? ` preview: ${voice.preview_audio_url}` : ''}`);

  // 3. The agent.
  const agentBody = { agent_name: HOUSE, voice_id: voice.voice_id, voice_model: VOICE_MODEL, response_engine: { type: 'retell-llm', llm_id: state.llm_id }, ...settings };
  const agent = state.agent_id ? await api('PATCH', `/update-agent/${state.agent_id}`, agentBody) : await api('POST', '/create-agent', agentBody);
  state.agent_id = agent.agent_id || state.agent_id;
  writeState(state);
  console.log(`Agent ready: ${state.agent_id}`);

  if (args.has('--skip-number')) { console.log('Number step skipped (--skip-number).'); return; }

  // 4. The number: one 813 number, bound to the agent. An existing number is always used rather than
  // bought: --number +1XXXXXXXXXX adopts one that's already in the Retell account, and if the account
  // already holds any number in this area code, setup stops instead of buying another.
  const numberBody = { nickname: HOUSE, inbound_agents: [{ agent_id: state.agent_id, weight: 1, agent_version: 'latest' }], allowed_inbound_country_list: CALLERS_FROM };
  if (args.has('--wire-inbound')) numberBody.inbound_webhook_url = WEBHOOK;
  const listed = await api('GET', '/v2/list-phone-numbers?limit=1000');
  const owned = (Array.isArray(listed) ? listed : (listed && listed.items) || []).map((n) => n.phone_number);
  const asked = ADOPT ? `+1${ADOPT.replace(/\D/g, '').slice(-10)}` : '';
  if (asked) {
    if (!owned.includes(asked)) throw new Error(`${pretty(asked)} isn't in this Retell account. Nothing was bought or changed.`);
    state.phone_number = asked;
    writeState(state);
  }
  if (state.phone_number) {
    await api('PATCH', `/update-phone-number/${encodeURIComponent(state.phone_number)}`, numberBody);
  } else {
    const sameArea = owned.filter((n) => n.startsWith(`+1${AREA_CODE}`));
    if (sameArea.length) {
      throw new Error(`The account already has ${sameArea.map(pretty).join(', ')}. Run again with --number <that number> to use it. Nothing was bought.`);
    }
    if (!args.has('--buy')) throw new Error('No demo number yet. Pass --number <an existing number> to use one, or --buy to buy a new 813 number. Nothing was bought.');
    let num;
    try {
      num = await api('POST', '/create-phone-number', { area_code: AREA_CODE, country_code: 'US', ...numberBody });
    } catch (e) {
      throw new Error(`Could not get a ${AREA_CODE} number from Retell (${e.message}). No other area code was tried.`);
    }
    state.phone_number = num.phone_number;
    writeState(state);
  }
  setDotEnv('DEMO_LINE_NUMBER', state.phone_number);
  console.log(`Demo line: ${pretty(state.phone_number)}${args.has('--wire-inbound') ? ' (inbound webhook on)' : ''}`);
  console.log('Next: node scripts/demo-line/test-calls.mjs');
}

async function probe(sign) {
  const body = JSON.stringify({ event: 'call_inbound', call_inbound: { from_number: '+10000000000', to_number: '+10000000001', call_id: `probe_${Date.now()}` } });
  const signed = await fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-retell-signature': await sign(body) }, body });
  const unsigned = await fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const data = await signed.json().catch(() => ({}));
  const ok = signed.status === 200 && data.call_inbound && unsigned.status === 401;
  console.log(`Signed probe: HTTP ${signed.status}${data.call_inbound ? ' with dynamic variables' : ''}. Unsigned probe: HTTP ${unsigned.status}.`);
  console.log(ok ? 'Webhook check passed: safe to run --wire-inbound.' : 'Webhook check FAILED: is RETELL_API_KEY set in Netlify, and was the site deployed after?');
  if (!ok) process.exit(1);
}

main().catch((e) => { console.error(`Setup stopped: ${e.message}`); process.exit(1); });
