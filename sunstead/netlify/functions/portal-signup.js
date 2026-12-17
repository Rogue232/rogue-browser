// Portal signup (closed by default since Dec 12, 2026; see the handler). The browser sends the form here instead of straight to Supabase Auth so that the
// consent record is written by the server: which Terms and Privacy versions, the checkbox wording word
// for word, the time, the IP address and the browser. Signup is refused without the Terms checkbox.
// The optional portfolio checkbox is recorded the same way.
//
// Supabase still sends its own confirmation email, exactly as before. An email that already has an
// account gets the same answer the portal always gave ("there's already an account"), and no record.
const gotrue = require('../lib/gotrue');
const consent = require('../lib/consent');
const agreements = require('../lib/agreements');
const guard = require('../lib/auth-guard');
const { audit } = require('../lib/audit');
const { CONSENT_TEXT, current } = require('../lib/legal');
const { json, parseBody } = require('../lib/http');
const abuse = require('../lib/abuse');
const sb = require('../lib/supabase');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

function siteUrl() { return String(process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, ''); }

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  // Payment is the signup (Dec 12, 2026): accounts are made by the Stripe webhook after a checkout.
  // Public password signup is closed unless PORTAL_SIGNUP=open is set in Netlify.
  if (process.env.PORTAL_SIGNUP !== 'open') return json(410, { error: 'signup_closed', message: 'Your account is created when you pay for your build.' });
  const b = parseBody(event);
  if (!b) return json(400, { error: 'Bad request' });

  const f = {
    email: clip(b.email, 320).toLowerCase(),
    password: String(b.password || ''),
    business: clip(b.business_name, 200),
    first: clip(b.owner_first_name, 100),
    phone: clip(b.phone, 40),
    domain: clip(b.domain, 200) || 'none yet',
    plan: clip(b.plan, 40),
  };
  const missing = [];
  if (!f.business) missing.push('business_name');
  if (!f.first) missing.push('owner_first_name');
  if (!EMAIL.test(f.email)) missing.push('email');
  if (f.password.length < 8) missing.push('password');
  if (missing.length) return json(400, { error: 'missing', fields: missing });
  if (b.agree_terms !== true) return json(400, { error: 'terms_required', message: 'Agree to the Terms of Service and Privacy Policy to create your account.' });
  const portfolioOk = b.portfolio_ok === true;

  // Only reached while the owner has public signup open. The hidden field no person fills in: a bot
  // gets the usual "check your email" answer and no account is made. Then the block list and the
  // limits (netlify/lib/abuse.js: 3 an hour and 10 a day per connection, 3 a day per address). If the
  // limits can't be read, no account is made.
  if (b.website) return json(200, { ok: true, confirm: true, session: null, consent: true });
  const stop = await abuse.gate(event, 'auth.signup', { email: f.email }, { db: sb.db });
  if (stop) return stop;

  const r = await gotrue.signUp({
    email: f.email, password: f.password, redirectTo: `${siteUrl()}/portal/dashboard.html`,
    data: { business_name: f.business, owner_first_name: f.first, phone: f.phone, domain: f.domain, plan: f.plan, source: 'signup' },
  });
  if (r.error) {
    if (/already/i.test(r.error)) return json(409, { error: 'exists' });
    if (/password/i.test(r.error)) return json(400, { error: 'weak_password' });
    if (r.status === 429) return json(429, { error: 'rate_limited' });
    console.error('portal-signup', r.status, r.error);
    return json(502, { error: 'signup_failed' });
  }

  // Confirmations on: GoTrue answers with the user. Off: with { user, session }.
  const user = (r.data && (r.data.user || (r.data.id ? r.data : null))) || null;
  const session = r.data && r.data.access_token ? r.data : (r.data && r.data.session) || null;
  if (!user || (Array.isArray(user.identities) && user.identities.length === 0)) return json(409, { error: 'exists' });

  const versions = current();
  try {
    await consent.record({
      surface: 'signup', businessId: user.id, userId: user.id, email: f.email, text: CONSENT_TEXT.signup, versions,
      portfolioOk, ip: guard.clientIp(event), userAgent: guard.userAgent(event), sourceRef: `user:${user.id}`,
    });
    if (portfolioOk) {
      await consent.record({
        surface: 'signup', businessId: user.id, userId: user.id, email: f.email, text: CONSENT_TEXT.portfolio, versions: {},
        portfolioOk, ip: guard.clientIp(event), userAgent: guard.userAgent(event), sourceRef: `portfolio:${user.id}`,
      });
    }
    await agreements.accepted({
      clientId: user.id, userId: user.id, email: f.email, method: 'portal', versions, detail: CONSENT_TEXT.signup,
      ip: guard.clientIp(event), userAgent: guard.userAgent(event), sourceRef: `user:${user.id}`,
    });
    await consent.markAccepted(user.id, versions, { portfolioOk });
  } catch (e) {
    // The account exists; without its consent record it would be asked to accept at first sign-in
    // (the re-accept banner), so nothing is lost. The owner sees it in the audit log.
    console.error('portal-signup consent', e.message);
    await audit({ station: 'CONSENT', kind: 'consent.signup', outcome: 'failed', businessId: user.id, actor: user.id, detail: e.message });
    return json(200, { ok: true, confirm: !session, session: session ? pick(session) : null, consent: false });
  }
  await audit({ station: 'CONSENT', kind: 'consent.signup', outcome: 'done', businessId: user.id, actor: user.id, detail: `Terms ${versions.terms}, Privacy ${versions.privacy}${portfolioOk ? ', portfolio yes' : ''}` });
  return json(200, { ok: true, confirm: !session, session: session ? pick(session) : null, consent: true });
};

function pick(s) {
  return { access_token: s.access_token, refresh_token: s.refresh_token, expires_in: s.expires_in, expires_at: s.expires_at, token_type: s.token_type };
}
