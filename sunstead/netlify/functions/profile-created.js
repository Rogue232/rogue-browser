// Called by a Supabase Database Webhook on profiles INSERT (see README).
// Sends the free-account welcome. Paid welcomes are sent by the Stripe webhook.
// Also alerts the owner (hello@) about every new signup — added Dec 1, 2026,
// after Carlo's signup landed with no notification at all.
//
// Dec 13, 2026, abuse protection. Supabase's own signup address takes the site's public key, so an
// account can be made without going through the site at all. Every account that didn't come from a
// paid checkout or from the owner's own invite is scored (netlify/lib/fake-account.js). A suspect
// account gets no welcome email (a welcome sent to an address a stranger typed is how a signup form
// becomes a way to send spam), is flagged for the owner, and is otherwise left alone. The "new signup"
// notes to the studio inbox are limited too (5 an hour): past that the flags carry the news.
//
// "Made by us" is read from a marker the server leaves just before it makes an account (a paid
// checkout, or the owner's complimentary invite), or from invited_at, which only the service role
// sets. The source label in the account's own details is not trusted on its own: a stranger can type
// anything there. Until the Dec 13 migration has run the marker can't be read, and this function
// behaves exactly as it did before.
const crypto = require('crypto');
const { sendEmail, templates, OWNER } = require('../lib/email');
const gotrue = require('../lib/gotrue');
const mailer = require('../lib/mailer');
const pack = require('../lib/email-pack');
const sb = require('../lib/supabase');
const abuse = require('../lib/abuse');
const fake = require('../lib/fake-account');
const { audit } = require('../lib/audit');
const { json } = require('../lib/http');

function secretMatches(given, secret) {
  if (!given || !secret) return false;
  const a = Buffer.from(String(given), 'utf8');
  const b = Buffer.from(String(secret), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Accounts made outside checkout in the last hour, not counting this one. 0 when it can't be read.
async function recentOutsideCheckout(db, id, now) {
  try {
    const since = new Date(now - 3600000).toISOString();
    const rows = await db('GET', `profiles?select=id&created_at=gt.${encodeURIComponent(since)}&account_type=eq.free&stripe_customer_id=is.null&id=neq.${encodeURIComponent(id)}&limit=50`);
    return (rows || []).length;
  } catch (e) { return 0; }
}

exports.handler = async (event, context, deps = {}) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const secret = process.env.PROFILE_WEBHOOK_SECRET;
  if (!secretMatches(event.headers['x-webhook-secret'], secret)) return json(401, { error: 'Unauthorized' });
  let payload;
  try { payload = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Bad payload' }); }
  const r = payload.record || {};
  if (payload.type !== 'INSERT' || !r.email) return json(200, { skipped: true });
  const db = deps.db || sb.db;
  const now = deps.now || Date.now();
  const send = deps.sendEmail || sendEmail;

  const u = await (deps.adminGetUser || gotrue.adminGetUser)(r.id).catch(() => null);
  const user = (u && u.data) || {};
  const meta = user.user_metadata || {};
  const marker = await fake.madeByUs(db, r.email, now);
  const madeByUs = marker === true || !!user.invited_at;
  const cantTell = marker === null && !user.invited_at;
  // An account made by a paid checkout (a Payment Link, or an approved preview): stripe-webhook sends the client their sign-in email and the
  // owner a "new checkout" note, so nothing goes from here.
  if (['checkout', 'preview'].includes(meta.source) && (madeByUs || cantTell)) return json(200, { sent: false, checkout: true });

  const signupOpen = process.env.PORTAL_SIGNUP === 'open';
  const source = madeByUs ? 'comp' : (signupOpen && meta.source === 'signup' ? 'signup' : null);
  const verdict = cantTell
    ? { suspect: false, score: 0, reasons: [] }
    : fake.score(r, { source, signupOpen, recentCount: madeByUs ? 0 : await recentOutsideCheckout(db, r.id, now) });

  // The note to the studio inbox, at most five an hour whatever is happening.
  const note = await abuse.decide(null, 'signup.notice', { ip: null, key: 'all' }, { db, now, failOpen: true, checkBlock: false }).catch(() => ({ ok: true }));
  if (verdict.suspect) {
    await db('POST', 'risk_flags?on_conflict=kind,source_id', {
      body: { kind: 'other', source_id: `fake:${r.id}`, business_id: r.id, title: `New account to check: ${r.email}`, detail: `${verdict.reasons.join('; ')}. No welcome email was sent. Open Security to remove it or mark it as real.`.slice(0, 900) },
      prefer: 'resolution=ignore-duplicates,return=minimal',
    }).catch((e) => console.error('profile-created flag', e.message));
    await audit({ station: 'ABUSE', kind: 'account.suspect', businessId: r.id, target: r.email, outcome: 'held', detail: `score ${verdict.score}: ${verdict.reasons.join('; ')}` });
    if (note.ok) await send({ to: OWNER, subject: `New account to check: ${r.email}`, text: `An account appeared that doesn't look like a real signup.\n\nEmail: ${r.email}\nBusiness: ${r.business_name || '(none)'}\nWhy: ${verdict.reasons.join('; ')}\n\nNo welcome email was sent to that address. Remove it or mark it as real: ${(process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, '')}/portal/admin.html#/security` }).catch((e) => console.error('profile-created note', e.message));
    return json(200, { sent: false, suspect: true, notified: !!note.ok, score: verdict.score });
  }

  if (note.ok) await send({ to: OWNER, ...templates.ownerNewSignup(r) });
  if (r.account_type !== 'free' || madeByUs) return json(200, { sent: false, notified: !!note.ok });
  const sent = await mailer.send('welcomeFree', { to: r.email, fields: { first: r.owner_first_name, business_suffix: pack.businessSuffix(r.business_name) }, eventKey: `welcome:${r.id}`, businessId: r.id });
  return json(200, { sent: sent.status === 'sent' || sent.status === 'queued', status: sent.status, notified: !!note.ok });
};
