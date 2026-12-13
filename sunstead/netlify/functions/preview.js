// The preview bar's server side. Public: the link's token is the only key.
//
//   GET  /.netlify/functions/preview?p=<token>              what the bar shows (never the client's address)
//   POST /.netlify/functions/preview { p, action: 'approve' }  -> { url }: one Stripe checkout, address prefilled
//   POST /.netlify/functions/preview { p, action: 'changes', message } -> a note to the studio inbox, reply-to the client
//
// The preview is free: nothing here charges anything. Approving only opens Stripe's checkout; the
// charge happens there, after Stripe's own Terms box. The bar runs on the preview's own address, so
// these answers carry open CORS headers (there are no cookies and nothing to steal without the token).
// Limits (netlify/lib/rate-limit.js): looking 300 an hour per connection; approving 10 an hour per
// link and 20 per connection; change requests 5 an hour and 15 a day per link, 10 an hour per connection.
const sb = require('../lib/supabase');
const previews = require('../lib/previews');
const checkout = require('../lib/checkout');
const rate = require('../lib/rate-limit');
const guard = require('../lib/auth-guard');
const mail = require('../lib/email');
const { audit } = require('../lib/audit');
const { parseBody } = require('../lib/http');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (statusCode, body, extra = {}) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS, ...extra },
  body: JSON.stringify(body),
});
const help = () => `Write to ${mail.OWNER} and we'll sort it out.`;
const site = () => (process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, '');
const enc = encodeURIComponent;

async function load(db, token) {
  if (!previews.TOKEN.test(String(token || ''))) return null;
  const rows = await db('GET', `previews?select=*&token=eq.${enc(token)}&limit=1`);
  return (rows && rows[0]) || null;
}

function tooMany(r) {
  return json(429, { error: `That's a lot of requests from ${r.rule.what}. Try again in ${rate.waitText(r.retryAfterSec)}.` }, { 'Retry-After': String(r.retryAfterSec) });
}

async function approve(p, event, deps) {
  const { db, now } = deps;
  if (p.status === 'paid') return json(409, { error: 'This preview is already approved and paid. Check your inbox for your sign-in link.' });
  if (!previews.OPEN.includes(p.status)) return json(410, { error: `This preview is closed. ${help()}` });
  const ip = guard.clientIp(event);
  const lim = await rate.check(db, 'preview.approve', [rate.byKey(`tok:${p.id}`, 10, rate.HOUR), rate.byIp(ip, 20, rate.HOUR)], { now, failOpen: true });
  if (!lim.ok) return tooMany(lim);
  let session;
  try {
    session = await deps.createSession(p, { site: site(), now });
  } catch (e) {
    console.error('preview approve', e.code || '', e.message);
    await audit({ station: 'PREVIEW', kind: 'preview.checkout_failed', outcome: 'failed', item: p.id, businessId: p.business_id, detail: e.message });
    await deps.sendEmail({ to: mail.OWNER, ...mail.templates.ownerPreviewCheckoutFailed(p, e.message) }).catch(() => {});
    return json(e.code === 'not_configured' ? 503 : 502, { error: `Checkout couldn't be opened, and nothing was charged. ${help()}` });
  }
  const at = new Date(now).toISOString();
  await db('PATCH', `previews?id=eq.${enc(p.id)}`, {
    body: { status: 'approved', approved_at: at, approved_ip: ip, approved_ua: guard.userAgent(event), stripe_session_id: session.id, updated_at: at },
    prefer: 'return=minimal',
  }).catch((e) => console.error('preview approve save', e.message));
  await audit({ station: 'PREVIEW', kind: 'preview.approved', outcome: 'done', item: p.id, businessId: p.business_id, detail: `Checkout opened for ${previews.quote(p).bundle}` });
  return json(200, { url: session.url });
}

async function changes(p, body, event, deps) {
  const { db, now } = deps;
  if (p.status === 'paid') return json(409, { error: 'This preview is already approved and paid. Ask for changes from your dashboard, or reply to any of our messages.' });
  if (!previews.OPEN.includes(p.status)) return json(410, { error: `This preview is closed. ${help()}` });
  const message = String(body.message == null ? '' : body.message).replace(/\r\n/g, '\n').trim();
  if (message.length < 10) return json(422, { error: 'Tell us what to change, in a sentence or two.', fields: { message: 'Add a little more detail' } });
  if (message.length > 2000) return json(422, { error: 'That\'s longer than 2,000 characters. Shorten it, or send the rest in a reply to us.', fields: { message: 'Too long' } });
  // The hidden field a person never sees. A filled one gets the same answer and sends nothing.
  if (String(body.website || '').trim()) return json(200, { ok: true });
  const ip = guard.clientIp(event);
  const lim = await rate.check(db, 'preview.changes', [
    rate.byKey(`tok:${p.id}`, 5, rate.HOUR), rate.byKey(`tok:${p.id}`, 15, rate.DAY), rate.byIp(ip, 10, rate.HOUR),
  ], { now });
  if (!lim.ok) return tooMany(lim);
  await deps.sendEmail({ to: mail.OWNER, ...mail.templates.ownerPreviewChanges(p, message) });
  const at = new Date(now).toISOString();
  await db('PATCH', `previews?id=eq.${enc(p.id)}`, {
    body: { status: 'changes_requested', feedback_count: (p.feedback_count || 0) + 1, last_feedback_at: at, updated_at: at },
    prefer: 'return=minimal',
  }).catch((e) => console.error('preview changes save', e.message));
  await audit({ station: 'PREVIEW', kind: 'preview.changes_requested', outcome: 'done', item: p.id, businessId: p.business_id, payload: { message }, detail: message.slice(0, 480) });
  return json(200, { ok: true });
}

async function run(event, deps) {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  const { db, now } = deps;
  const ip = guard.clientIp(event);
  if (await rate.blocked(db, ip)) return json(403, { error: `Requests from this connection are blocked. ${help()}` });
  try {
    if (event.httpMethod === 'GET') {
      const lim = await rate.check(db, 'preview.view', [rate.byIp(ip, 300, rate.HOUR)], { now, failOpen: true });
      if (!lim.ok) return tooMany(lim);
      const p = await load(db, (event.queryStringParameters || {}).p);
      if (!p || p.status === 'withdrawn') return json(404, { error: 'This preview link isn\'t active.' });
      return json(200, previews.publicView(p));
    }
    if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
    const body = parseBody(event);
    if (!body) return json(400, { error: 'Something went wrong. Please try again.' });
    const p = await load(db, body.p);
    if (!p || p.status === 'withdrawn') return json(404, { error: 'This preview link isn\'t active.' });
    if (body.action === 'approve') return await approve(p, event, deps);
    if (body.action === 'changes') return await changes(p, body, event, deps);
    return json(422, { error: 'Unknown action.' });
  } catch (e) {
    console.error('preview', e.message);
    return json(502, { error: `That didn't go through. Please try again in a moment. ${help()}` });
  }
}

exports.handler = (event) => run(event, { db: sb.db, now: Date.now(), sendEmail: mail.sendEmail, createSession: checkout.createSession });
exports.run = run;
