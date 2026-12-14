// Autopilot engine (Dec 6, 2026): the lead follow-up that runs itself. Built dark.
//
// It runs for a business only when BOTH are true:
//   1. AUTOPILOT_ENABLED=on and AUTOPILOT_LINK_SECRET are set in the Netlify environment, and
//   2. the business's row in netlify/lib/form-owners.js has `autopilot: true`.
// Today only the test business ("sunstead-autopilot-test") has the row flag. No real client does,
// Carone Care included, so their lead alerts are exactly what they were.
//
// What it does for an Autopilot business:
//   - the owner's lead alert gains three signed links: WON, LOST, JOB DONE (autopilot-tap);
//   - the lead gets an instant reply, then follow-ups on day 2 and day 7 (autopilot-run sends the
//     follow-ups on a schedule). Won, Lost, Job done or any reply from the lead stops them;
//   - JOB DONE sends the customer one Google review request, whoever the customer is;
//   - every lead, tap, reply and send is written to Supabase, which the monthly counts read
//     (view autopilot_monthly: leads, follow-ups sent, replies, won, lost).
// Email only. There is no text-message path in this engine, and none is planned.
//
// Dec 14, 2026 (the activation build):
//   - The kill switch. Before every email to a lead the engine reads `pod_switches` (netlify/lib/pods.js):
//     a stop on the whole pod, or on one business, and nothing goes. A switch that can't be read is
//     read as stopped. Steps that were due stay due; a new lead that arrives while stopped gets the
//     plain alert and no sequence.
//   - The activation gate. A business that isn't the test business gets nothing until the latest
//     activation test on this site passed (netlify/lib/autopilot-activation.js, logged in `pod_runs`).
//   - A step that comes due too late is skipped, never sent days late (LATE_MS).
//   - The two follow-ups carry the lead's own signed link to stop them.
//   - A send that fails three times, a send cut off mid-way, or a JOB DONE with no review link on
//     file each put one item in the owner's exception queue and send one email to the studio inbox.
// Emails go from notifications@ with the business's name as the display name and the owner's
// address as reply-to. They are held while the fleet is paused (unlike lead alerts, which never are).
const crypto = require('crypto');
const sb = require('./supabase');
const email = require('./email');
const fleet = require('./fleet');
const pods = require('./pods');
const pack = require('./email-pack');
const { businessByKey } = require('./form-owners');

const DAY = 86400000;
const ACTIONS = ['won', 'lost', 'done'];   // the owner's links, in the lead alert
const LEAD_ACTIONS = ['stop'];             // the lead's own link, under each follow-up
const LINK_DAYS = 180; // a job can finish months after the request
const POD = 'autopilot';
const ACTIVATION_POD = 'autopilot.activation';
// How late a step may still go out. Later than this it is skipped: an instant reply a day late or a
// "day 2" follow-up on day 6 reads as a mistake. (A pause, a stop or a run of failed sends can cause it.)
const LATE_MS = { instant: DAY, day2: 3 * DAY, day7: 3 * DAY };
const STUCK_MINUTES = 15; // a send still marked "sending" after this was cut off mid-way
const STEPS = {
  instant: { days: 0, next: 'day2' },
  day2: { days: 2, next: 'day7' },
  day7: { days: 7, next: null },
};
const MAX_ATTEMPTS = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i;

/* ---------------- the two flags ---------------- */
const linkSecret = () => process.env.AUTOPILOT_LINK_SECRET || '';
function enabled() {
  return String(process.env.AUTOPILOT_ENABLED || '').trim().toLowerCase() === 'on' && !!linkSecret();
}
function activeFor(owner) {
  return !!(owner && owner.autopilot === true && enabled());
}

/* ---------------- signed Won / Lost / Job done links ---------------- */
// HMAC-SHA256 over the lead, the action and the expiry, with AUTOPILOT_LINK_SECRET.
function signTap(leadId, action, exp, secret = linkSecret()) {
  return crypto.createHmac('sha256', secret).update(`autopilot-tap.v1|${leadId}|${action}|${exp}`, 'utf8').digest('base64url');
}
function tapLink(leadId, action, now = Date.now()) {
  const exp = Math.floor(now / 1000) + LINK_DAYS * 86400;
  const q = new URLSearchParams({ l: leadId, a: action, e: String(exp), s: signTap(leadId, action, exp) });
  return `${email.siteUrl()}/.netlify/functions/autopilot-tap?${q.toString()}`;
}
function tapLinks(leadId, now = Date.now()) {
  return { won: tapLink(leadId, 'won', now), lost: tapLink(leadId, 'lost', now), done: tapLink(leadId, 'done', now) };
}
// The lead's link to stop their own follow-ups. The action is part of what is signed, so this link
// can't be turned into a Won, Lost or Job done link, or the other way round.
const stopLink = (leadId, now = Date.now()) => tapLink(leadId, 'stop', now);
// Returns { ok: true, leadId, action } or { ok: false, reason: off | bad | forged | expired }.
function verifyTap(params, now = Date.now()) {
  const secret = linkSecret();
  if (!secret) return { ok: false, reason: 'off' };
  const { l, a, e, s } = params || {};
  if (!UUID.test(String(l || '')) || !(ACTIONS.includes(a) || LEAD_ACTIONS.includes(a)) || !/^\d{9,11}$/.test(String(e || '')) || !s) return { ok: false, reason: 'bad' };
  const want = Buffer.from(signTap(l, a, Number(e), secret));
  const got = Buffer.from(String(s));
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return { ok: false, reason: 'forged' };
  if (Number(e) * 1000 < now) return { ok: false, reason: 'expired' };
  return { ok: true, leadId: String(l).toLowerCase(), action: a };
}

/* ---------------- who the lead is ---------------- */
const clean = (v, max = 200) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
function firstMatch(data, keys, ok) {
  for (const k of keys) {
    const v = clean(data[k]);
    if (v && ok(v)) return v;
  }
  return null;
}
// Reads the lead's name, email, phone and service from a form submission, whatever the field names.
function leadDetails(data = {}) {
  const any = () => true;
  return {
    name: firstMatch(data, ['name', 'full_name', 'fullname', 'customer_name', 'your_name', 'first_name'], any),
    email: (firstMatch(data, ['email', 'email_address', 'emailAddress', 'e-mail', 'contact', 'contact_info'], (v) => EMAIL.test(v)) || '').toLowerCase() || null,
    phone: firstMatch(data, ['phone', 'phone_number', 'tel', 'telephone', 'mobile', 'contact', 'contact_info'], (v) => v.replace(/\D/g, '').length >= 10 && !v.includes('@')),
    service: firstMatch(data, ['service', 'services', 'job', 'job_type', 'project', 'type'], any),
  };
}

/* ---------------- when a follow-up is due ---------------- */
// `days` after the lead came in, moved into 8am-7pm in the business's time zone (early -> 9am that
// day, late -> 9am next day), so follow-ups never land in the middle of the night.
function localHM(date, tz) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(date);
  const get = (t) => Number((parts.find((p) => p.type === t) || {}).value || 0);
  return { h: get('hour') % 24, m: get('minute') };
}
function dueAt(createdIso, days, tz = 'America/New_York') {
  const base = new Date(Date.parse(createdIso) + days * DAY);
  if (!days) return base.toISOString();
  const { h, m } = localHM(base, tz);
  let shiftMin = 0;
  if (h < 8) shiftMin = (9 - h) * 60 - m;
  else if (h >= 19) shiftMin = (24 - h + 9) * 60 - m;
  return new Date(base.getTime() + shiftMin * 60000).toISOString();
}

/* ---------------- the lead emails (plain, factual, in the owner's name) ---------------- */
const fromAddress = () => (String(email.ALERT_FROM).match(/<([^>]+)>/) || [])[1] || 'notifications@sunsteadstudio.com';
function fromFor(owner) {
  const display = clean(owner.business, 80).replace(/["\\<>]/g, '');
  return `"${display}" <${fromAddress()}>`;
}
// Replies go to the owner. When AUTOPILOT_REPLY_DOMAIN is set (an inbound domain on Resend), a copy
// also goes to a per-lead address, so a reply from the lead stops the follow-ups (autopilot-reply).
function replyAddress(leadId) {
  const domain = clean(process.env.AUTOPILOT_REPLY_DOMAIN, 120).replace(/^@/, '');
  return domain && UUID.test(leadId) ? `reply+${leadId}@${domain}` : null;
}
function leadIdFromAddress(addr) {
  const m = String(addr || '').match(/reply\+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})@/i);
  return m ? m[1].toLowerCase() : null;
}
function replyToFor(owner, lead) {
  const list = [owner.ownerEmail, replyAddress(lead.id)].filter(Boolean);
  return list.length === 1 ? list[0] : list;
}

const firstName = (lead) => clean(lead.lead_name, 60).split(' ')[0] || '';
const hi = (lead) => (firstName(lead) ? `Hi ${firstName(lead)},` : 'Hi,');
const about = (lead) => (lead.service ? ` about ${clean(lead.service, 60)}` : '');
const signoff = (owner) => (owner.ownerFirstName ? `${clean(owner.ownerFirstName, 40)}\n${owner.business}` : owner.business);
// Under every email to a lead: who it was sent for, who sent it, and a mailing address.
const footer = (owner) => `--\nSent for ${owner.business} by Sunstead Studio, ${pack.ADDRESS}`;
// Under the two follow-ups only: the lead's own way to stop them, no reply needed.
const stopLine = (lead) => `Don't want follow-ups about this request? Stop them here:\n${stopLink(lead.id)}`;

const leadTemplates = {
  instant(lead, owner) {
    return {
      subject: 'We got your request',
      text: `${hi(lead)}

Thanks for contacting ${owner.business}. We got your request${about(lead)} and we'll get back to you about it.

If there's anything to add, like photos, measurements or a good time to reach you, reply to this email.

${signoff(owner)}

${footer(owner)}`,
    };
  },
  day2(lead, owner) {
    return {
      subject: 'Following up on your request',
      text: `${hi(lead)}

Following up on the request you sent ${owner.business}${about(lead)}. If you still need it done, reply to this email and we'll take it from there.

${signoff(owner)}

${stopLine(lead)}

${footer(owner)}`,
    };
  },
  day7(lead, owner) {
    return {
      subject: 'One last follow-up on your request',
      text: `${hi(lead)}

Checking in one last time about your request${about(lead)}. If you still need it done, reply to this email. If it's already sorted, there's nothing you need to do, and this is the last follow-up you'll get from us about it.

${signoff(owner)}

${stopLine(lead)}

${footer(owner)}`,
    };
  },
  review(lead, owner) {
    return {
      subject: `Thanks for choosing ${owner.business}`,
      text: `${hi(lead)}

Thanks for choosing ${owner.business}. If you have a minute, a Google review helps other people find us:
${owner.reviewUrl}

${signoff(owner)}

${footer(owner)}`,
    };
  },
};

/* ---------------- exceptions: the owner's queue and one email ---------------- */
const STEP_WORDS = { instant: 'the instant reply', day2: 'the day 2 follow-up', day7: 'the day 7 follow-up', review: 'the review request' };
const who = (lead) => clean(lead.lead_name, 60) || 'a customer';
// One item per problem in the owner's exception queue (risk_flags) and one email to the studio inbox.
// The same problem raised again adds nothing. If the queue can't be written the email still goes, so
// a problem is never silent. Never throws.
async function raise(source, { title, detail, business }) {
  let made;
  try {
    made = await sb.db('POST', 'risk_flags?on_conflict=kind,source_id', {
      body: { kind: 'other', source_id: `autopilot:${source}`.slice(0, 200), business_id: null, title: clean(title, 200), detail: clean(detail, 600) },
      prefer: 'resolution=ignore-duplicates,return=representation',
    });
  } catch (e) {
    console.error('[autopilot] exception not queued:', e.message);
    made = null;
  }
  if (Array.isArray(made) && !made.length) return false; // already in the queue
  try {
    await email.sendEmail({ to: email.OWNER, from: email.ALERT_FROM, ...email.templates.autopilotProblem({ title, detail, business, queued: Array.isArray(made) }) });
  } catch (e) { console.error('[autopilot] exception email failed:', e.message); }
  return true;
}

/* ---------------- the kill switch and the activation gate ---------------- */
// Read once per run (or per form submission) and passed down, so a run reads the switch once.
async function readControl() {
  return { sw: await pods.switches(POD), passed: undefined };
}
async function activationPassed() {
  try {
    const rows = await pods.runs(ACTIVATION_POD, { limit: 1 });
    return !!(rows && rows[0] && rows[0].outcome === 'ok');
  } catch { return false; }
}
// Why this business may not send right now: 'stopped', 'unreadable', 'not_activated', or null.
async function blockedFor(owner, ctl) {
  const why = pods.stoppedFor(ctl && ctl.sw, owner.formName);
  if (why) return why === 'unreadable' ? 'unreadable' : 'stopped';
  if (owner.test) return null;
  if (ctl.passed === undefined) ctl.passed = await activationPassed();
  return ctl.passed ? null : 'not_activated';
}

/* ---------------- database helpers ---------------- */
async function logEvent(lead, kind, detail = null) {
  await sb.db('POST', 'autopilot_events', { body: { lead_id: lead.id, business_key: lead.business_key, kind, detail }, prefer: 'return=minimal' });
}
async function getLead(id) {
  const rows = await sb.db('GET', `autopilot_leads?id=eq.${encodeURIComponent(id)}&select=*`);
  return (rows && rows[0]) || null;
}
// The follow-ups keep going only while the lead is open, hasn't replied and nothing stopped them.
const canFollowUp = (lead) => !!(lead && lead.status === 'open' && !lead.replied_at && !lead.sequence_stopped_at && lead.lead_email);

// Claims one step for one lead. The unique (lead_id, kind) key means a step is sent once: a second
// claim gets { already: true }. A failed send is retried up to MAX_ATTEMPTS times, then given up.
async function claimSend(lead, kind) {
  try {
    const rows = await sb.db('POST', 'autopilot_sends', {
      body: { lead_id: lead.id, business_key: lead.business_key, kind, to_address: lead.lead_email, status: 'sending', claimed_at: new Date().toISOString() },
      prefer: 'return=representation',
    });
    return { row: rows && rows[0] };
  } catch (e) {
    if (e.status !== 409) throw e;
    const rows = await sb.db('PATCH', `autopilot_sends?lead_id=eq.${lead.id}&kind=eq.${kind}&status=eq.failed&attempts=lt.${MAX_ATTEMPTS}`, { body: { status: 'sending', claimed_at: new Date().toISOString() }, prefer: 'return=representation' });
    return rows && rows[0] ? { row: rows[0] } : { already: true };
  }
}

// Sends one email for a lead. Returns sent | held | failed | gave_up | already.
// `opts.sender` replaces the mail call (the activation test's simulated failure); `opts.stamp` is the
// real time to record when `now` is a simulated one.
async function deliverStep(lead, owner, kind, now, opts = {}) {
  const claim = await claimSend(lead, kind);
  if (claim.already) return 'already';
  const row = claim.row;
  const stamp = (opts.stamp || now).toISOString();
  const msg = { to: lead.lead_email, from: fromFor(owner), replyTo: replyToFor(owner, lead), ...leadTemplates[kind](lead, owner), autopilot: true };
  try {
    const r = await (opts.sender || email.sendEmail)(msg);
    const status = r && r.held ? 'held' : 'sent';
    await sb.db('PATCH', `autopilot_sends?id=eq.${row.id}`, {
      body: { status, attempts: (row.attempts || 0) + 1, provider_id: (r && r.id) || null, sent_at: status === 'sent' ? stamp : null, error: null },
    });
    return status;
  } catch (e) {
    const attempts = (row.attempts || 0) + 1;
    const error = String(e.message || e).slice(0, 300);
    await sb.db('PATCH', `autopilot_sends?id=eq.${row.id}`, { body: { status: 'failed', attempts, error } }).catch(() => {});
    if (attempts < MAX_ATTEMPTS) return 'failed';
    await raise(`${lead.id}:${kind}:failed`, {
      business: owner.business,
      title: `Autopilot: ${STEP_WORDS[kind]} to ${who(lead)} didn't send (${owner.business})`,
      detail: `Tried ${attempts} times and stopped. The last error: ${error}. Nothing reached the customer. ${kind === 'review' ? 'The owner can press JOB DONE again once this is fixed.' : 'The rest of their follow-ups carry on.'}`,
    });
    return 'gave_up';
  }
}

async function pausedNow() {
  try { return !!(await fleet.pauseState()).paused; } catch { return false; }
}

// Moves the lead to its next step, but only if nothing changed it in the meantime (a tap or a reply
// clears next_step, and then this matches no row). `late` marks a sequence that ran out unsent.
async function advance(lead, kind, owner, now, { late = false } = {}) {
  const next = STEPS[kind].next;
  const patch = next
    ? { next_step: next, next_due_at: dueAt(lead.created_at, STEPS[next].days, owner.timezone || 'America/New_York') }
    : { next_step: null, next_due_at: null, sequence_stopped_at: now.toISOString(), stop_reason: late ? 'expired' : 'finished' };
  await sb.db('PATCH', `autopilot_leads?id=eq.${lead.id}&next_step=eq.${kind}`, { body: patch });
}
// True when a step came due longer ago than it may still be sent.
function tooLate(lead, kind, now) {
  const due = Date.parse(lead.next_due_at || '');
  return Number.isFinite(due) && now.getTime() - due > LATE_MS[kind];
}

/* ---------------- a new lead (called by form-forward) ---------------- */
// Never throws: a problem here must never stop the owner's lead alert.
const OPEN_TIMEOUT_MS = 4000; // the owner's alert waits at most this long for the lead row

async function openLead({ owner, data, now = new Date() }) {
  if (!activeFor(owner)) return null;
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), OPEN_TIMEOUT_MS); });
  try {
    // If the database is slow the alert goes out plain; a row that lands later still gets its
    // instant reply from the scheduled run (next_due_at is the moment it came in).
    return await Promise.race([insertLead(owner, data, now), timeout]);
  } finally { clearTimeout(timer); }
}
async function insertLead(owner, data, now) {
  try {
    // Stopped, or not activated yet: the alert goes out plain and no sequence starts.
    if (await blockedFor(owner, await readControl())) return null;
    const d = leadDetails(data);
    const iso = now.toISOString();
    const rows = await sb.db('POST', 'autopilot_leads', {
      body: {
        created_at: iso,
        business_key: owner.formName,
        business_name: owner.business,
        is_test: !!owner.test,
        lead_name: d.name,
        lead_email: d.email,
        lead_phone: d.phone,
        service: d.service,
        next_step: d.email ? 'instant' : null,
        next_due_at: d.email ? iso : null,
        sequence_stopped_at: d.email ? null : iso,
        stop_reason: d.email ? null : 'no_email',
      },
      prefer: 'return=representation',
    });
    const lead = rows && rows[0];
    if (lead) await logEvent(lead, 'lead').catch(() => {});
    return lead || null;
  } catch (e) {
    console.error('[autopilot] could not record the lead:', e.message);
    return null;
  }
}

// One follow-up step for one lead, with every stop condition checked first.
// Returns sent | held | failed | gave_up | already | skipped | late | paused | stopped | not_activated | off.
async function sendStep(lead, owner, kind, now = new Date(), opts = {}) {
  if (!activeFor(owner)) return 'off';
  if (!STEPS[kind] || !canFollowUp(lead) || lead.next_step !== kind) return 'skipped';
  // Too late comes first, stopped or not: a step that waited past its limit is dropped, so a business
  // that stays stopped can't fill the run's queue with steps nobody will ever send.
  if (tooLate(lead, kind, now)) {
    await logEvent(lead, 'skipped', kind).catch(() => {});
    await advance(lead, kind, owner, now, { late: true });
    return 'late';
  }
  const blocked = await blockedFor(owner, opts.control || await readControl());
  if (blocked) return blocked === 'not_activated' ? 'not_activated' : 'stopped'; // stays due
  if (await pausedNow()) return 'paused'; // stays due; goes out after the owner resumes, re-checked
  const result = await deliverStep(lead, owner, kind, now, opts);
  if (result === 'sent' || result === 'held' || result === 'already' || result === 'gave_up') await advance(lead, kind, owner, now);
  return result;
}

// The instant reply, sent right after the owner's alert. Never throws.
async function sendInstant(lead, owner, now = new Date()) {
  try { return await sendStep(lead, owner, 'instant', now); } catch (e) {
    console.error('[autopilot] instant reply failed; the scheduled run will retry:', e.message);
    return 'failed';
  }
}

/* ---------------- the scheduled run (autopilot-run, every 15 minutes) ---------------- */
// A send still marked "sending" long after it was claimed was cut off mid-way (the function died
// between claiming it and hearing back). It may or may not have reached the customer, so a machine
// never re-sends it: it is marked unknown and put in front of the owner.
async function sweepCutOff(now) {
  const cutoff = new Date(now.getTime() - STUCK_MINUTES * 60000).toISOString();
  const rows = await sb.db('PATCH', `autopilot_sends?status=eq.sending&claimed_at=lt.${encodeURIComponent(cutoff)}`, { body: { status: 'unknown' }, prefer: 'return=representation' });
  for (const r of rows || []) {
    const owner = businessByKey(r.business_key) || { business: r.business_key };
    await raise(`${r.lead_id}:${r.kind}:cut`, {
      business: owner.business,
      title: `Autopilot: ${STEP_WORDS[r.kind] || 'an email'} may not have been sent (${owner.business})`,
      detail: `The send to ${r.to_address} was cut off before the mail service answered, so it may or may not have arrived. It was not sent again. Check the mail service's log for that address, then close this.`,
    });
  }
  return (rows || []).length;
}

async function runDue({ now = new Date(), limit = 100 } = {}) {
  const out = { off: false, paused: false, stopped: false, checked: 0, sent: 0, held: 0, failed: 0, skipped: 0, late: 0, waiting: 0, notActivated: 0, cut: 0 };
  if (!enabled()) { out.off = true; return out; }
  const started = new Date().toISOString();
  const ctl = await readControl();
  if (!ctl.sw.ok) {
    // Fail closed, and say so: once a day in the queue (four emails a day at most if the queue is down too).
    out.stopped = true; out.unreadable = true;
    if (now.getUTCHours() % 6 === 0 && now.getUTCMinutes() < 15) {
      await raise(`switch:${now.toISOString().slice(0, 10)}`, {
        title: 'Autopilot is sending nothing: its stop switch can\'t be read',
        detail: `The engine reads its stop switch before every email and stops when it can't (${ctl.sw.missing ? 'the pod_switches table is missing: run supabase/migration-finish-dec13.sql' : ctl.sw.error || 'unknown error'}). Follow-ups that are due wait; anything more than a few days late will be skipped.`,
      });
    }
    return out;
  }
  if (ctl.sw.all) { out.stopped = true; return out; }
  if (await pausedNow()) { out.paused = true; return out; }
  try { out.cut = await sweepCutOff(now); } catch (e) { console.error('[autopilot] cut-off sweep failed:', e.message); }
  const due = await sb.db('GET', `autopilot_leads?select=*&status=eq.open&next_step=not.is.null&replied_at=is.null&sequence_stopped_at=is.null&next_due_at=lte.${encodeURIComponent(now.toISOString())}&order=next_due_at.asc&limit=${Math.min(Math.max(limit, 1), 500)}`);
  for (const lead of due || []) {
    out.checked += 1;
    const owner = businessByKey(lead.business_key);
    let r;
    try { r = await sendStep(lead, owner, lead.next_step, now, { control: ctl }); } catch (e) { console.error('[autopilot] step failed', lead.id, e.message); r = 'failed'; }
    if (r === 'sent') out.sent += 1;
    else if (r === 'held') out.held += 1;
    else if (r === 'failed' || r === 'gave_up') out.failed += 1;
    else if (r === 'late') out.late += 1;
    else if (r === 'stopped') out.waiting += 1;
    else if (r === 'not_activated') out.notActivated += 1;
    else if (r === 'paused') { out.paused = true; break; }
    else out.skipped += 1;
  }
  // A real client's follow-ups held by the gate must never be a silent state.
  if (out.notActivated) {
    await raise(`gate:${now.toISOString().slice(0, 10)}`, {
      title: `Autopilot is holding ${out.notActivated} follow-up${out.notActivated === 1 ? '' : 's'}: the last activation test didn't pass`,
      detail: 'A business that isn\'t the test business sends nothing until the latest activation test on this site passed. Run it in Owner view → Fleet → Autopilot. Follow-ups held longer than a few days are skipped, not sent late.',
    });
  }
  if (out.sent || out.held || out.failed || out.late || out.cut) {
    await pods.logRun({
      pod: POD, startedAt: started, outcome: out.failed || out.cut ? 'problem' : 'ok',
      summary: `${out.sent} sent, ${out.held} held, ${out.failed} failed, ${out.late} skipped as too late${out.cut ? `, ${out.cut} cut off` : ''}`,
      detail: out,
    });
  }
  return out;
}

/* ---------------- Won / Lost / Job done ---------------- */
const STATUS = { won: 'won', lost: 'lost', done: 'done' };

// The one review request for a lead whose owner tapped JOB DONE. No filtering by who the customer is.
async function requestReview(lead, owner, now, opts = {}) {
  if (lead.review_requested_at) return 'already';
  if (!owner.reviewUrl) {
    await raise(`nolink:${owner.formName}`, {
      business: owner.business,
      title: `Autopilot: no review link on file for ${owner.business}`,
      detail: 'The owner pressed JOB DONE, but there is no Google review link for this business, so no review request went out. Add the link to their row, then they can press JOB DONE again.',
    });
    return 'no-link';
  }
  if (!lead.lead_email) return 'no-email';
  if (await blockedFor(owner, opts.control || await readControl())) return 'stopped';
  const result = await deliverStep(lead, owner, 'review', now, opts);
  if (result === 'sent' || result === 'held') {
    await sb.db('PATCH', `autopilot_leads?id=eq.${lead.id}`, { body: { review_requested_at: (opts.stamp || now).toISOString() } });
  }
  return result;
}

// Records the owner's tap. Returns { found, off?, already?, action, review?, lead }.
async function applyTap(leadId, action, now = new Date(), opts = {}) {
  if (!ACTIONS.includes(action)) throw new Error('Unknown action');
  const lead = await getLead(leadId);
  if (!lead) return { found: false };
  const owner = businessByKey(lead.business_key);
  if (!activeFor(owner)) return { found: true, off: true, lead };
  const already = lead.status === STATUS[action];
  if (!already) {
    const iso = now.toISOString();
    const patch = { status: STATUS[action], status_at: iso, [`${action}_at`]: iso, next_step: null, next_due_at: null };
    if (!lead.sequence_stopped_at) { patch.sequence_stopped_at = iso; patch.stop_reason = action; }
    await sb.db('PATCH', `autopilot_leads?id=eq.${lead.id}`, { body: patch });
    await logEvent(lead, action).catch(() => {});
  }
  const review = action === 'done' ? await requestReview(lead, owner, now, opts) : null;
  return { found: true, already, action, review, lead };
}

/* ---------------- the lead's own stop link ---------------- */
// Always honoured, whatever the switches say: stopping is never the thing that is switched off.
async function stopByLead(leadId, now = new Date()) {
  const lead = await getLead(leadId);
  if (!lead) return { found: false };
  const owner = businessByKey(lead.business_key);
  if (lead.sequence_stopped_at) return { found: true, already: true, lead, owner };
  const iso = now.toISOString();
  await sb.db('PATCH', `autopilot_leads?id=eq.${lead.id}`, { body: { next_step: null, next_due_at: null, sequence_stopped_at: iso, stop_reason: 'lead_stopped' } });
  await logEvent(lead, 'stop').catch(() => {});
  return { found: true, already: false, lead, owner };
}

/* ---------------- a reply from the lead (autopilot-reply) ---------------- */
async function markReplied(leadId, now = new Date()) {
  const lead = await getLead(leadId);
  if (!lead) return 'not-found';
  if (lead.replied_at) return 'already';
  const iso = now.toISOString();
  const patch = { replied_at: iso, next_step: null, next_due_at: null };
  if (!lead.sequence_stopped_at) { patch.sequence_stopped_at = iso; patch.stop_reason = 'reply'; }
  await sb.db('PATCH', `autopilot_leads?id=eq.${lead.id}`, { body: patch });
  await logEvent(lead, 'reply').catch(() => {});
  return 'stopped';
}

module.exports = {
  ACTIONS, LEAD_ACTIONS, STEPS, LATE_MS, MAX_ATTEMPTS, POD, ACTIVATION_POD, STEP_WORDS,
  enabled, activeFor, signTap, tapLink, tapLinks, stopLink, verifyTap, leadDetails, dueAt,
  fromFor, replyAddress, replyToFor, leadIdFromAddress, leadTemplates, canFollowUp,
  readControl, blockedFor, activationPassed, raise, getLead,
  openLead, sendStep, sendInstant, runDue, applyTap, requestReview, markReplied, stopByLead,
};
