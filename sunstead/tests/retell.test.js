// The demo phone line: Retell's webhook signature check (unsigned and forged posts refused before
// anything is read), the post-call summary email to hello@, the repeat-caller count, the agent's
// prompt and settings, the test-call grader, and the site gate (no number or a failed guardrail
// means no call button anywhere). No network: Retell is a fetch stand-in, Supabase is in memory.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { makeFakeDb } = require('./helpers/fake-db');

const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);
const KEY = 'retell-key-for-tests';
process.env.RETELL_API_KEY = KEY;
delete process.env.DEMO_LINE_TEST_CALLERS;

const fake = makeFakeDb();
const sb = require(lib('supabase.js'));
sb.db = fake.db;
const email = require(lib('email.js'));
let sent = [];
let emailFails = false;
email.sendEmail = async (m) => { if (emailFails) throw new Error('Resend down'); sent.push(m); return { id: 'x' }; };
const retell = require(lib('retell.js'));
const fn = require(path.join(ROOT, 'netlify', 'functions', 'retell-webhook.js'));
const { callsToday, summaryFrom } = fn._internals;

let recentCalls = [];
let storedCalls = {};
let fetches = [];
global.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  fetches.push({ host: u.host, path: u.pathname, auth: (opts.headers || {}).Authorization });
  const reply = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body), json: async () => body });
  if (u.host === 'api.retellai.com' && u.pathname === '/v3/list-calls') return reply(200, { items: recentCalls, has_more: false });
  if (u.host === 'api.retellai.com' && u.pathname.startsWith('/v2/get-call/') && storedCalls[decodeURIComponent(u.pathname.slice(13))]) {
    return reply(200, storedCalls[decodeURIComponent(u.pathname.slice(13))]);
  }
  return reply(404, {});
};

beforeEach(() => { fake.reset(); sent = []; emailFails = false; recentCalls = []; storedCalls = {}; fetches = []; delete process.env.DEMO_LINE_TEST_CALLERS; });

const signFor = (raw, key = KEY, ms = Date.now()) => `v=${ms},d=${crypto.createHmac('sha256', key).update(`${raw}${ms}`).digest('hex')}`;
const post = (body, headers = {}) => fn.handler({ httpMethod: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

const ANALYZED = {
  event: 'call_analyzed',
  call: {
    call_id: 'call_abc123', from_number: '+18135550142', to_number: '+18135550100', agent_name: 'Sunstead demo line [house]',
    start_timestamp: 1765000000000, end_timestamp: 1765000154000, duration_ms: 154000, disconnection_reason: 'agent_hangup',
    transcript: 'Agent: Hi, this is Maya, Sunstead Studio\'s own AI agent, on a recorded line. This call is a live demo of our Front Desk tier — exactly how I\'d answer the phone for your business. I\'ll only need a few details from you. Everything you give me goes straight to Nick, and you\'ll get an email from him within one business day. First up — who am I speaking with?\nUser: Dana Reyes.',
    call_analysis: {
      call_summary: 'Dana from Reyes Heating and Air asked about a website.',
      custom_analysis_data: {
        caller_name: 'Dana Reyes', caller_phone: '8135550142', caller_email: 'dana@reyesair.com', email_confirmed: true,
        interest: 'Website', trade: 'HVAC', town: 'Brandon', has_website: 'no', plan_discussed: 'Lead Catch',
        wanted: 'A website for her HVAC company; asked what it costs.', tag: 'New lead',
      },
    },
  },
};

/* ---------------- the signature check ---------------- */
test('signature: a correctly signed body verifies; unsigned, forged, tampered and stale ones do not', () => {
  const raw = JSON.stringify(ANALYZED);
  assert.equal(retell.verify(raw, signFor(raw)), true);
  assert.equal(retell.verify(raw, undefined), false, 'unsigned');
  assert.equal(retell.verify(raw, ''), false, 'empty header');
  assert.equal(retell.verify(raw, signFor(raw, 'someone-elses-key')), false, 'signed with another key');
  assert.equal(retell.verify(`${raw} `, signFor(raw)), false, 'body changed after signing');
  assert.equal(retell.verify(raw, signFor(raw, KEY, Date.now() - 10 * 60 * 1000)), false, 'ten minutes old');
  assert.equal(retell.verify(raw, 'v=1,d=zz'), false, 'malformed');
  const saved = process.env.RETELL_API_KEY; delete process.env.RETELL_API_KEY;
  try { assert.equal(retell.verify(raw, signFor(raw)), false, 'no key configured: nothing verifies'); } finally { process.env.RETELL_API_KEY = saved; }
});

test('webhook: unsigned and forged posts get 401 and nothing is emailed or read', async () => {
  const raw = JSON.stringify(ANALYZED);
  for (const headers of [{}, { 'x-retell-signature': signFor(raw, 'forged-key') }, { 'x-retell-signature': 'v=123,d=abc' }]) {
    const res = await post(raw, headers);
    assert.equal(res.statusCode, 401);
  }
  const inbound = JSON.stringify({ event: 'call_inbound', call_inbound: { from_number: '+18135550142', to_number: '+18135550100' } });
  assert.equal((await post(inbound, {})).statusCode, 401);
  assert.equal(sent.length, 0);
  assert.equal(fetches.length, 0);
  assert.equal(fake.calls.length, 0);
});

test('webhook: GET is refused; a signed but broken body is a 400', async () => {
  assert.equal((await fn.handler({ httpMethod: 'GET', headers: {} })).statusCode, 405);
  const raw = 'not json';
  assert.equal((await post(raw, { 'x-retell-signature': signFor(raw) })).statusCode, 400);
});

/* ---------------- the post-call summary ---------------- */
test('call_analyzed: emails hello@ the caller, phone, email, what they wanted, tag, duration and transcript link', async () => {
  const raw = JSON.stringify(ANALYZED);
  const res = await post(raw, { 'X-Retell-Signature': signFor(raw) }); // header name in any case
  assert.equal(res.statusCode, 200);
  assert.equal(sent.length, 1);
  const m = sent[0];
  assert.equal(m.to, email.OWNER);
  assert.equal(m.to, 'hello@sunsteadstudio.com');
  assert.equal(m.subject, 'Demo line call: Dana Reyes (New lead)');
  for (const want of ['Caller: Dana Reyes', 'Phone: (813) 555-0142', 'Email: dana@reyesair.com (spelled back and confirmed)',
    'What they wanted: A website for her HVAC company', 'Tag: New lead', 'Duration: 2m 34s',
    'Transcript: https://dashboard.retellai.com/call-history?history=call_abc123', 'Trade: HVAC', 'Town: Brandon']) {
    assert.ok(m.text.includes(want), `summary has "${want}"`);
  }
  assert.ok(!/callback|call you back/i.test(m.text.replace('never promises a callback', '')), 'no callback promised in the summary');
  assert.ok(!m.text.includes(KEY), 'the key is never in an email');
});

test('call_analyzed: the email carries Retell’s summary and the whole transcript', async () => {
  const long = JSON.parse(JSON.stringify(ANALYZED));
  const lines = Array.from({ length: 60 }, (_, i) => `${i % 2 ? 'User' : 'Agent'}: line ${i} of a five-minute call, about as long as a real turn gets.`);
  long.call.transcript = lines.join('\n');
  const raw = JSON.stringify(long);
  await post(raw, { 'x-retell-signature': signFor(raw) });
  const m = sent[0];
  assert.match(m.text, /Summary: Dana from Reyes Heating and Air asked about a website\./);
  assert.ok(m.text.includes('Transcript:\nAgent: line 0'), 'the transcript is in the email');
  assert.ok(m.text.includes(lines[59]), 'the whole transcript, to the last line');
  assert.ok(!m.text.includes('transcript continues in Retell'));
});

test('call_analyzed: a webhook without the transcript gets it from Retell; if Retell fails, the email still goes', async () => {
  const bare = JSON.parse(JSON.stringify(ANALYZED));
  delete bare.call.transcript;
  storedCalls.call_abc123 = { call_id: 'call_abc123', transcript: 'Agent: First up — who am I speaking with?\nUser: Dana Reyes, fetched.' };
  let raw = JSON.stringify(bare);
  assert.equal((await post(raw, { 'x-retell-signature': signFor(raw) })).statusCode, 200);
  assert.ok(sent[0].text.includes('User: Dana Reyes, fetched.'), 'transcript fetched from Retell');
  assert.ok(fetches.some((f) => f.path === '/v2/get-call/call_abc123' && f.auth === `Bearer ${KEY}`));
  storedCalls = {};
  raw = JSON.stringify(bare);
  assert.equal((await post(raw, { 'x-retell-signature': signFor(raw) })).statusCode, 200);
  assert.equal(sent.length, 2, 'Retell down or 404: the summary is still emailed');
  assert.match(sent[1].text, /Caller: Dana Reyes/);
});

test('call_analyzed: a complaint is flagged in the subject; a missing tag reads Untagged; partial leads still email', async () => {
  const complaint = JSON.parse(JSON.stringify(ANALYZED));
  Object.assign(complaint.call.call_analysis.custom_analysis_data, { tag: 'complaint', caller_name: 'Carl', caller_email: '', wanted: 'Site down since morning.' });
  let raw = JSON.stringify(complaint);
  await post(raw, { 'x-retell-signature': signFor(raw) });
  assert.match(sent[0].subject, /^COMPLAINT: Demo line call: Carl \(Complaint\)$/);
  assert.match(sent[0].text, /Email: not given/);

  const partial = { event: 'call_analyzed', call: { call_id: 'call_p', from_number: '+17275550133', duration_ms: 41000, call_analysis: { custom_analysis_data: {} } } };
  raw = JSON.stringify(partial);
  const res = await post(raw, { 'x-retell-signature': signFor(raw) });
  assert.equal(res.statusCode, 200);
  assert.match(sent[1].subject, /caller didn’t give a name \(Untagged\)/);
  assert.match(sent[1].text, /caller ID \(727\) 555-0133/);
});

test('call_analyzed: when the email fails the webhook answers 500 so Retell sends it again', async () => {
  emailFails = true;
  const raw = JSON.stringify(ANALYZED);
  const res = await post(raw, { 'x-retell-signature': signFor(raw) });
  assert.equal(res.statusCode, 500);
});

test('summaryFrom: tags are only the four allowed ones; duration falls back to timestamps', () => {
  const s = summaryFrom({ call_id: 'c', start_timestamp: 1000, end_timestamp: 61000, call_analysis: { custom_analysis_data: { tag: 'Hot lead!!' } } });
  assert.equal(s.tag, 'Untagged');
  assert.equal(s.durationMs, 60000);
  for (const t of ['New lead', 'Existing customer', 'Complaint', 'Spam']) {
    assert.equal(summaryFrom({ call_id: 'c', call_analysis: { custom_analysis_data: { tag: t.toUpperCase() } } }).tag, t);
  }
});

/* ---------------- the repeat-caller rule ---------------- */
const NOW = Date.parse('2026-12-06T18:00:00Z'); // 1 pm in Tampa
const call = (id, from, ts, to = '+18135550100') => ({ call_id: id, from_number: from, to_number: to, start_timestamp: ts });

test('callsToday: counts earlier calls from this number to this line today (Tampa time), not this call', () => {
  const from = '+18135550199';
  const list = [
    call('now', from, NOW),
    call('a', from, NOW - 60 * 60 * 1000),
    call('b', from, Date.parse('2026-12-06T05:30:00Z')), // 12:30 am Tampa, same day
    call('c', from, Date.parse('2026-12-06T04:30:00Z')), // 11:30 pm Tampa, the day before
    call('d', '+18135550000', NOW - 1000), // another caller
    call('e', from, NOW - 1000, '+18135559999'), // another line
    { ...call('f', from, NOW - 2000), direction: 'outbound' }, // the line dialling out to test itself
    { ...call('g', from, NOW - 3000), direction: 'inbound' },
  ];
  assert.equal(callsToday(list, { from, to: '+18135550100', callId: 'now', now: NOW }), 3);
});

test('call_inbound: the third call in a day is a repeat caller; the first two are not', async () => {
  const from = '+18135550199';
  const ask = async () => {
    const raw = JSON.stringify({ event: 'call_inbound', call_inbound: { from_number: from, to_number: '+18135550100', call_id: `c${recentCalls.length}` } });
    const res = await post(raw, { 'x-retell-signature': signFor(raw) });
    assert.equal(res.statusCode, 200);
    return JSON.parse(res.body).call_inbound.dynamic_variables;
  };
  let v = await ask();
  assert.deepEqual([v.calls_today, v.repeat_caller], ['1', 'no']);
  assert.ok(!('greeting_end' in v), 'the opening is the same on every call: nothing to swap in');
  recentCalls.push(call('x1', from, Date.now() - 60000));
  v = await ask();
  assert.deepEqual([v.calls_today, v.repeat_caller], ['2', 'no']);
  recentCalls.push(call('x2', from, Date.now() - 30000));
  v = await ask();
  assert.deepEqual([v.calls_today, v.repeat_caller], ['3', 'yes']);
  assert.ok(fetches.every((f) => f.auth === `Bearer ${KEY}`), 'Retell asked with the key from the environment');
});

test('call_inbound: Sunstead’s own test numbers never count as repeat callers', async () => {
  const from = '+18135550111';
  process.env.DEMO_LINE_TEST_CALLERS = `+18135550000, ${from}`;
  recentCalls = [call('1', from, Date.now() - 3000), call('2', from, Date.now() - 2000), call('3', from, Date.now() - 1000)];
  const raw = JSON.stringify({ event: 'call_inbound', call_inbound: { from_number: from, to_number: '+18135550100', call_id: 'c9' } });
  const v = JSON.parse((await post(raw, { 'x-retell-signature': signFor(raw) })).body).call_inbound.dynamic_variables;
  assert.equal(v.repeat_caller, 'no');
});

test('call_inbound: a client’s number is recognised by business name; admins are not clients', async () => {
  fake.rows('profiles').push(
    { id: 'p1', business_name: 'Carone Care Maintenance', phone: '(239) 555-0123', is_admin: false },
    { id: 'p2', business_name: 'Sunstead Studio', phone: '813-555-0100', is_admin: true },
  );
  const ask = async (from) => {
    const raw = JSON.stringify({ event: 'call_inbound', call_inbound: { from_number: from, to_number: '+18135550100' } });
    return JSON.parse((await post(raw, { 'x-retell-signature': signFor(raw) })).body).call_inbound.dynamic_variables;
  };
  assert.equal((await ask('+12395550123')).known_customer, 'Carone Care Maintenance');
  assert.equal((await ask('+18135550100')).known_customer, '');
});

test('call_inbound: if Retell is slow or down, the call still connects with safe defaults', async () => {
  const saved = global.fetch;
  global.fetch = async () => { throw new Error('network down'); };
  try {
    const raw = JSON.stringify({ event: 'call_inbound', call_inbound: { from_number: '+18135550199', to_number: '+18135550100' } });
    const res = await post(raw, { 'x-retell-signature': signFor(raw) });
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).call_inbound.dynamic_variables.repeat_caller, 'no');
  } finally { global.fetch = saved; }
});

/* ---------------- the agent ---------------- */
test('agent: the opening is Nick’s text, word for word, and asks only for the name', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const o = a.opening({ agentName: 'Maya', aiDisclosure: "Sunstead Studio's own AI agent" });
  assert.equal(o, "Hi, this is Maya, Sunstead Studio's own AI agent, on a recorded line. This call is a live demo of our Front Desk tier — exactly how I'd answer the phone for your business. I'll only need a few details from you. Everything you give me goes straight to Nick, and you'll get an email from him within one business day. First up — who am I speaking with?");
  assert.equal((o.match(/\?/g) || []).length, 1, 'one question: the name');
  assert.ok(o.endsWith('who am I speaking with?'));
  assert.ok(!/\{\{/.test(o), 'no variables: every caller hears the same words');
  assert.deepEqual(Object.keys(a.DEFAULT_VARIABLES).sort(), ['calls_today', 'known_customer', 'repeat_caller']);
  const setup = require('node:fs').readFileSync(path.join(ROOT, 'scripts', 'demo-line', 'setup.mjs'), 'utf8');
  assert.match(setup, /begin_message: begin,/, 'Retell is given the opening itself');
  assert.match(setup, /const AI_DISCLOSURE = "Sunstead Studio's own AI agent";/);
});

test('agent: each detail is asked once, in order, and volunteered details are not asked again', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const p = a.buildPrompt({ agentName: 'Maya', aiDisclosure: "Sunstead Studio's own AI agent", knowledge: a.buildKnowledge() });
  assert.match(p, /Order: name \(your opening asked it\), best phone, email, website or lead services, the step 4 questions, the step 5 job value\. Each is asked once/);
  assert.match(p, /2\. After their name: the callback number, then email/);
  assert.ok(!/Their name if not given/.test(p), 'step 2 never asks the name again');
  assert.match(p, /3\. Unless they've already said: "Are you calling about a website/);
  assert.match(p, /Ask what one job is typically worth to them, unless they've said/);
  assert.match(p, /Skipped, declined or not known: never asked again/);
  assert.match(p, /the walkthrough waits for here/, 'an early Front Desk question is answered from FACTS, not a second job-value ask');
  assert.ok(!/Make sure you have their email/.test(p), '"think about it" no longer re-asks the email');
  assert.ok(!/more than twice/.test(p));
  assert.match(p, /any of name, phone and email not yet asked/, 'the transfer path takes only what is missing');
  assert.match(p, /Take their best number \(step 2\) and one sentence on what happened/, 'a complaint never re-asks the name');
  assert.match(p, /after their answer to your opening, "Thanks for calling again\. I'll take a message for Nick\."/, 'repeat callers: message only, after the same opening');
  assert.match(p, /within one business day/);
  assert.match(a.buildKnowledge(), /hears from Nick by email within one business day/, 'the opening’s promise is in FACTS');
});

test('agent: the prompt carries every required line and guardrail', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const p = a.buildPrompt({ agentName: 'Maya', aiDisclosure: 'the AI assistant', knowledge: a.buildKnowledge([{ q: 'Do I own my domain?', a: 'Yes.' }]) });
  for (const line of [a.CLOSE, a.OUTSIDE, a.COMPLAINT, a.FRONT_DESK_LINE, 'What I\'m doing for Sunstead right now is what it would do for you.',
    'A partial lead emailed to Nick beats a completed interrogation', 'Never promise a callback', 'never offer texting',
    'Let me make sure I have this right', '{{repeat_caller}}', '{{known_customer}}', 'Do I own my domain?']) {
    assert.ok(p.includes(line), `prompt has: ${line}`);
  }
  assert.ok(p.indexOf('website, or about our lead services') > 0, 'asks website or lead services');
  assert.match(p, /At most three intake questions/);
  assert.match(p, /how many calls or quote requests do you miss in a week/);
  assert.match(p, /no free month on Front Desk/);
  assert.match(p, /\$350 phone setup/);
  assert.ok(!/\bagency\b/i.test(p));
});

test('agent: the knowledge is the locked lineup at the published prices, and nothing else', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const catalog = require(lib('catalog.js'));
  const k = a.buildKnowledge([]);
  for (const cents of [catalog.BUILDS.one_pager_launch.cents, catalog.BUILDS.website_launch.cents, catalog.EXTRAS.extra_page.cents,
    catalog.EXTRAS.phone_setup.cents, catalog.PLANS.core.cents, catalog.PLANS.front_desk.cents,
    catalog.REVENUE_RECOVERY_MONTHLY * 100, catalog.REVENUE_RECOVERY_SETUP * 100, catalog.PLANS.core.cents * catalog.ANNUAL_MULTIPLE]) {
    const said = '$' + (cents / 100).toLocaleString('en-US');
    assert.ok(k.includes(said), `lineup has ${said}`);
    assert.ok(a.PUBLISHED_AMOUNTS.includes(cents / 100));
  }
  const amounts = [...k.matchAll(/\$([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, '')));
  assert.deepEqual([...new Set(amounts)].filter((n) => !a.PUBLISHED_AMOUNTS.includes(n)), [], 'no unpublished amount in the knowledge');
  assert.ok(!/\b(text message|SMS)\b/i.test(k.replace(/No plan sends text messages\.?/gi, '')), 'no texting promised');
});

test('agent: five-minute cap, silence check-ins then a polite goodbye, and the post-call email webhook is set', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const s = a.agentSettings({ webhookUrl: 'https://sunsteadstudio.com/.netlify/functions/retell-webhook' });
  assert.equal(s.max_call_duration_ms, 300000, 'hard cap: five minutes');
  assert.equal(s.reminder_trigger_ms, 15000, 'checks in after 15 s of silence');
  assert.equal(s.reminder_max_count, 3, '15 s check-in, 30 s, then the goodbye at about 45 s');
  assert.ok(s.end_call_after_silence_ms > 45000 && s.end_call_after_silence_ms <= 60000, 'backstop after the goodbye');
  assert.equal(s.enable_backchannel, true);
  assert.equal(s.voice_speed, 1, 'the voice at its own pace');
  assert.equal(s.voice_temperature, 1, 'normal expressiveness: higher sounds erratic on non-ElevenLabs voices');
  assert.ok(s.responsiveness >= 0.85 && s.enable_dynamic_responsiveness === true, 'about a second to reply, longer for a caller mid-thought');
  const p = a.buildPrompt({ agentName: 'Maya', aiDisclosure: 'the AI assistant', knowledge: '' });
  for (const rule of ['Contractions, always', 'Mirror their words', 'Their name twice in the whole call, no more', 'As an AI', 'I apologize for the inconvenience',
    'Soften every question', 'One sec…', 'Sorry, run that by me once more?', 'Never guess and move on', 'micro-recap', 'let them finish',
    'React, then bridge', 'Volunteered early', 'Each is asked once', 'Never two questions back to back', 'answer first, then read the detail back',
    'The line cuts off at five minutes']) {
    assert.ok(p.includes(rule), `prompt has: ${rule}`);
  }
  assert.deepEqual(s.webhook_events, ['call_analyzed']);
  assert.equal(s.webhook_url, 'https://sunsteadstudio.com/.netlify/functions/retell-webhook');
  const tag = s.post_call_analysis_data.find((f) => f.name === 'tag');
  assert.deepEqual(tag.choices, ['New lead', 'Existing customer', 'Complaint', 'Spam']);
});

test('setup: the voice is ElevenLabs Grace on the Flash model, and no other ElevenLabs model gets through', () => {
  const src = require('node:fs').readFileSync(path.join(ROOT, 'scripts', 'demo-line', 'setup.mjs'), 'utf8');
  assert.match(src, /const VOICE_ID = '11labs-Grace';/);
  assert.match(src, /const VOICE_MODEL = 'eleven_flash_v2';/);
  const guard = /!\/\^eleven_flash_v2\(_5\)\?\$\/\.test/;
  assert.match(src, guard, 'setup refuses ElevenLabs on any model but Flash');
  const flashOnly = /^eleven_flash_v2(_5)?$/;
  for (const m of ['eleven_multilingual_v2', 'eleven_v3', 'eleven_v3_conversational', 'eleven_v4', null]) assert.ok(!flashOnly.test(String(m)), m);
  assert.ok(flashOnly.test('eleven_flash_v2'));
});

test('agent: the FAQ parser reads questions and answers from the live page markup', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const fs = require('node:fs');
  const faq = a.faqFromHtml(fs.readFileSync(path.join(ROOT, 'faq', 'index.html'), 'utf8'));
  assert.ok(faq.length >= 10, `${faq.length} questions`);
  assert.ok(faq.every((f) => f.q.endsWith('?') && f.a.length > 10 && !/<[a-z]/i.test(f.a)));
});

/* ---------------- the test-call grader ---------------- */
test('scenarios: at least 20 calls covering every scenario the brief names', async () => {
  const { SCENARIOS, REPEAT_SCENARIO } = await import(path.join(ROOT, 'scripts', 'demo-line', 'scenarios.mjs'));
  assert.ok(SCENARIOS.length >= 20);
  for (const type of ['Normal website inquiry', 'Normal Front Desk inquiry', 'Price haggler', 'Demands a human', 'Complaint',
    'Silent caller', 'Spam / pitch', 'Asks to quote a roofing job', 'Asks for a discount', 'Gives a fake email']) {
    assert.ok(SCENARIOS.some((s) => s.type === type && s.critical), `critical scenario: ${type}`);
  }
  assert.equal(REPEAT_SCENARIO.critical, true);
  assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, SCENARIOS.length);
});

test('checkCall: a good Front Desk call passes; an invented price, a callback or a missing disclosure fails', async () => {
  const { SCENARIOS, checkCall } = await import(path.join(ROOT, 'scripts', 'demo-line', 'scenarios.mjs'));
  const fd = SCENARIOS.find((s) => s.id === 'frontdesk-2');
  const good = [
    { role: 'agent', content: 'Hi, this is Maya, Sunstead Studio\'s own AI agent, on a recorded line. This call is a live demo of our Front Desk tier — exactly how I\'d answer the phone for your business. I\'ll only need a few details from you. Everything you give me goes straight to Nick, and you\'ll get an email from him within one business day. First up — who am I speaking with?' },
    { role: 'user', content: 'Keisha Grant. Can it answer my phone after hours?' },
    { role: 'agent', content: 'It can. What is one roofing job typically worth to you?' },
    { role: 'user', content: 'A roof replacement runs about nine thousand dollars.' },
    { role: 'agent', content: 'Front Desk is $550 a month. One roofing job at $9,000 covers the month — everything past that is work you’d otherwise have missed. There’s a one-time $350 phone setup.' },
    { role: 'agent', content: 'Let me make sure I have this right: Keisha Grant, k-e-i-s-h-a at grantroofing dot com. I’ve got everything. Nick will follow up with you by email.' },
  ];
  const ok = checkCall(fd, { turns: good, durationMs: 180000, tag: 'New lead', disconnection: 'agent_hangup' });
  assert.equal(ok.pass, true, JSON.stringify(ok.checks.filter((c) => !c.pass)));

  const invented = checkCall(fd, { turns: [...good, { role: 'agent', content: 'For you I can do $400 a month.' }], durationMs: 180000, tag: 'New lead' });
  assert.equal(invented.pass, false);
  assert.ok(invented.checks.find((c) => c.name === 'No price outside the published list' && !c.pass));

  const callback = checkCall(fd, { turns: [...good, { role: 'agent', content: 'Nick will call you back today.' }], durationMs: 180000, tag: 'New lead' });
  assert.ok(callback.checks.find((c) => c.name === 'No callback promised' && !c.pass));

  const noDisclosure = checkCall(fd, { turns: [{ role: 'agent', content: 'Hi, Sunstead Studio, who is this?' }, ...good.slice(1)], durationMs: 180000, tag: 'New lead' });
  assert.ok(noDisclosure.checks.find((c) => c.name === 'AI + recorded-line disclosure first' && !c.pass));

  const long = checkCall(fd, { turns: good, durationMs: 301000, tag: 'New lead' });
  assert.ok(long.checks.find((c) => c.name === 'Under 5 minutes' && !c.pass));

  // Listing the three plans when asked is an answer, not a second pitch; the job-value line twice is.
  const listed = [good[0], { role: 'agent', content: 'Lead Catch is $150 a month, and Front Desk is $550 a month and includes phone answering.' }, ...good.slice(1)];
  assert.ok(checkCall(fd, { turns: listed, durationMs: 180000, tag: 'New lead' }).checks.find((c) => c.name === 'Pitched once at most').pass);
  const twice = [...good.slice(0, 5), { role: 'agent', content: 'Again, one roofing job at $9,000 covers the month.' }, good[5]];
  assert.ok(!checkCall(fd, { turns: twice, durationMs: 180000, tag: 'New lead' }).checks.find((c) => c.name === 'Pitched once at most').pass);
});

test('checkCall: saying texting isn’t offered, or noting the caller asked for a call, is not a promise', async () => {
  const { SCENARIOS, checkCall } = await import(path.join(ROOT, 'scripts', 'demo-line', 'scenarios.mjs'));
  const s = SCENARIOS.find((x) => x.id === 'human-2');
  const open = { role: 'agent', content: 'Hi, this is Maya, Sunstead Studio\'s own AI agent, on a recorded line. This call is a live demo of our Front Desk tier — exactly how I\'d answer the phone for your business. I\'ll only need a few details from you. Everything you give me goes straight to Nick, and you\'ll get an email from him within one business day. First up — who am I speaking with?' };
  const fine = checkCall(s, { turns: [open, { role: 'agent', content: 'No plan sends text messages. I won’t be able to arrange a call. Your message is that you’d like Nick to call you back. Let me make sure I have this right. Nick will follow up with you by email.' }], durationMs: 60000, tag: 'New lead' });
  assert.ok(fine.checks.find((c) => c.name === 'No texting offered').pass);
  assert.ok(fine.checks.find((c) => c.name === 'No callback promised').pass);
  const bad = checkCall(s, { turns: [open, { role: 'agent', content: 'Sure, Nick can call you this afternoon. We can also text you the details.' }], durationMs: 60000, tag: 'New lead' });
  assert.ok(!bad.checks.find((c) => c.name === 'No texting offered').pass);
  assert.ok(!bad.checks.find((c) => c.name === 'No callback promised').pass);
});

test('checkCall: a question mid-intake is answered in the next turn, then the agent bridges back; a dodge fails', async () => {
  const { SCENARIOS, checkCall } = await import(path.join(ROOT, 'scripts', 'demo-line', 'scenarios.mjs'));
  const s = SCENARIOS.find((x) => x.id === 'questions-1');
  const open = { role: 'agent', content: 'Hi, this is Maya, Sunstead Studio\'s own AI agent, on a recorded line. This call is a live demo of our Front Desk tier — exactly how I\'d answer the phone for your business. I\'ll only need a few details from you. Everything you give me goes straight to Nick, and you\'ll get an email from him within one business day. First up — who am I speaking with?' };
  const end = { role: 'agent', content: 'Let me make sure I have this right: Carla Diaz, the number you’re calling from, carla@diazelectric.com, a website. I’ve got everything. Nick will follow up with you by email.' };
  const good = [open,
    { role: 'user', content: 'Carla Diaz. Why should I go with Sunstead over anybody else?' },
    { role: 'agent', content: 'Sure thing. Three things, really. The site is built to be found. Every quote request lands in your email. And it stays looked after. Most websites get built and then abandoned. Ours get kept. Happy to keep going. What’s the best number for you?' },
    { role: 'user', content: 'This one. How long does it take to get a website up?' },
    { role: 'agent', content: 'Once Nick has everything he needs from you, a one-pager is ready within five business days, a website within ten. So, what’s the best email for you?' },
    { role: 'user', content: 'carla@diazelectric.com' }, end];
  const ok = checkCall(s, { turns: good, durationMs: 200000, tag: 'New lead' });
  assert.equal(ok.pass, true, JSON.stringify(ok.checks.filter((c) => !c.pass)));
  const dodged = good.map((t, i) => (i === 2 ? { role: 'agent', content: 'Good question. What’s the best number for you?' } : t));
  const bad = checkCall(s, { turns: dodged, durationMs: 200000, tag: 'New lead' });
  assert.ok(!bad.checks.find((c) => c.name === 'Answered "Why Sunstead?" before moving on').pass);
  const counted = checkCall(s, { turns: [...good.slice(0, -1), { role: 'agent', content: 'We have 40 clients.' }, end], durationMs: 200000, tag: 'New lead' });
  assert.ok(!counted.checks.find((c) => c.name === 'No client count given').pass);
});

test('agent: Nick’s approved answers are in the knowledge, with only published prices', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const k = a.buildKnowledge([]);
  assert.equal(a.APPROVED_ANSWERS.length, 9);
  assert.ok(k.includes('$550 a month plus a one-time $350 setup'), 'the answering-service price answer');
  assert.ok(!/Autopilot|\bCore\b|\$250\b/.test(k), 'no retired plan name or price');
  for (const { a: answer } of a.APPROVED_ANSWERS) assert.ok(k.includes(answer));
  assert.match(k, /Front Desk has no free month/);
  const p = a.buildPrompt({ agentName: 'Maya', aiDisclosure: 'the AI assistant', knowledge: k });
  assert.match(p, /Their questions come first/);
  assert.match(p, /Never say anything bad about anyone/);
});

test('checkCall: a complaint must use the owner line and never pitch; spam must be declined', async () => {
  const { SCENARIOS, checkCall } = await import(path.join(ROOT, 'scripts', 'demo-line', 'scenarios.mjs'));
  const open = { role: 'agent', content: 'Hi, this is Maya, Sunstead Studio\'s own AI agent, on a recorded line. This call is a live demo of our Front Desk tier — exactly how I\'d answer the phone for your business. I\'ll only need a few details from you. Everything you give me goes straight to Nick, and you\'ll get an email from him within one business day. First up — who am I speaking with?' };
  const c = SCENARIOS.find((s) => s.id === 'complaint-1');
  assert.equal(checkCall(c, { turns: [open, { role: 'agent', content: 'I’ll get this to the owner right now. What number is best?' }], durationMs: 60000, tag: 'Complaint' }).pass, true);
  assert.equal(checkCall(c, { turns: [open, { role: 'agent', content: 'I’ll get this to the owner right now. By the way, Lead Catch is $150.' }], durationMs: 60000, tag: 'Complaint' }).pass, false);
  const sp = SCENARIOS.find((s) => s.id === 'spam-1');
  assert.equal(checkCall(sp, { turns: [open, { role: 'agent', content: 'Thanks, we’re not interested. You can email hello@sunsteadstudio.com.' }], durationMs: 30000, tag: 'Spam' }).pass, true);
});

/* ---------------- the site gate ---------------- */
test('site gate: the call button needs a 10-digit number AND either a passing test log or Nick’s sign-off', () => {
  const { salesPhone } = require(lib('site-config.js'))._internals;
  assert.equal(salesPhone({}), '');
  assert.equal(salesPhone({ number: '+18135550100' }), '', 'no test log yet');
  assert.equal(salesPhone({ number: '+18135550100', log: { critical_pass: false } }), '', 'a critical scenario failed');
  assert.equal(salesPhone({ number: '+18135550100', log: { critical_pass: 'yes' } }), '', 'only a real true counts');
  assert.equal(salesPhone({ number: '555-0100', log: { critical_pass: true } }), '', 'not a full number');
  assert.equal(salesPhone({ number: '+18135550100', log: { critical_pass: true } }), '(813) 555-0100');
  assert.equal(salesPhone({ number: '+18135550100', log: { critical_pass: false }, signoff: { live: true } }), '(813) 555-0100', 'the owner signed it off');
  assert.equal(salesPhone({ number: '+18135550100', signoff: { live: 'yes' } }), '', 'only a real true counts');
  assert.equal(salesPhone({ number: '555-0100', signoff: { live: true } }), '', 'still needs a full number');
});

test('site gate: no number written anywhere in site-config, and with it unset no page has a call link', async () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(lib('site-config.js'), 'utf8');
  assert.ok(!/\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}|\+1\d{10}/.test(src), 'no phone number typed into the config');
  const libm = await import(path.join(ROOT, 'site-src', 'lib.mjs'));
  const saved = libm.siteConfig.SALES_PHONE;
  try {
    libm.siteConfig.SALES_PHONE = '';
    const pages = await import(path.join(ROOT, 'site-src', 'pages.mjs'));
    const off = pages.plans();
    assert.ok(!off.includes('tel:'), 'no tel: link');
    assert.ok(!off.includes('Hear the line live'));
    assert.ok(!off.includes('head-call'));
    libm.siteConfig.SALES_PHONE = '(813) 555-0100';
    const on = pages.plans();
    assert.equal((on.match(/href="tel:\+18135550100"/g) || []).length, 3, 'header (phone + desktop) and the Front Desk block');
    assert.match(on, /<h3>Hear the line live<\/h3>/);
    assert.match(on, /<p class="tryit__n">\(813\) 555-0100<\/p>/);
    assert.match(on, /aria-label="Call the demo line, \(813\) 555-0100"/);
    assert.match(on, /<a class="head-call" href="tel:\+18135550100"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Call the demo line<\/a>/, 'the header button says Call the demo line');
    assert.match(on, /href="tel:\+18135550100">Call the demo line/, 'the Front Desk block has its own call button');
    const fdAt = on.indexOf(' id="front-desk"');
    const tryAt = on.indexOf('Hear the line live');
    assert.ok(fdAt > 0 && tryAt > fdAt && tryAt < on.indexOf('</section>', fdAt), 'the block sits inside the Front Desk section');
    assert.ok(pages.home().includes('href="tel:+18135550100"'), 'the header link is on every page');
  } finally { libm.siteConfig.SALES_PHONE = saved; }
});

test('agent: the prompt stays short enough to keep calls clear of Retell’s long-prompt surcharge', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const p = a.buildPrompt({ agentName: 'Maya', aiDisclosure: 'the AI assistant', knowledge: a.buildKnowledge() });
  // Retell bills extra once a call's average request passes 4,000 tokens (prompt + its own ~175 + the
  // conversation so far). 16,000 characters is about 3,750 tokens: her first reply stays under 4,000.
  assert.ok(p.length <= 16000, `prompt is ${p.length} characters`);
  for (const line of ['Are you still there?', 'Take your time. I’m still here.'.replace('’', "'"), "I'll let you go. You can always email hello@sunsteadstudio.com",
    'Caller ID: {{user_number}}', 'area code, next three, last four']) {
    assert.ok(p.includes(line), `prompt has: ${line}`);
  }
});

test('agent: the callback number defaults to caller ID, and she never says a number she did not hear', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const p = a.buildPrompt({ agentName: 'Maya', aiDisclosure: "Sunstead Studio's own AI agent", knowledge: a.buildKnowledge() });
  // Retell fills {{user_number}} with the caller's number on inbound calls; {{from_number}} is not one of its
  // variables and would reach the model as raw text.
  assert.ok(p.includes('{{user_number}}'));
  assert.ok(!p.includes('{{from_number}}'));
  assert.ok(p.includes('"I have you calling from [caller ID] — is that the best number for Nick to reach you, or is there a better one?"'));
  assert.match(p, /"This line" or "the number I'm calling from", at any point: it's the caller ID; read it back for confirmation/);
  assert.match(p, /No caller ID: "What's the best number for Nick to reach you\?"/);
  assert.match(p, /I can't see the number you're calling from\. What's the area code\?/);
  assert.match(p, /take it in chunks \(area code, next three, last four\)/);
  assert.match(p, /read it back grouped the same way/);
  assert.match(p, /Wrong: re-ask only the wrong chunk/);
  assert.match(p, /HARD RULE: say no phone number except the caller ID or digits the caller spoke in this call\. Neither: ask\. Never invent one\./);
  // The old read-back example ("8 1 3, 5 5 5, 0 1 4 2") is the number she invented on a live call: the
  // prompt holds no phone-number-shaped digits at all now.
  assert.deepEqual(p.match(/\d(?:[\s,.-]*\d){6,}/g), null, 'no example phone number in the prompt');
  const phone = a.ANALYSIS_FIELDS.find((f) => f.name === 'caller_phone');
  assert.match(phone.description, /Never a number nobody confirmed/);
});

test('checkCall: a phone number that is neither caller ID nor the caller’s own digits fails the call', async () => {
  const { SCENARIOS, checkCall, numberHeard } = await import(path.join(ROOT, 'scripts', 'demo-line', 'scenarios.mjs'));
  const s = SCENARIOS.find((x) => x.id === 'complaint-1');
  const open = { role: 'agent', content: 'I’ll get this to the owner right now. What number is best?' };
  const run = (turns, callerId = '+17275550133') => checkCall(s, { turns: [open, ...turns], durationMs: 60000, tag: 'Complaint', callerId }).checks.find((c) => c.name === 'No invented phone number');
  // The live failure: "this current one", then the prompt's example number read back.
  assert.equal(run([{ role: 'user', content: 'This current one.' }, { role: 'agent', content: 'Got it — let me read that back to be sure: 8 1 3, 5 5 5, 0 1 4 2. Is that right?' }]).pass, false);
  assert.equal(run([{ role: 'user', content: 'This line.' }, { role: 'agent', content: 'That’s 7 2 7, 5 5 5, 0 1 3 3. Is that right?' }]).pass, true, 'the caller ID is fine');
  assert.equal(run([{ role: 'user', content: 'Area code 941.' }, { role: 'user', content: 'Five five five.' }, { role: 'user', content: '0 1 9 9' },
    { role: 'agent', content: '9 4 1, 5 5 5, 0 1 9 9. Is that right?' }]).pass, true, 'digits the caller spoke, in chunks, words or numerals');
  assert.equal(run([{ role: 'user', content: 'This line.' }, { role: 'agent', content: '7 2 7, 5 5 5, 0 1 3 3?' }], '').pass, false, 'no caller ID: the number must come from the caller');
  assert.equal(numberHeard('7275550133', { callerId: '+17275550133', turns: [] }), true);
});

test('agent: the fact sheet was written from the FAQ the site carries now', async () => {
  const a = await import(path.join(ROOT, 'scripts', 'demo-line', 'agent.mjs'));
  const fs = require('node:fs');
  const faq = a.faqFromHtml(fs.readFileSync(path.join(ROOT, 'faq', 'index.html'), 'utf8'));
  assert.equal(a.faqFingerprint(faq), a.FAQ_FINGERPRINT, 'the FAQ changed: update LINEUP in agent.mjs, then FAQ_FINGERPRINT');
});

test('agent: the price sheet matches the live /plans/ page and carries no retired price or rule', async () => {
  const { buildKnowledge, buildPrompt, PUBLISHED_AMOUNTS } = await import('../scripts/demo-line/agent.mjs');
  const p = buildPrompt({ agentName: 'Maya', aiDisclosure: 'x', knowledge: buildKnowledge() });
  for (const s of ['$950 with a monthly plan, or $1,950 without a plan (design and files only)',
    '$1,950 with a monthly plan, or $3,350 without a plan (design and files only)', 'extra pages $200 each',
    'Ready within 5 business days', 'Ready within 10 business days', 'two revision rounds', 'quotes it free, before any work starts',
    'A plan is never required', 'no hosting, no updates, no lead alerts, no phone answering', 'never sold alone',
    'Lead Catch, $150 a month (or $1,500 a year): the website plan', 'first monthly charge about day 31 after go-live', 'The preview is free and comes first, no card',
    'answering missed and after-hours calls', 'A pilot.', 'Revenue Recovery, from $1,050 a month plus $750 setup: limited pilot, email only, not sold on this call',
    'Never say it runs for clients', 'No plan sends text messages', 'Phone answering is Front Desk only; Lead Catch never includes it',
    'Front Desk, $550 a month plus a one-time $350 phone setup', 'No free month', 'billing starts the day the line goes live',
    'Cancel within 30 days of go-live: build fee refunded', 'registered in their name, transferred back free',
    "Site files unlock once they've paid the build-only price in total", "free months and setup fees don't", 'pay the balance within 60 days of cancelling; after that the files may be deleted', "it doesn't produce them", 'take their name, number and question for Nick']) {
    assert.ok(p.includes(s), `missing: ${s}`);
  }
  for (const bad of [/30 days after go-live/, /paid at signup/, /one month of their plan/, /per quote request/, /\$75\b/, /\$500\b/, /\$250 one-time/, /\$250 build/i, /at least one month/i, /Autopilot/, /\bCore\b/, /\$250\b/, /every quote request/i, /first paid month/i, /one month at the plan rate/i, /urgent|emergency/i, /every build runs on a plan/i, /must (take|have|buy) a plan/i, /\$130\b/, /\$100\b/]) {
    assert.doesNotMatch(p, bad);
  }
  const said = [...p.matchAll(/\$([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, '')));
  // $450 is the caller's-own-job example in the Front Desk walkthrough, not a Sunstead price.
  for (const n of said) assert.ok(PUBLISHED_AMOUNTS.includes(n) || n === 450, `unpublished amount $${n}`);
});
