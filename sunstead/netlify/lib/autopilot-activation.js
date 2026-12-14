// The Autopilot activation test (Dec 14, 2026).
//
// One run takes Sunstead's own test business through everything Autopilot does, on the system it runs
// on, and records exactly what happened: the form handler, the owner alert with its signed links, the
// instant reply, day 2 and day 7 (the clock is moved, nothing else is faked), JOB DONE and the review
// request, WON, the lead's own stop link, a reply, the kill switch, and a send that fails three times
// and must reach the exception queue and the studio inbox.
//
// Rules it keeps:
//   - Only the test business ("sunstead-autopilot-test"). Every lead in the run uses the studio inbox
//     as its address, so every email of the run lands there and nowhere else. The run checks that.
//   - The leads are marked is_test and never counted in a client's numbers.
//   - It runs in five short stages, one request each (a server function has about ten seconds). The run
//     row in pod_runs is opened as "running" first: a run that never finishes has not passed.
//   - The latest run is the gate. A business that isn't the test business sends nothing until the
//     latest run on this site passed (autopilot.blockedFor).
const crypto = require('crypto');
const sb = require('./supabase');
const email = require('./email');
const fleet = require('./fleet');
const pods = require('./pods');
const autopilot = require('./autopilot');
const { forms, businessByKey } = require('./form-owners');
const { audit } = require('./audit');

const TEST_KEY = 'sunstead-autopilot-test';
const POD = autopilot.POD;
const RUN_POD = autopilot.ACTIVATION_POD;
const enc = encodeURIComponent;
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const query = (url) => Object.fromEntries(new URL(url).searchParams);
const LINK = /https?:\/\/\S*autopilot-tap\?\S+/g;

/* ---------------- what must be true before anything is sent ---------------- */
const TABLES = [
  ['autopilot_leads', 'supabase/migration-autopilot-dec6.sql'],
  ['autopilot_sends', 'supabase/migration-autopilot-dec6.sql'],
  ['autopilot_events', 'supabase/migration-autopilot-dec6.sql'],
  ['pod_switches', 'supabase/migration-finish-dec13.sql'],
  ['pod_runs', 'supabase/migration-finish-dec13.sql'],
  ['risk_flags', 'supabase/migration-orchestra-portal-dec7.sql'],
];

async function preflight() {
  const checks = [];
  const add = (name, ok, detail, blocking = true) => checks.push({ name, ok: !!ok, detail: detail || '', blocking });
  const on = autopilot.enabled();
  add('Autopilot is switched on in the environment', on, on ? 'AUTOPILOT_ENABLED is on and a link secret is set.' : 'Set AUTOPILOT_ENABLED=on and AUTOPILOT_LINK_SECRET in Netlify, then deploy again.');
  add('The mail service key is set', !!process.env.RESEND_API_KEY, process.env.RESEND_API_KEY ? '' : 'RESEND_API_KEY is missing in Netlify.');
  const owner = businessByKey(TEST_KEY);
  const ownerOk = !!(owner && owner.autopilot === true && owner.test === true && same(owner.ownerEmail, email.OWNER) && owner.reviewUrl);
  add('The test business is on file, marked as a test, with the studio inbox as its owner', ownerOk, ownerOk ? owner.business : 'Its row in netlify/lib/form-owners.js is missing or changed.');
  const missing = [];
  await Promise.all(TABLES.map(async ([t, file]) => {
    try { await sb.db('GET', `${t}?select=*&limit=1`); } catch (e) { missing.push(`${t} (${file})`); }
  }));
  add('The database tables are there', !missing.length, missing.length ? `Missing: ${missing.sort().join(', ')}. Run the named file in the Supabase SQL editor.` : `${TABLES.length} tables readable.`);
  const sw = await pods.switches(POD);
  const stopped = sw.ok ? (sw.all ? 'Autopilot is stopped for everyone.' : sw.scopes[TEST_KEY] ? 'Autopilot is stopped for the test business.' : '') : 'The stop switch can\'t be read.';
  add('Autopilot is not stopped', sw.ok && !stopped, !sw.ok ? `${stopped} While that is so, Autopilot sends nothing.` : stopped ? `${stopped} Resume it first.` : '');
  let paused = false, pauseReadable = true;
  try { paused = !!(await fleet.pauseState({ fresh: true })).paused; } catch { pauseReadable = false; }
  add('Fleet Pause is off', !paused, paused ? 'Sends are paused for the whole fleet. Resume first: a paused test proves nothing.' : '');
  if (!pauseReadable) add('Fleet Pause can hold Autopilot\'s emails', false, 'The Fleet tables aren\'t on this database (supabase/migration-fleet-dec6.sql), so Fleet Pause holds nothing. The Stop button on this page still stops Autopilot.', false);
  const real = Object.values(forms).filter((f) => f.autopilot && !f.test).map((f) => f.business);
  add('Real clients with Autopilot on', true, real.length ? [...new Set(real)].join(', ') : 'None. Only the test business.', false);
  const inbound = !!(process.env.AUTOPILOT_REPLY_DOMAIN && process.env.AUTOPILOT_INBOUND_SECRET);
  add('A reply from a lead stops their follow-ups by itself', inbound, inbound ? 'Inbound email is set up.' : 'Inbound email is not set up (AUTOPILOT_REPLY_DOMAIN, AUTOPILOT_INBOUND_SECRET): a reply reaches the owner only. The stop link, WON, LOST and JOB DONE still stop them.', false);
  return { ok: checks.every((c) => c.ok || !c.blocking), checks };
}

/* ---------------- helpers for the stages ---------------- */
async function findLead(name) {
  const rows = await sb.db('GET', `autopilot_leads?select=*&business_key=eq.${enc(TEST_KEY)}&lead_name=eq.${enc(name)}&order=created_at.desc&limit=1`);
  return (rows && rows[0]) || null;
}
async function sendsFor(leadId, kind) {
  return (await sb.db('GET', `autopilot_sends?select=*&lead_id=eq.${enc(leadId)}${kind ? `&kind=eq.${kind}` : ''}`)) || [];
}
const linksIn = (text) => {
  const out = {};
  for (const m of String(text || '').matchAll(/(WON|LOST|JOB DONE)[^:\n]*: (\S+)/g)) out[{ WON: 'won', LOST: 'lost', 'JOB DONE': 'done' }[m[1]]] = m[2];
  return out;
};
// An email matches its template when subject and text are the template's, word for word. The signed
// stop link carries its own expiry, so it is compared as a link and checked separately.
function fromTemplate(msg, kind, lead, owner) {
  if (!msg) return false;
  const want = autopilot.leadTemplates[kind](lead, owner);
  return msg.subject === want.subject && String(msg.text).replace(LINK, '<link>') === want.text.replace(LINK, '<link>');
}
function stopLinkFor(msg, leadId) {
  const url = (String((msg && msg.text) || '').match(LINK) || [])[0];
  if (!url) return false;
  const v = autopilot.verifyTap(query(url));
  return !!(v.ok && v.action === 'stop' && v.leadId === leadId);
}
async function newLead(ctx, tag) {
  const lead = await autopilot.openLead({ owner: ctx.owner, data: { name: `Activation Test ${ctx.runId} ${tag}`, email: ctx.studio, service: 'Activation test' } });
  if (lead) ctx.state.leads.push(lead.id);
  return lead;
}
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
const tapFn = () => require('../functions/autopilot-tap').handler;
const tapGet = (url) => tapFn()({ httpMethod: 'GET', headers: {}, queryStringParameters: query(url) });
const tapPost = (url) => tapFn()({ httpMethod: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(query(url)).toString() });

/* ---------------- the five stages ---------------- */
// Each returns false to stop the run (nothing after it would mean anything).
async function stageRequest(ctx) {
  const { owner, studio, runId, step, mail, state } = ctx;
  const forward = require('../functions/form-forward').handler;
  const name = `Activation Test ${runId}`;
  const res = await forward({
    httpMethod: 'POST', headers: { 'x-forward-secret': process.env.FORM_FORWARD_SECRET || '' }, queryStringParameters: null,
    body: JSON.stringify({ form_name: TEST_KEY, data: { name, email: studio, service: 'Activation test', details: `Autopilot activation test ${runId}. Not a real request.` } }),
  });
  let body = {};
  try { body = JSON.parse(res.body || '{}'); } catch { body = {}; }
  step('A test request went through the form handler and the owner alert was sent', res.statusCode === 200 && body.ownerNotified === true, `HTTP ${res.statusCode}${body.held ? `, held as ${body.held}` : ''}`);
  const lead = await findLead(name);
  if (!step('The request is on file as a test lead with a follow-up sequence', lead && lead.is_test === true && !!lead.lead_email, lead ? `lead ${lead.id}` : 'no lead row was made')) return false;
  state.leadA = lead.id;
  state.leads.push(lead.id);
  const alert = mail.find((m) => !m.autopilot && /WON: /.test(m.text || ''));
  const links = alert ? linksIn(alert.text) : {};
  const linksOk = ['won', 'lost', 'done'].every((k) => {
    if (!links[k]) return false;
    const v = autopilot.verifyTap(query(links[k]));
    return v.ok && v.leadId === lead.id && v.action === k;
  });
  step('The owner alert carries signed WON, LOST and JOB DONE links for this lead', linksOk, alert ? `"${alert.subject}"` : 'no alert with links was sent');
  state.links = links;
  const instant = mail.find((m) => m.autopilot);
  step('The instant reply went to the lead in the business\'s name, from the fixed template',
    instant && instant.result === 'sent' && same(instant.to, studio) && String(instant.from).startsWith(`"${owner.business}"`) && fromTemplate(instant, 'instant', lead, owner),
    instant ? `"${instant.subject}" from ${String(instant.from).replace(/<[^>]*>/, '').trim()}` : 'no instant reply was sent');
  const rows = await sendsFor(lead.id, 'instant');
  step('The instant reply is logged once as sent', rows.length === 1 && rows[0].status === 'sent', `${rows.length} row(s)${rows[0] ? `, ${rows[0].status}` : ''}`);
  return linksOk;
}

async function stageSequence(ctx) {
  const { owner, step, mail, state } = ctx;
  const stamp = new Date();
  let lead = await autopilot.getLead(state.leadA);
  const gap2 = days(lead.created_at, lead.next_due_at);
  step('Day 2 is scheduled two days after the request, in business hours', lead.next_step === 'day2' && gap2 >= 2 && gap2 < 2.8, `due ${lead.next_due_at}`);
  const at2 = new Date(lead.next_due_at);
  let r = await autopilot.sendStep(lead, owner, 'day2', at2, { stamp });
  const m2 = mail.find((m) => m.autopilot && m.subject === autopilot.leadTemplates.day2(lead, owner).subject);
  step('Day 2 follow-up sent from the fixed template (clock moved to its due time)', r === 'sent' && fromTemplate(m2, 'day2', lead, owner), r);
  step('It carries the lead\'s own signed stop link', stopLinkFor(m2, lead.id), m2 ? 'link verified' : 'no email');
  r = await autopilot.sendStep(await autopilot.getLead(state.leadA), owner, 'day2', at2, { stamp });
  const twos = await sendsFor(state.leadA, 'day2');
  step('The same follow-up can\'t go out twice', r === 'skipped' && twos.length === 1, `second try: ${r}; ${twos.length} row(s)`);
  lead = await autopilot.getLead(state.leadA);
  const gap7 = days(lead.created_at, lead.next_due_at);
  step('Day 7 is scheduled seven days after the request', lead.next_step === 'day7' && gap7 >= 7 && gap7 < 7.8, `due ${lead.next_due_at}`);
  r = await autopilot.sendStep(lead, owner, 'day7', new Date(lead.next_due_at), { stamp });
  const m7 = mail.find((m) => m.autopilot && m.subject === autopilot.leadTemplates.day7(lead, owner).subject);
  const after = await autopilot.getLead(state.leadA);
  step('Day 7 follow-up sent from the fixed template, with the stop link', r === 'sent' && fromTemplate(m7, 'day7', lead, owner) && stopLinkFor(m7, lead.id), r);
  step('After day 7 the sequence is finished', !after.next_step && after.stop_reason === 'finished', after.stop_reason || 'still open');
  return true;
}

async function stageTaps(ctx) {
  const { owner, studio, step, mail, state } = ctx;
  const done = state.links.done;
  let res = await tapGet(done);
  let lead = await autopilot.getLead(state.leadA);
  step('JOB DONE link: opening it shows a button and changes nothing', res.statusCode === 200 && lead.status === 'open' && !lead.review_requested_at, `HTTP ${res.statusCode}, status ${lead.status}`);
  res = await tapPost(done);
  lead = await autopilot.getLead(state.leadA);
  const review = mail.find((m) => m.autopilot && m.subject === autopilot.leadTemplates.review(lead, owner).subject);
  step('JOB DONE pressed: one review request went to the customer, from the fixed template, with the review link',
    res.statusCode === 200 && lead.status === 'done' && !!lead.review_requested_at && review && review.result === 'sent' && same(review.to, studio) && fromTemplate(review, 'review', lead, owner) && review.text.includes(owner.reviewUrl),
    `HTTP ${res.statusCode}, status ${lead.status}`);
  res = await tapPost(done);
  const reviews = await sendsFor(state.leadA, 'review');
  step('JOB DONE pressed again: no second review request', res.statusCode === 200 && reviews.length === 1 && mail.filter((m) => m.autopilot && /^Thanks for choosing/.test(m.subject)).length === 1, `${reviews.length} review row(s)`);
  res = await tapPost(done.replace(/([?&]s=)[^&]+/, `$1${'A'.repeat(43)}`));
  step('A link with an altered signature is refused', res.statusCode === 403, `HTTP ${res.statusCode}`);

  const [b, c, d] = await Promise.all([newLead(ctx, 'B'), newLead(ctx, 'C'), newLead(ctx, 'D')]);
  if (!step('Three more test leads opened (no alert email for these)', b && c && d, [b, c, d].filter(Boolean).length + ' of 3')) return false;

  res = await tapPost(autopilot.tapLinks(b.id).won);
  const b2 = await autopilot.getLead(b.id);
  let r = await autopilot.sendStep(b2, owner, 'instant', new Date());
  step('WON pressed: follow-ups stop for that lead', res.statusCode === 200 && b2.status === 'won' && r === 'skipped' && !(await sendsFor(b.id)).length, `status ${b2.status}, next try: ${r}`);

  const stop = autopilot.stopLink(c.id);
  res = await tapGet(stop);
  const cBefore = await autopilot.getLead(c.id);
  const res2 = await tapPost(stop);
  const c2 = await autopilot.getLead(c.id);
  r = await autopilot.sendStep(c2, owner, 'instant', new Date());
  step('The lead\'s own stop link: a button first, then their follow-ups stop',
    res.statusCode === 200 && !cBefore.sequence_stopped_at && res2.statusCode === 200 && c2.stop_reason === 'lead_stopped' && r === 'skipped',
    `stop reason ${c2.stop_reason || 'none'}, next try: ${r}`);

  const replied = await autopilot.markReplied(d.id);
  const d2 = await autopilot.getLead(d.id);
  r = await autopilot.sendStep(d2, owner, 'instant', new Date());
  const inbound = !!(process.env.AUTOPILOT_REPLY_DOMAIN && process.env.AUTOPILOT_INBOUND_SECRET);
  step('A reply from the lead stops their follow-ups', replied === 'stopped' && d2.stop_reason === 'reply' && r === 'skipped',
    inbound ? 'recorded; inbound email is set up' : 'recorded in the engine. Inbound email is not set up here, so a real reply reaches the owner and does not stop anything by itself');
  return true;
}

async function stageGuards(ctx) {
  const { owner, studio, runId, step, mail, by } = ctx;
  const e = await newLead(ctx, 'E');
  const f = await newLead(ctx, 'F');
  if (!step('Two more test leads opened', e && f, [e, f].filter(Boolean).length + ' of 2')) return false;

  // The kill switch, for the test business only. Always released, whatever happens next.
  try {
    await pods.setSwitch(POD, TEST_KEY, true, { by, reason: `Activation test ${runId}` });
    let r = await autopilot.sendStep(e, owner, 'instant', new Date());
    const held = await autopilot.getLead(e.id);
    step('Stop pressed for this business: nothing is sent and the step stays due', r === 'stopped' && !(await sendsFor(e.id)).length && held.next_step === 'instant', `result: ${r}`);
    const during = await autopilot.openLead({ owner, data: { name: `Activation Test ${runId} E2`, email: studio, service: 'Activation test' } });
    if (during) ctx.state.leads.push(during.id); // only when the stop was ignored: still ours to close
    step('A request that arrives while stopped starts no follow-ups', during === null, during ? 'a sequence was started' : 'none started');
  } finally {
    await pods.setSwitch(POD, TEST_KEY, false, { by });
  }
  const sw = await pods.switches(POD);
  let r = await autopilot.sendStep(await autopilot.getLead(e.id), owner, 'instant', new Date());
  step('Resumed: the waiting step goes out', sw.ok && !sw.scopes[TEST_KEY] && r === 'sent', `result: ${r}`);

  // A send that fails three times. The failure is injected here; nothing is sent to anyone.
  const fail = async () => { throw new Error('Simulated failure (activation test)'); };
  const tries = [];
  for (let i = 0; i < autopilot.MAX_ATTEMPTS; i += 1) tries.push(await autopilot.sendStep(await autopilot.getLead(f.id), owner, 'instant', new Date(), { sender: fail }));
  step('A send that fails three times stops trying', tries.join(', ') === 'failed, failed, gave_up', tries.join(', '));
  const flags = await sb.db('GET', `risk_flags?select=*&kind=eq.other&source_id=eq.${enc(`autopilot:${f.id}:instant:failed`)}&limit=1`);
  const flag = flags && flags[0];
  step('It is in the exception queue', flag && !flag.resolved_at, flag ? `"${flag.title}"` : 'no item was made');
  const alert = mail.find((m) => !m.autopilot && /didn't send/.test(m.subject || ''));
  step('The studio inbox was emailed about it', alert && alert.result === 'sent' && same(alert.to, studio), alert ? `"${alert.subject}"` : 'no email');
  const f2 = await autopilot.getLead(f.id);
  step('That lead\'s remaining follow-ups carry on', f2.next_step === 'day2', `next step: ${f2.next_step || 'none'}`);
  return true;
}

const HOST_LABEL = (host) => {
  if (host === 'api.resend.com') return 'the mail service';
  try { if (host === new URL(process.env.SUPABASE_URL).host) return 'the database'; } catch { /* not set */ }
  return null;
};
async function closeLeads(ids) {
  if (!ids || !ids.length) return 0;
  await sb.db('PATCH', `autopilot_leads?id=in.(${ids.join(',')})&sequence_stopped_at=is.null`, {
    body: { next_step: null, next_due_at: null, sequence_stopped_at: new Date().toISOString(), stop_reason: 'test_closed' },
  });
  const open = await sb.db('GET', `autopilot_leads?select=id&id=in.(${ids.join(',')})&next_step=not.is.null`);
  return (open || []).length;
}
async function stageFinish(ctx) {
  const { studio, step, state, all } = ctx;
  const elsewhere = all.mail.filter((m) => !same(m.to, studio));
  step('Every email in this test went to the studio inbox and nowhere else', all.mail.length > 0 && !elsewhere.length, `${all.mail.length} emails${elsewhere.length ? `, ${elsewhere.length} to another address` : ''}`);
  const other = Object.keys(all.hosts).filter((h) => !HOST_LABEL(h));
  step('Email only: the mail service and the database were the only outside services called', !other.length,
    other.length ? `also called: ${other.join(', ')}` : Object.entries(all.hosts).map(([h, n]) => `${HOST_LABEL(h)} ${n} time${n === 1 ? '' : 's'}`).join(', ') || 'no outside calls recorded');
  const stillOpen = await closeLeads(state.leads);
  state.closed = true;
  step('The test leads are closed: nothing more will be sent for them', stillOpen === 0, `${state.leads.length} leads, ${stillOpen} still open`);
  return true;
}

const STAGES = [
  { name: 'request', title: 'A new request', fn: stageRequest },
  { name: 'sequence', title: 'Day 2 and day 7', fn: stageSequence },
  { name: 'taps', title: 'Won, job done, stop, reply', fn: stageTaps },
  { name: 'guards', title: 'Kill switch and a failed send', fn: stageGuards },
  { name: 'finish', title: 'What left, and clean-up', fn: stageFinish },
];

/* ---------------- running a stage ---------------- */
function report(row, d, finished) {
  const passed = d.steps.filter((s) => s.ok).length;
  return {
    ok: finished && row.outcome === 'ok',
    ran: true,
    finished,
    run: row.id,
    runId: d.runId,
    by: d.by,
    startedAt: row.started_at,
    finishedAt: row.finished_at || null,
    stage: d.next,
    stages: STAGES.map((s, i) => ({ name: s.name, title: s.title, done: i < d.next })),
    passed,
    total: d.steps.length,
    steps: d.steps,
    mail: d.mail,
    hosts: Object.entries(d.hosts).map(([h, n]) => ({ what: HOST_LABEL(h) || h, calls: n })),
    preflight: { ok: true, checks: d.preflight || [] },
    summary: row.summary,
  };
}

async function execute(row, { by }) {
  const d = row.detail || {};
  const def = STAGES[d.next];
  const mail = [];
  const hosts = {};
  const steps = [];
  const step = (name, ok, got) => { steps.push({ stage: def.name, name, ok: !!ok, got: String(got == null ? '' : got).slice(0, 300) }); return !!ok; };
  const unwatch = email.watch((msg, res) => mail.push({
    to: [].concat(msg.to).join(', '), from: msg.from || 'the studio address', subject: msg.subject, text: msg.text, autopilot: !!msg.autopilot,
    result: res.error ? `failed: ${res.error}` : res.held ? 'held' : 'sent', id: res.id || null,
  }));
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    try { const h = new URL(typeof input === 'string' ? input : input.url).host; hosts[h] = (hosts[h] || 0) + 1; } catch { /* not a URL */ }
    return realFetch(input, init);
  };
  const all = { mail: d.mail, hosts: d.hosts };
  let go = false;
  try {
    go = await def.fn({ owner: businessByKey(TEST_KEY), studio: email.OWNER, runId: d.runId, by, state: d.state, step, mail, all });
  } catch (e) {
    step(`"${def.title}" ran to the end`, false, String(e.message || e));
    go = false;
  } finally {
    unwatch();
    globalThis.fetch = realFetch;
  }
  d.steps.push(...steps);
  d.mail.push(...mail.map(({ text, ...m }) => m));
  for (const [h, n] of Object.entries(hosts)) d.hosts[h] = (d.hosts[h] || 0) + n;
  d.next += 1;
  const finished = !go || d.next >= STAGES.length;
  const ok = finished && go && d.steps.every((s) => s.ok);
  if (finished && !d.state.closed) { try { await closeLeads(d.state.leads); d.state.closed = true; } catch (e) { console.error('[activation] test leads not closed:', e.message); } }
  const passed = d.steps.filter((s) => s.ok).length;
  const summary = finished
    ? `${ok ? 'Passed' : 'Did not pass'}: ${passed} of ${d.steps.length} checks, ${d.mail.length} emails, ${d.mail.every((m) => same(m.to, email.OWNER)) ? 'all to the studio inbox' : `${d.mail.filter((m) => !same(m.to, email.OWNER)).length} NOT to the studio inbox`}`
    : `Running: stage ${d.next} of ${STAGES.length} done`;
  const saved = await pods.updateRun(row.id, { outcome: finished ? (ok ? 'ok' : 'failed') : 'running', summary, detail: d, finishedAt: finished ? new Date().toISOString() : undefined });
  if (!saved) throw new Error('The run could not be saved');
  if (finished) await audit({ station: 'autopilot', kind: 'autopilot.activation', outcome: ok ? 'done' : 'failed', actor: by, target: TEST_KEY, detail: summary });
  return report(saved, d, finished);
}

// Opens a run and does the first stage. { ran: false, preflight } when something isn't ready.
async function start({ by = 'system' } = {}) {
  const pre = await preflight();
  if (!pre.ok) return { ok: false, ran: false, finished: true, preflight: pre };
  const runId = crypto.randomBytes(4).toString('hex');
  const row = await pods.logRun({
    pod: RUN_POD, scope: TEST_KEY, outcome: 'running', summary: 'Running: started',
    detail: { runId, by, next: 0, preflight: pre.checks, steps: [], mail: [], hosts: {}, state: { leads: [] } },
  });
  if (!row) return { ok: false, ran: false, finished: true, preflight: { ok: false, checks: [...pre.checks, { name: 'The run can be logged', ok: false, detail: 'pod_runs could not be written.', blocking: true }] } };
  return execute(row, { by });
}
async function next(runRowId, { by = 'system' } = {}) {
  const row = await pods.getRun(runRowId);
  if (!row || row.pod !== RUN_POD) return { ok: false, ran: false, finished: true, error: 'No such run.' };
  if (row.outcome !== 'running' || !row.detail || row.detail.next >= STAGES.length) return report(row, row.detail || { steps: [], mail: [], hosts: {}, next: STAGES.length }, true);
  return execute(row, { by });
}
// The whole test in one go (the local script and the tests; a server function runs it in stages).
async function runAll({ by = 'system' } = {}) {
  let r = await start({ by });
  while (r.ran && !r.finished) r = await next(r.run, { by });
  return r;
}
// The latest run, for the owner's page.
async function latest() {
  const rows = await pods.runs(RUN_POD, { limit: 1 });
  const row = rows && rows[0];
  return row ? report(row, row.detail || { steps: [], mail: [], hosts: {}, next: 0 }, row.outcome !== 'running') : null;
}

module.exports = { TEST_KEY, STAGES, preflight, start, next, runAll, latest };
