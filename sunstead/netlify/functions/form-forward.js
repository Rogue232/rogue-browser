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
//   - Unknown form -> hello@ only, flagged unconfigured. Never dropped silently.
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
const autopilot = require('../lib/autopilot');
const leadRecord = require('../lib/stations/product/lead-record');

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
  // Not in the code map: a route added in the admin view can name the alert address. Looked up with a
  // short time limit; any problem leaves the form unrouted, exactly as before (hello@ only).
  let route;
  if (!owner) {
    route = await Promise.race([
      leadRecord.findRoute(formName, payload.site_url).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (route && route.alert_email) owner = { formName: route.form_name, business: route.business_name || route.form_name, ownerEmail: route.alert_email, test: !!route.is_test };
  }
  const pairs = fieldPairs(payload);
  const fieldLines = renderFields(pairs) || '(no fields submitted)';
  const isTest = hasTestTag(payload, pairs);
  const business = owner ? owner.business : null;

  const sends = [];
  let lead = null;
  if (isTest) {
    console.log(`[form-forward] ${TEST_TAG} probe received — form "${formName}" (${business || 'unknown'}); routing to ${OWNER} only`);
    sends.push(sendEmail({ to: OWNER, ...templates.formLeadCopy({ business, formName, fieldLines, test: true }) }));
  } else {
    if (owner) {
      const name = submitterField(payload, ['name', 'full_name', 'fullname', 'customer_name']);
      const email = submitterField(payload, ['email', 'email_address', 'emailAddress']);
      // Autopilot businesses only (off for every real client today): record the lead first so the
      // alert can carry its signed Won / Lost / Job done links. Returns null when off or on any problem,
      // and then the alert below is the plain one.
      lead = await autopilot.openLead({ owner, data: payload.data });
      sends.push(sendEmail({
        to: owner.ownerEmail,
        ...templates.formLeadOwner(name, fieldLines, lead ? { links: autopilot.tapLinks(lead.id) } : undefined),
        ...(email ? { replyTo: email } : {}),
      }));
    }
    sends.push(sendEmail({ to: OWNER, ...templates.formLeadCopy({ business, formName, fieldLines, known: !!owner }) }));
  }

  const results = await Promise.allSettled(sends);
  // The lead's instant reply goes out after the alerts. Its result never changes this response: the
  // alert is what form-forward answers for, and the scheduled run retries a reply that didn't go.
  if (lead) await autopilot.sendInstant(lead, owner);
  // D11.2: store and classify the submission on the client's record. After the alerts, time-limited,
  // never throws, never changes the response.
  await leadRecord.record({ payload, formName, owner, isTestTag: isTest, autopilotLeadId: lead ? lead.id : null, route });
  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length) {
    console.error(`[form-forward] ${failed.length} send(s) failed for form "${formName}":`, failed.map((f) => String(f.reason)));
    return json(500, { error: 'Forward failed', form: formName });
  }
  console.log(`[form-forward] forwarded form "${formName}" (${business || 'unknown'}) — ${sends.length} email(s) sent${isTest ? ' [TEST-SWEEP]' : ''}`);
  return json(200, { forwarded: true, form: formName, test: isTest, ownerNotified: !!owner && !isTest });
};
