// Called by a Supabase Database Webhook on profiles INSERT (see README).
// Sends the free-account welcome. Paid welcomes are sent by the Stripe webhook.
// Also alerts the owner (hello@) about every new signup — added Dec 1, 2026,
// after Carlo's signup landed with no notification at all.
const crypto = require('crypto');
const { sendEmail, templates, OWNER } = require('../lib/email');
const gotrue = require('../lib/gotrue');
const { json } = require('../lib/http');

function secretMatches(given, secret) {
  if (!given || !secret) return false;
  const a = Buffer.from(String(given), 'utf8');
  const b = Buffer.from(String(secret), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const secret = process.env.PROFILE_WEBHOOK_SECRET;
  if (!secretMatches(event.headers['x-webhook-secret'], secret)) return json(401, { error: 'Unauthorized' });
  let payload;
  try { payload = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Bad payload' }); }
  const r = payload.record || {};
  if (payload.type !== 'INSERT' || !r.email) return json(200, { skipped: true });
  // An account made by a paid checkout: stripe-webhook sends the client their sign-in email and the
  // owner a "new checkout" note, so nothing goes from here.
  const u = await gotrue.adminGetUser(r.id).catch(() => null);
  if (u && u.data && u.data.user_metadata && u.data.user_metadata.source === 'checkout') return json(200, { sent: false, checkout: true });
  await sendEmail({ to: OWNER, ...templates.ownerNewSignup(r) });
  if (r.account_type !== 'free') return json(200, { sent: false, notified: true });
  await sendEmail({ to: r.email, ...templates.welcomeFree(r.owner_first_name || 'there', r.business_name) });
  return json(200, { sent: true, notified: true });
};
