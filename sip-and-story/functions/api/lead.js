// Cloudflare Pages Function: POST /api/lead
// Every form on the site (newsletter, event interest, contact) posts here.
// Each submission is emailed straight to the shop owner, with a copy to the
// studio, and reply-to set to the customer so the owner can just hit reply.
//
// Configuration (Cloudflare Pages > Settings > Variables and Secrets):
//   RESEND_API_KEY   secret, required. Never commit it.
//   OWNER_EMAIL      the shop owner's inbox. Overrides leads.ownerEmail in content.json.
//   LEAD_CC_EMAIL    optional override for leads.ccEmail
//   LEAD_FROM_EMAIL  optional override for leads.fromEmail (must be a verified sender)
//   EMAIL_API_URL    optional, used by the test suite to point at a mock server
import content from '../../content.json';

const TYPES = {
  newsletter: 'Newsletter signup',
  event: 'Event interest',
  contact: 'Contact message',
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const isTodo = (v) => typeof v !== 'string' || v.trim() === '' || /^todo\b/i.test(v.trim());
const clean = (v, max) =>
  String(v ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
const oneLine = (v, max) => clean(v, max).replace(/[\r\n]+/g, ' ');
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function respond(request, status, body, redirectTo) {
  const wantsJson = (request.headers.get('accept') || '').includes('application/json');
  if (!wantsJson && redirectTo) return Response.redirect(new URL(redirectTo, request.url).toString(), 303);
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

async function readFields(request) {
  const type = request.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    const json = await request.json();
    return {
      get: (k) => (Array.isArray(json[k]) ? json[k][0] : json[k]),
      getAll: (k) => (Array.isArray(json[k]) ? json[k] : json[k] == null ? [] : [json[k]]),
    };
  }
  return request.formData();
}

export async function onRequestPost({ request, env }) {
  let fields;
  try {
    fields = await readFields(request);
  } catch {
    return respond(request, 400, { ok: false, error: 'Could not read the form.' });
  }

  // Honeypot: real people never see this field. Pretend it worked.
  if (clean(fields.get('company'), 200)) return respond(request, 200, { ok: true }, '/thanks/');

  const type = clean(fields.get('type'), 20);
  const email = oneLine(fields.get('email'), 254);
  const name = oneLine(fields.get('name'), 120);
  const message = clean(fields.get('message'), 4000);
  const page = oneLine(fields.get('page'), 200);
  const interests = fields
    .getAll('interests')
    .map((v) => oneLine(v, 60))
    .filter(Boolean)
    .slice(0, 10);

  if (!TYPES[type]) return respond(request, 400, { ok: false, error: 'Unknown form.' });
  if (!EMAIL_RE.test(email)) return respond(request, 400, { ok: false, error: 'Enter a valid email address.', field: 'email' });
  if (type !== 'newsletter' && !name) return respond(request, 400, { ok: false, error: 'Add your name.', field: 'name' });
  if (type === 'contact' && !message) return respond(request, 400, { ok: false, error: 'Add a message.', field: 'message' });

  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('lead: RESEND_API_KEY is not set, submission could not be emailed');
    return respond(request, 503, { ok: false, error: 'Email is not set up yet.' });
  }

  const leads = content.leads || {};
  const owner = [env.OWNER_EMAIL, leads.ownerEmail].find((v) => !isTodo(v) && EMAIL_RE.test(v.trim()));
  const cc = [env.LEAD_CC_EMAIL, leads.ccEmail].find((v) => !isTodo(v) && EMAIL_RE.test(v.trim()));
  const from = [env.LEAD_FROM_EMAIL, leads.fromEmail].find((v) => !isTodo(v) && EMAIL_RE.test(v.trim()));
  if (!from || (!owner && !cc)) {
    console.error('lead: no sender or no recipient configured');
    return respond(request, 503, { ok: false, error: 'Email is not set up yet.' });
  }

  const shop = content.site?.name || 'Website';
  const rows = [
    ['Form', TYPES[type]],
    ['Name', name],
    ['Email', email],
    ['Interested in', interests.join(', ')],
    ['Message', message],
    ['Sent from page', page],
    ['Received', new Date().toLocaleString('en-US', { timeZone: content.business?.timeZone || 'America/New_York', dateStyle: 'full', timeStyle: 'short' })],
  ].filter(([, v]) => v);

  const replyLine = 'You can reply to this email to reach the customer directly.';
  const ownerMissing = owner ? '' : 'Note: the owner email is not set yet, so this alert only went to the studio copy address.';
  const text = [`New ${TYPES[type].toLowerCase()} from the ${shop} website.`, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', replyLine, ownerMissing]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n')
    .trim();
  const html = `<div style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#1C1512">
<p>New ${escapeHtml(TYPES[type].toLowerCase())} from the ${escapeHtml(shop)} website.</p>
<table cellpadding="6" style="border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><th align="left" valign="top" style="border-bottom:1px solid #ddd">${escapeHtml(k)}</th><td style="border-bottom:1px solid #ddd;white-space:pre-wrap">${escapeHtml(v)}</td></tr>`)
    .join('')}</table>
<p><strong>${replyLine}</strong></p>${ownerMissing ? `<p>${ownerMissing}</p>` : ''}
</div>`;

  const payload = {
    from: `${leads.fromName || `${shop} website`} <${from.trim()}>`,
    to: [owner ? owner.trim() : cc.trim()],
    ...(owner && cc ? { cc: [cc.trim()] } : {}),
    reply_to: email,
    subject: `${owner ? '' : '[owner email not set] '}${TYPES[type]}: ${name || email} (${shop})`,
    text,
    html,
  };

  let res;
  try {
    res = await fetch(env.EMAIL_API_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error('lead: email request failed', err && err.message);
    return respond(request, 502, { ok: false, error: 'Could not send right now.' });
  }
  if (!res.ok) {
    console.error('lead: email provider answered', res.status);
    return respond(request, 502, { ok: false, error: 'Could not send right now.' });
  }
  return respond(request, 200, { ok: true }, '/thanks/');
}

// Anything that is not a POST gets a plain answer rather than a blank page.
export function onRequest() {
  return new Response('Method not allowed', { status: 405, headers: { allow: 'POST' } });
}
