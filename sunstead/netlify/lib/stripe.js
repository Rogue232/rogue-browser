const crypto = require('crypto');

// Verifies a Stripe webhook signature without the Stripe SDK.
// Returns the parsed event, or throws if the signature is missing, wrong, or too old.
function verifyStripeSignature(rawBody, header, secret, toleranceSeconds = 300, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) throw new Error('missing signature or secret');
  const parts = Object.fromEntries(header.split(',').map((p) => {
    const i = p.indexOf('=');
    return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
  }));
  const timestamp = Number(parts.t);
  const signatures = header.split(',').map((p) => p.trim()).filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!timestamp || signatures.length === 0) throw new Error('malformed signature header');
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) throw new Error('timestamp outside tolerance');
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  const ok = signatures.some((sig) => sig.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8')));
  if (!ok) throw new Error('signature mismatch');
  return JSON.parse(rawBody);
}

// Minimal Stripe REST call with form encoding.
async function stripeRequest(method, path, params, secretKey) {
  const headers = { Authorization: `Bearer ${secretKey}` };
  let body;
  let url = `https://api.stripe.com/v1/${path}`;
  if (params && method === 'GET') {
    url += '?' + new URLSearchParams(params).toString();
  } else if (params) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(params).toString();
  }
  const res = await fetch(url, { method, headers, body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (json && json.error && json.error.message) || `Stripe error ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return json;
}

module.exports = { verifyStripeSignature, stripeRequest };
