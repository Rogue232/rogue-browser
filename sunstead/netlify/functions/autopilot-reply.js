// Autopilot: a lead replied, so their follow-ups stop.
//
// Lead emails carry two reply-to addresses: the owner's, and reply+<lead id>@<AUTOPILOT_REPLY_DOMAIN>.
// A reply reaches the owner as normal; the copy to the second address arrives at Resend's inbound
// email, which posts it here (event "email.received"). This marks the lead replied and ends the
// sequence. Nothing else about the email is stored.
//
// Signed: Resend signs webhooks with Svix. The secret is AUTOPILOT_INBOUND_SECRET (whsec_...), from
// the webhook's page in Resend. Unsigned or wrongly signed posts are refused.
const crypto = require('crypto');
const autopilot = require('../lib/autopilot');
const { json } = require('../lib/http');

// Svix scheme: base64 HMAC-SHA256 of "<svix-id>.<svix-timestamp>.<raw body>" with the base64 key
// after "whsec_"; the header lists one or more "v1,<signature>" separated by spaces.
function verifySvix(raw, headers, secret, nowSec = Math.floor(Date.now() / 1000), tolerance = 300) {
  if (!secret || !headers) return false;
  const lower = {};
  for (const [k, v] of Object.entries(headers)) lower[String(k).toLowerCase()] = v;
  const id = lower['svix-id'], ts = lower['svix-timestamp'], sig = lower['svix-signature'];
  if (!id || !ts || !sig) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > tolerance) return false;
  let key;
  try { key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64'); } catch { return false; }
  if (!key.length) return false;
  const want = crypto.createHmac('sha256', key).update(`${id}.${ts}.${raw}`, 'utf8').digest('base64');
  return String(sig).split(' ').some((part) => {
    const s = part.startsWith('v1,') ? part.slice(3) : '';
    return s.length === want.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want));
  });
}

function addresses(data) {
  const out = [];
  for (const field of ['to', 'cc']) {
    const v = data && data[field];
    for (const item of Array.isArray(v) ? v : v ? [v] : []) out.push(typeof item === 'string' ? item : (item && (item.email || item.address)) || '');
  }
  return out;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
  if (!verifySvix(raw, event.headers || {}, process.env.AUTOPILOT_INBOUND_SECRET)) return json(401, { error: 'Unauthorized' });
  if (!autopilot.enabled()) return json(200, { received: true, off: true });

  let body;
  try { body = JSON.parse(raw); } catch { return json(400, { error: 'Bad payload' }); }
  if (!body || body.type !== 'email.received') return json(200, { received: true, ignored: body && body.type });

  const ids = [...new Set(addresses(body.data).map(autopilot.leadIdFromAddress).filter(Boolean))];
  const results = {};
  for (const id of ids) {
    try { results[id] = await autopilot.markReplied(id); } catch (e) {
      console.error('[autopilot-reply] could not record a reply', e.message);
      return json(500, { error: 'Try again' }); // Resend retries
    }
  }
  return json(200, { received: true, leads: Object.keys(results).length, results });
};

exports._verifySvix = verifySvix;
