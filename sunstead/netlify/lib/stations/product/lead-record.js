// D11.2 · lead-record. Every submission form-forward receives is stored once, per client, and classified
// once: real | test | spam | duplicate | other. Only `real` is ever counted as a lead (ORCHESTRA section 7).
// `other` is a form that isn't a quote form (form-owners `lead: false`); it needs the Dec 13 migration.
//
// It runs AFTER the alert emails have gone, with a time limit, and it never throws: recording a lead can
// never delay, block or change the instant alert to the owner (CLAUDE.md: "Existing behaviour that must
// not change"). The alert goes out exactly as it did before this station existed.
//
// Which business a form belongs to comes from the form_routes table (managed in the admin view). The
// code map in netlify/lib/form-owners.js stays the seed and fallback for alert routing.
const sb = require('../../supabase');
const { audit } = require('../../audit');

const STATION = 'D11.2';
const DAY = 86400000;
// Never stored: Netlify internals, the honeypot, and what identifies the sender's device.
const DROP = new Set(['form-name', 'bot-field', 'ip', 'user_agent', 'referrer', 'g-recaptcha-response']);
const SPAM_PHRASES = /\b(seo (services|expert|agency)|backlinks?|guest post|rank (your|you) (website|site)|first page of google|crypto|bitcoin|casino|viagra|cialis|loan offer|web ?traffic|increase your traffic|whatsapp me)\b/i;
const TEST_WORDS = /^(test|testing|test lead|test submission)$/i;
const TEST_PHRASES = /\b(this is (just )?a test|test submission|testing (the|your|our) form|ignore this test)\b/i;

function pick(data, keys) {
  for (const k of keys) {
    const v = data[k];
    if (v != null && v !== '' && typeof v !== 'object') return String(v).trim().slice(0, 2000);
  }
  return null;
}
function emailIn(text) { const m = String(text || '').match(/[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}/i); return m ? m[0] : null; }
function digits(v) { return String(v || '').replace(/\D/g, '').slice(-10); }
function hostOf(u) { return u ? String(u).replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '').toLowerCase() : null; }
function pathOf(u) {
  if (!u) return null;
  try { const x = new URL(u); return (x.hostname + x.pathname).slice(0, 300); } catch { return String(u).slice(0, 300); }
}

// The useful parts of a submission, from whatever field names the client's form uses.
function details(payload) {
  const data = payload.data || {};
  const text = Object.entries(data).filter(([k]) => !DROP.has(k)).map(([, v]) => (typeof v === 'string' ? v : '')).join('\n');
  const first = pick(data, ['first_name', 'firstname', 'first-name']);
  const last = pick(data, ['last_name', 'lastname', 'last-name']);
  return {
    name: pick(data, ['name', 'full_name', 'fullname', 'full-name', 'customer_name', 'your-name']) || [first, last].filter(Boolean).join(' ') || null,
    email: pick(data, ['email', 'email_address', 'emailAddress', 'e-mail', 'your-email']) || emailIn(text),
    phone: pick(data, ['phone', 'phone_number', 'phoneNumber', 'tel', 'telephone', 'mobile', 'cell']),
    service: pick(data, ['service', 'services', 'service_type', 'serviceType', 'need', 'job', 'job_type', 'project', 'interest']),
    message: pick(data, ['message', 'details', 'description', 'comments', 'notes', 'project_details', 'what_do_you_need', 'body']),
    sourcePage: pathOf(data.referrer) || pathOf(payload.site_url),
    fields: Object.fromEntries(Object.entries(data).filter(([k, v]) => !DROP.has(k) && v != null && typeof v !== 'object').map(([k, v]) => [k.slice(0, 60), String(v).slice(0, 2000)])),
  };
}

// One label and the reason for it. recent: this business's leads from the last 24 hours.
function classify({ payload, d, isTestTag, route, owner, recent }) {
  const data = (payload && payload.data) || {};
  if (isTestTag) return ['test', 'TEST-SWEEP probe'];
  if ((owner && owner.test) || (route && route.is_test)) return ['test', 'test business'];
  const email = (d.email || '').toLowerCase();
  if (email.endsWith('@sunsteadstudio.com')) return ['test', 'sent from a Sunstead address'];
  const ownerEmail = String((owner && owner.ownerEmail) || (route && route.alert_email) || '').toLowerCase();
  if (email && ownerEmail && email === ownerEmail) return ['test', 'sent by the business owner (self-test)'];
  if (TEST_WORDS.test(String(d.name || '').trim()) || TEST_WORDS.test(String(d.message || '').trim()) || TEST_PHRASES.test(`${d.name || ''} ${d.message || ''}`)) return ['test', 'marked as a test'];
  if (data['bot-field']) return ['spam', 'honeypot field filled'];
  const all = Object.values(d.fields).join('\n');
  const links = (all.match(/https?:\/\/|www\./gi) || []).length;
  if (links >= 3) return ['spam', `${links} links in the message`];
  if (SPAM_PHRASES.test(all)) return ['spam', 'known spam wording'];
  // A form that isn't the quote form (a job application, say): kept on the client's record, never a lead.
  if (owner && owner.lead === false) return ['other', `not a quote form${owner.label ? `: ${owner.label}` : ''}`];
  const p = digits(d.phone);
  const dup = (recent || []).find((r) => r.classification === 'real'
    && ((email && String(r.email || '').toLowerCase() === email) || (p.length === 10 && digits(r.phone) === p)));
  if (dup) return ['duplicate', 'same person within 24 hours'];
  return ['real', null];
}

async function withLimit(promise, ms) {
  let t;
  try {
    return await Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timed out after ${ms} ms`)), ms); })]);
  } finally { clearTimeout(t); }
}

// The business a form belongs to, from form_routes (by form name, then by site). null on no match.
async function findRoute(formName, siteUrl) {
  if (formName) {
    const rows = await sb.db('GET', `form_routes?select=*&active=eq.true&form_name=eq.${encodeURIComponent(formName)}&limit=1`);
    if (rows && rows[0]) return rows[0];
  }
  const host = hostOf(siteUrl);
  if (!host) return null;
  const rows = await sb.db('GET', `form_routes?select=*&active=eq.true&site_url=ilike.*${encodeURIComponent(host)}*&limit=1`);
  return rows && rows[0] ? rows[0] : null;
}

// Records one submission. Never throws; returns { stored, id, classification } or { stored: false, error }.
async function record({ payload, formName, owner, isTestTag, autopilotLeadId = null, now = new Date(), timeoutMs = 4000, route: knownRoute }) {
  const started = Date.now();
  try {
    const left = () => Math.max(500, timeoutMs - (Date.now() - started));
    const route = knownRoute !== undefined ? knownRoute : await withLimit(findRoute(formName, payload.site_url), left()).catch(() => null);
    const d = details(payload);
    const businessId = (route && route.business_id) || null;
    let recent = [];
    if (businessId && !isTestTag) {
      const since = new Date(now.getTime() - DAY).toISOString();
      recent = await withLimit(sb.db('GET', `leads?select=email,phone,classification&business_id=eq.${businessId}&received_at=gte.${encodeURIComponent(since)}&limit=200`), left()).catch(() => []);
    }
    const [classification, reason] = classify({ payload, d, isTestTag, route, owner, recent });
    const submissionId = payload.id || payload.submission_id || (payload.data && payload.data.submission_id) || null;
    const row = {
      received_at: payload.created_at || now.toISOString(),
      business_id: businessId,
      form_name: formName || null,
      business_key: owner ? owner.formName : null,
      submission_id: submissionId ? String(submissionId).slice(0, 120) : null,
      contact_name: d.name, email: d.email, phone: d.phone, service: d.service, message: d.message,
      source_page: d.sourcePage, site_url: payload.site_url ? String(payload.site_url).slice(0, 300) : null,
      fields: d.fields, classification, class_reason: reason, autopilot_lead_id: autopilotLeadId,
    };
    const rows = await withLimit(sb.db('POST', 'leads', { body: row, prefer: 'resolution=ignore-duplicates,return=representation' }), left());
    const id = rows && rows[0] ? rows[0].id : null;
    // The form's consent line ("By submitting, you agree <business> may contact you…"), once the admin
    // view marks it live on this form: one consent record per lead, the line word for word. The
    // sender's IP and browser are not stored here, as for the lead itself.
    if (id && route && route.consent_line && classification !== 'spam') {
      await withLimit(require('../../consent').record({
        surface: 'form', businessId, email: d.email, text: route.consent_line, versions: {}, sourceRef: `lead:${id}`, at: row.received_at,
      }), left()).catch((e) => console.error('[lead-record] consent', e.message));
    }
    await audit({ station: STATION, kind: 'lead.recorded', item: id, businessId, target: formName || hostOf(payload.site_url), outcome: 'done', payload: row, detail: `${classification}${reason ? `: ${reason}` : ''}${businessId ? '' : ' (no business route yet)'}` }, { timeoutMs: 1500 });
    return { stored: true, id, classification, businessId };
  } catch (e) {
    console.error('[lead-record] not stored for form', formName, e.message);
    await audit({ station: STATION, kind: 'lead.recorded', target: formName, outcome: 'failed', detail: e.message }, { timeoutMs: 1500 });
    return { stored: false, error: e.message };
  }
}

module.exports = { record, classify, details, findRoute, STATION };
