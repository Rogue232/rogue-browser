// Instant form forwarding for client sites (build order #1, Dec 2, 2026 audit).
//
// Client sites are static Netlify sites using Netlify Forms. Their per-recipient
// email alerts proved unreliable (confirmation emails never clicked), so instead
// each client site's form gets a Netlify "HTTP POST" form notification pointing
// HERE, and this function forwards the submission by email the moment it lands.
// It runs as code on a webhook — never as an agent remembering to check a dashboard.
//
// Payload: Netlify Forms outgoing webhook JSON — { form_name, site_url,
// created_at, data: { ...fields }, ordered_human_fields: [...] }.
//
// Routing: netlify/lib/form-owners.js maps form name (or site domain) -> owner.
//   - Known form   -> owner email + a copy to hello@.
//   - A form not in form-owners.js but routed in the admin view (form_routes, with an alert address)
//                     -> that address + a copy to hello@, the same two emails as a known form.
//   - A known business with no alert address on file yet (Lincoln, Dec 13, 2026) -> the address saved
//                     in the admin view when there is one; until then hello@ only, marked not forwarded.
//   - Sunstead's own form (sunstead-inquiry) -> one email to hello@, reply-to the person who wrote.
//   - A client-kit client (a row from clients.generated.json): live -> the owner's alert addresses + a
//                     copy to hello@, subject "New quote request: <service> - <name>". A preview or a
//                     sample -> hello@ only, stored as a test, never counted.
//   - Unknown form -> hello@ only, flagged unconfigured. Never dropped silently.
//
// The standard for every alert (owner, Dec 13, 2026): at once to the owner's email, from the alerts
// address, reply-to the customer, a copy to hello@, and the line "You can reply to this email to
// reach the customer directly." The customer's address is the form's email field or, where the form
// has one "contact" box (Carone), the email typed into it. No email left: the reply goes to hello@
// and the alert says a reply won't reach the customer, instead of promising it will.
//   - TEST-SWEEP   -> submissions whose field values contain the tag TEST-SWEEP
//                     are the scheduled form-health probes. They go to hello@
//                     ONLY (never the owner) and are logged distinctly, so the
//                     Sweep can verify the whole form path works without
//                     spamming the client. See ops/form-forward-design.md.
//
// Lead storage (D11.2, Dec 7, 2026): after the alerts have gone, every submission is stored once on
// the client's record and classified (real / test / spam / duplicate) by
// netlify/lib/stations/product/lead-record.js. It runs with a time limit, never throws, and never
// changes the alerts or this function's response.
//
// Shared secret: if FORM_FORWARD_SECRET is set in the Netlify env, the caller
// must present it as the `x-forward-secret` header or the `?key=` query param.
// Netlify form-notification webhooks cannot set custom headers, so the wired
// URL carries it as ?key= — the header route exists for manual/curl tests.
// If the env var is unset the endpoint is open (local/dev only — always set
// it in production; the deploy-day checklist in the design note says so).
const crypto = require('crypto');
const { sendEmail, templates, OWNER } = require('../lib/email');
const { json, parseBody } = require('../lib/http');
const { findOwner } = require('../lib/form-owners');
const kit = require('../lib/kit-clients');
const autopilot = require('../lib/autopilot');
const leadRecord = require('../lib/stations/product/lead-record');
const spam = require('../lib/spam-score');
const abuse = require('../lib/abuse');
const sb = require('../lib/supabase');

const TEST_TAG = 'TEST-SWEEP';

function secretMatches(given, secret) {
  if (!given || !secret) return false;
  const a = Buffer.from(String(given), 'utf8');
  const b = Buffer.from(String(secret), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function secretOk(event) {
  const secret = process.env.FORM_FORWARD_SECRET;
  if (!secret) return true;
  const given = (event.headers && event.headers['x-forward-secret'])
    || (event.queryStringParameters && event.queryStringParameters.key);
  return secretMatches(given, secret);
}

// [label, value] pairs, preferring Netlify's ordered human fields (nice titles,
// submission order); falls back to the raw data object.
function fieldPairs(payload) {
  const pairs = [];
  const push = (label, value) => {
    if (value == null || value === '' || typeof value === 'object') return;
    pairs.push([String(label || 'Field'), String(value)]);
  };
  if (Array.isArray(payload.ordered_human_fields)) {
    for (const f of payload.ordered_human_fields) push(f && (f.title || f.name), f && f.value);
  }
  if (!pairs.length) {
    for (const [k, v] of Object.entries(payload.data || {})) {
      if (k === 'form-name' || k === 'bot-field') continue; // Netlify internals / honeypot
      push(k.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()), v);
    }
  }
  return pairs;
}

const renderFields = (pairs) => pairs.map(([k, v]) => `${k}: ${v.replace(/\n/g, '\n  ')}`).join('\n');

function hasTestTag(payload, pairs) {
  const hay = pairs.map(([, v]) => v).join('\n');
  return hay.toUpperCase().includes(TEST_TAG);
}

function submitterField(payload, keys) {
  const data = payload.data || {};
  for (const k of keys) if (data[k]) return String(data[k]);
  return null;
}

// The customer's email address, for reply-to. A named email field first, then a "contact" box, then
// the first address typed anywhere else. One plain address only: nothing with spaces, commas, angle
// brackets or a line break ever becomes a header.
const EMAIL_KEYS = ['email', 'email_address', 'emailAddress', 'e-mail', 'your-email', 'contact', 'contact_info'];
const INTERNAL = new Set(['form-name', 'bot-field', 'ip', 'user_agent', 'referrer', 'g-recaptcha-response']);
const ADDRESS = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24}/;
function addressIn(value) {
  if (typeof value !== 'string' || value.length > 2000) return null;
  const m = value.match(ADDRESS);
  return m && m[0].length <= 254 ? m[0] : null;
}
function submitterEmail(payload) {
  const data = payload.data || {};
  for (const k of EMAIL_KEYS) { const hit = addressIn(data[k]); if (hit) return hit; }
  for (const [k, v] of Object.entries(data)) {
    if (INTERNAL.has(k) || EMAIL_KEYS.includes(k)) continue;
    const hit = addressIn(v);
    if (hit) return hit;
  }
  return null;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!secretOk(event)) return json(401, { error: 'Unauthorized' });

  const payload = parseBody(event);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || !payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    return json(400, { error: 'Bad payload' });
  }

  const formName = payload.form_name || payload.data['form-name'] || null;
  let owner = findOwner(formName, payload.site_url);
  // Not in the code map, or in it with no alert address yet: a route saved in the admin view can name
  // the address. Looked up with a short time limit; any problem leaves the alert going to hello@ only.
  let route;
  // A client-kit preview never reaches an owner, whatever is saved in the admin view.
  if ((!owner || !owner.ownerEmail) && !(owner && owner.preview)) {
    route = await Promise.race([
      leadRecord.findRoute(formName, payload.site_url).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (route && route.alert_email) {
      owner = owner
        ? { ...owner, ownerEmail: route.alert_email }
        : { formName: route.form_name, business: route.business_name || route.form_name, ownerEmail: route.alert_email, test: !!route.is_test };
    }
  }
  const pairs = fieldPairs(payload);
  // A form that isn't the quote form says which one it is, above the customer's answers.
  if (owner && owner.label) pairs.unshift(['Form', owner.label]);
  const fieldLines = renderFields(pairs) || '(no fields submitted)';
  const isTest = hasTestTag(payload, pairs);
  const business = owner ? owner.business : null;
  const to = owner && owner.ownerEmail ? owner.ownerEmail : null;
  const house = !!(owner && owner.house);
  // Client-kit clients: the alert's subject names the service and the customer.
  const kitSubject = owner && owner.kit
    ? kit.alertSubject({ service: kit.serviceOf(payload.data), name: submitterField(payload, ['name', 'full_name', 'fullname', 'customer_name']) })
    : null;

  const sends = [];
  let lead = null;
  let heldKind = null;
  if (isTest) {
    console.log(`[form-forward] ${TEST_TAG} probe received — form "${formName}" (${business || 'unknown'}); routing to ${OWNER} only`);
    if (kitSubject) {
      // A client-kit probe is the owner's alert itself (same subject, same text, reply-to the person
      // who filled the form), sent to the studio inbox only, so one probe proves the whole email.
      const email = submitterEmail(payload);
      const alert = templates.formLeadOwner(null, fieldLines, email ? {} : { noReply: true });
      sends.push(sendEmail({
        to: OWNER,
        from: alert.from,
        subject: `[${TEST_TAG}] ${kitSubject}`,
        text: `${TEST_TAG} probe for ${business} (form "${formName}"). Sent to the studio inbox only: not to the owner, and not counted as a lead. Below is the alert as the owner gets it.\n\n${alert.text}`,
        replyTo: email || OWNER,
      }));
    } else sends.push(sendEmail({ to: OWNER, ...templates.formLeadCopy({ business, formName, fieldLines, test: true }) }));
  } else {
    const email = submitterEmail(payload);
    // Two guards in front of the owner's inbox (Dec 13, 2026). Neither ever loses a submission: it is
    // stored either way, and the studio inbox is told.
    //   1. Certain spam (the hidden field filled in, three or more links, wording no customer uses, or
    //      several softer signs together: netlify/lib/spam-score.js) is not sent to the owner.
    //   2. A flood: more than 30 alerts an hour or 100 a day on one form, or 5 an hour from one sender,
    //      pauses the alerts for that form or sender (the studio's copies too). If the counts can't
    //      be read, alerts go.
    const verdict = spam.score(payload.data);
    const counted = (bucket, who) => Promise.race([
      abuse.decide(null, bucket, { ip: null, key: formName || business || 'unknown', ...who }, { db: sb.db, failOpen: true, checkBlock: false }).catch(() => ({ ok: true })),
      new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 2000)),
    ]);
    let held = null;
    if (verdict.spam) {
      // The studio is told about held spam at most ten times an hour per form.
      held = { kind: 'spam', why: verdict.reason, tell: (await counted('form.spam_note', {})).ok };
    } else {
      const sender = email || (typeof payload.data.ip === 'string' ? payload.data.ip : null);
      const d = await counted('form.alert', { sender });
      if (!d.ok) held = { kind: 'flood', why: `more than ${d.rule.max} in ${abuse.windowWords(d.rule.windowMs)} from ${d.rule.what}`, tell: d.firstRefusal };
    }
    if (held) {
      heldKind = held.kind;
      if (held.tell) sends.push(sendEmail({ to: OWNER, ...templates.formLeadCopy({ business, formName, fieldLines, held: held.kind, why: held.why }) }));
      console.log(`[form-forward] held (${held.kind}) on form "${formName}": ${held.why}`);
    } else if (to) {
      const name = submitterField(payload, ['name', 'full_name', 'fullname', 'customer_name']);
      // Autopilot businesses only (off for every real client today): record the lead first so the
      // alert can carry its signed Won / Lost / Job done links. Returns null when off or on any problem,
      // and then the alert below is the plain one.
      lead = house ? null : await autopilot.openLead({ owner, data: payload.data });
      const opts = { ...(lead ? { links: autopilot.tapLinks(lead.id) } : {}), ...(email ? {} : { noReply: true }) };
      sends.push(sendEmail({
        to,
        ...templates.formLeadOwner(name, fieldLines, opts),
        ...(kitSubject ? { subject: kitSubject } : {}),
        // Reply-to is the customer. With no address from them, a reply comes to the studio inbox
        // rather than to an alerts address nobody reads.
        replyTo: email || OWNER,
      }));
    }
    // Sunstead's own form: the alert above already went to this inbox, so there is no second copy.
    if (!house && !held) {
      const why = owner && owner.preview ? `${business} is a preview (its client.json says so), so requests come here only. Nothing is counted as a lead`
        : owner && !to ? `no alert address is on file for ${business}. Save one in Owner view → ${business} → Lead form routes` : null;
      sends.push(sendEmail({ to: OWNER, ...templates.formLeadCopy({ business, formName, fieldLines, known: !!to, why, noReply: !email }), ...(email ? { replyTo: email } : {}) }));
    }
  }

  const results = await Promise.allSettled(sends);
  // The lead's instant reply goes out after the alerts. Its result never changes this response: the
  // alert is what form-forward answers for, and the scheduled run retries a reply that didn't go.
  if (lead) await autopilot.sendInstant(lead, owner);
  // D11.2: store and classify the submission on the client's record. After the alerts, time-limited,
  // never throws, never changes the response.
  // Sunstead's own enquiries are not a client's leads: Netlify Forms and the inbox are their record.
  if (!house) await leadRecord.record({ payload, formName, owner, isTestTag: isTest, autopilotLeadId: lead ? lead.id : null, route });
  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length) {
    console.error(`[form-forward] ${failed.length} send(s) failed for form "${formName}":`, failed.map((f) => String(f.reason)));
    return json(500, { error: 'Forward failed', form: formName });
  }
  console.log(`[form-forward] forwarded form "${formName}" (${business || 'unknown'}) — ${sends.length} email(s) sent${isTest ? ' [TEST-SWEEP]' : ''}`);
  return json(200, { forwarded: true, form: formName, test: isTest, ownerNotified: !!to && !isTest && !heldKind, ...(heldKind ? { held: heldKind } : {}) });
};
