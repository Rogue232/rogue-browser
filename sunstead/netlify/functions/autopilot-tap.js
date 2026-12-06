// Autopilot: the WON / LOST / JOB DONE links in an owner's lead alert (netlify/lib/autopilot.js).
//
// GET  (the link)    -> checks the signature, then shows one button: "Mark as won" (and so on).
// POST (the button)  -> checks the signature again, records the status and the time in Supabase,
//                       and shows a plain confirmation: "Marked as won — follow-ups stopped."
// The button is there because email security scanners open every link in an email. A GET that
// changed anything would let a scanner mark a lead won, or send a review request, by itself.
// A link with a forged or altered signature is refused before anything is read or written.
const autopilot = require('../lib/autopilot');

const WORD = { won: 'won', lost: 'lost', done: 'job done' };
const BUTTON = { won: 'Mark as won', lost: 'Mark as lost', done: 'Mark as job done' };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function page(statusCode, title, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
    body: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
body{margin:0;background:#faf3e3;color:#292420;font:17px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:30rem;margin:12vh auto 0;padding:0 24px}
h1{font-size:1.5rem;line-height:1.25;font-weight:600;margin:0 0 12px}
p{margin:0 0 16px;color:#4a443d}
button{font:inherit;font-weight:600;color:#fff;background:#1d7f71;border:0;border-radius:10px;padding:12px 20px;min-height:48px;cursor:pointer}
button:hover{background:#165f55}
button:focus-visible{outline:3px solid #292420;outline-offset:2px}
small{display:block;margin-top:32px;color:#6b655d;font-size:.875rem}
</style></head>
<body><main>${body}<small>Sent by Sunstead Studio for your website’s lead follow-up.</small></main></body></html>`,
  };
}

function refused(reason) {
  if (reason === 'expired') return page(410, 'Link expired', '<h1>This link has expired.</h1><p>Nothing was changed. Each link works for 180 days after the request came in.</p>');
  if (reason === 'off') return page(404, 'Not available', '<h1>This link isn’t active.</h1><p>Nothing was changed.</p>');
  return page(403, 'Link not valid', '<h1>This link isn’t valid.</h1><p>Nothing was changed. Use the link exactly as it arrived in your lead alert.</p>');
}

function formParams(event) {
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
  const p = new URLSearchParams(raw);
  return { l: p.get('l'), a: p.get('a'), e: p.get('e'), s: p.get('s') };
}

exports.handler = async (event) => {
  const method = event.httpMethod;
  if (method !== 'GET' && method !== 'POST') return page(405, 'Not allowed', '<h1>Not allowed.</h1>');
  const params = method === 'GET' ? (event.queryStringParameters || {}) : formParams(event);
  const check = autopilot.verifyTap(params);
  if (!check.ok) return refused(check.reason);
  if (!autopilot.enabled()) return refused('off');

  if (method === 'GET') {
    return page(200, BUTTON[check.action], `<h1>Mark this request as ${esc(WORD[check.action])}?</h1>
<p>${check.action === 'done' ? 'This stops the follow-ups and sends the customer one review request.' : 'This stops the automatic follow-ups to this customer.'}</p>
<form method="post" action="/.netlify/functions/autopilot-tap">
<input type="hidden" name="l" value="${esc(params.l)}"><input type="hidden" name="a" value="${esc(params.a)}">
<input type="hidden" name="e" value="${esc(params.e)}"><input type="hidden" name="s" value="${esc(params.s)}">
<button type="submit">${esc(BUTTON[check.action])}</button>
</form>`);
  }

  let r;
  try {
    r = await autopilot.applyTap(check.leadId, check.action);
  } catch (e) {
    console.error('[autopilot-tap] could not record', check.action, e.message);
    return page(503, 'Try again', '<h1>That didn’t go through.</h1><p>Nothing was changed. Go back and tap the button again in a minute.</p>');
  }
  if (!r.found) return page(404, 'Not found', '<h1>We couldn’t find that request.</h1><p>Nothing was changed.</p>');
  if (r.off) return refused('off');

  const who = r.lead && r.lead.lead_name ? ` (${esc(r.lead.lead_name)})` : '';
  if (check.action === 'won') return page(200, 'Marked as won', `<h1>Marked as won — follow-ups stopped.</h1><p>${r.already ? 'This request was already marked as won.' : `The request${who} is recorded as won.`}</p>`);
  if (check.action === 'lost') return page(200, 'Marked as lost', `<h1>Marked as lost — follow-ups stopped.</h1><p>${r.already ? 'This request was already marked as lost.' : `The request${who} is recorded as lost.`}</p>`);
  const review = {
    sent: 'The customer has been sent one review request.',
    held: 'The customer’s review request is queued and goes out shortly.',
    already: 'A review request already went to this customer, so no second one was sent.',
    'no-link': 'No review link is set up for this business yet, so no review request went out.',
    'no-email': 'There’s no email address for this customer, so no review request went out.',
    failed: 'The review request didn’t send. Tap the button again in a few minutes to retry.',
  }[r.review] || '';
  return page(200, 'Marked as job done', `<h1>Marked as job done — follow-ups stopped.</h1><p>${esc(review)}</p>`);
};
