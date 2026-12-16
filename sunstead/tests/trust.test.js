// Trust build (Dec 12, 2026): consent records, sign-in cooldowns, two-step sign-in and backup codes,
// step-up, export, deletion, retention, the admin requirement, and the Terms/Privacy text.
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeFakeDb } = require('./helpers/fake-db');

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'service';

const sb = require('../netlify/lib/supabase');
const legal = require('../netlify/lib/legal');
const { LEGAL, CONSENT_TEXT } = legal;
const guard = require('../netlify/lib/auth-guard');
const mfa = require('../netlify/lib/mfa');
const accountData = require('../netlify/lib/account-data');

const fake = makeFakeDb();
const realDb = sb.db, realProfile = sb.getProfile, realFetch = global.fetch;
sb.db = fake.db;
sb.getProfile = async (id) => fake.rows('profiles').find((p) => p.id === id) || null;
process.on('exit', () => { sb.db = realDb; sb.getProfile = realProfile; global.fetch = realFetch; });

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const ADM = '33333333-3333-4333-8333-333333333333';
const T0 = Date.parse('2026-12-12T15:00:00Z');
const ev = (body, { method = 'POST', token = 'tok', ip = '203.0.113.9', q } = {}) => ({
  httpMethod: method, body: body ? JSON.stringify(body) : undefined, queryStringParameters: q,
  headers: { authorization: `Bearer ${token}`, 'x-nf-client-connection-ip': ip, 'user-agent': 'TestBrowser/1.0' },
});
const parse = (r) => JSON.parse(r.body);
function seed() {
  fake.reset();
  fake.rows('profiles').push(
    { id: A, email: 'owner-a@example.test', business_name: 'Alpha Plumbing', is_admin: false, stripe_subscription_id: 'sub_a', plan_status: 'active' },
    { id: B, email: 'owner-b@example.test', business_name: 'Bravo Roofing', is_admin: false },
    { id: ADM, email: 'admin@example.test', business_name: 'Sunstead', is_admin: true },
  );
}
const userA = (extra = {}) => ({ id: A, email: 'owner-a@example.test', aal: 'aal1', mfa_enrolled: false, factors: [], ...extra });
const enrolledA = (aal = 'aal2') => userA({ aal, mfa_enrolled: true, factors: [{ id: 'f1', status: 'verified', factor_type: 'totp', friendly_name: 'Phone' }] });

// ---------------------------------------------------------------- legal versions
test('legal: a profile behind the last material version must accept; blocks after 30 days', () => {
  const v = legal.LEGAL.terms.lastMaterial;
  assert.equal(legal.acceptance({ terms: v, privacy: legal.LEGAL.privacy.lastMaterial }).needed, false);
  const behind = legal.acceptance({ terms: '2026-01-01', privacy: null }, new Date(Date.parse(v) + 5 * 86400000));
  assert.equal(behind.needed, true);
  assert.deepEqual(behind.docs, ['terms', 'privacy']);
  assert.equal(behind.blocking, false);
  assert.equal(legal.acceptance({}, new Date(Date.parse(v) + 31 * 86400000)).blocking, true);
});

test('legal: the built Terms and Privacy carry the agreed content and no texting wording', async () => {
  const m = await import('../site-src/legal.mjs');
  const terms = m.terms(), privacy = m.privacy();
  for (const html of [terms, privacy]) {
    assert.doesNotMatch(html, /text messag|\bSMS\b|reply STOP/i);
    for (const vendor of ['Supabase', 'Stripe', 'Resend', 'Netlify', 'Cloudflare', 'Google', 'Porkbun', 'Anthropic', 'Retell', 'Telnyx', 'ElevenLabs', 'OpenAI']) assert.match(html, new RegExp(vendor));
    assert.match(html, new RegExp(LEGAL.terms.updated));
    assert.match(html, /26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559/);
  }
  assert.match(terms, /7\. Your data/);
  for (const price of ['\\$950', '\\$1,950', '\\$150\\/month', '\\$250\\/month', '\\$550\\/month', '\\$350', '\\$3,350']) assert.match(terms, new RegExp(price));
  assert.doesNotMatch(terms, /\$130|launch fee/);
  assert.match(terms, /download your leads and call records/);
  assert.match(terms, /Within 60 days after your plan ends/);
  assert.match(privacy, /recorded and transcribed, and the line tells you so at the start of the call/);
  assert.match(privacy, /14 months/);
  assert.match(privacy, /Call recordings and full transcripts\.<\/strong> 90 days/);
  assert.match(privacy, /7 years/);
  assert.match(privacy, /Server logs, sign-in records and abuse-protection counts\.<\/strong> 30 days/);
  assert.match(privacy, /a separate GA4 property for each business/);
});

test('legal (Dec 13 alignment): free preview, one charge date, the files rule, annual billing, build-only, optional portfolio', async () => {
  const m = await import('../site-src/legal.mjs');
  const lib = await import('../site-src/lib.mjs');
  const terms = m.terms().replace(/&amp;/g, '&');
  // the preview is free and nothing is owed before approval
  assert.match(terms, /The build fee becomes due only when you approve your preview: before approval there is no charge, no card hold and no obligation/);
  assert.doesNotMatch(terms, /in full when you start|before we build your preview|payment to begin/);
  // one date: the first monthly charge and the refund deadline
  assert.match(terms, /Your first monthly charge lands on the day your free month ends, about day 31 after your site goes live/);
  assert.match(terms, /Cancel before that date and the plan costs you nothing, and your build fee is refunded/);
  assert.doesNotMatch(terms, /30 days after your site goes live|day 30\b/);
  assert.match(terms, /If you cancel within 30 days of your website going live, we refund your build fee in full/);
  // Front Desk stated separately
  assert.match(terms, /Front Desk plan \(\$550\/month\) has no free month: its monthly billing starts the day your phone service goes live/);
  assert.match(terms, /charged with your build fee when you approve your preview/);
  assert.doesNotMatch(terms, /charged at signup/);
  // the files rule: the same three conditions as the site and the cancellation emails
  for (const part of ['Your site files unlock after your first paid month', 'your files unlock for one month at your plan rate', 'Either way, the offer expires 60 days after cancellation']) {
    assert.ok(terms.includes(part), `Terms: ${part}`);
  }
  // Dec 16, 2026 (the offer reset): the site's files rule changed; the Terms were left word for word as they were
  // (owner: "Do NOT touch Terms or Privacy in this job"), and both ship together with the Terms rebuild. Until then
  // the Terms above are the Dec 13 text and the site's sentence is the new rule.
  for (const part of ['paid the build-only price in total', '60 days', 'domain is always yours']) assert.ok(lib.FILES_RULE.includes(part), `FILES_RULE: ${part}`);
  assert.doesNotMatch(lib.FILES_RULE, /first paid month|one month at your plan rate/);
  assert.doesNotMatch(terms, /one month of your plan|this buyout does not apply|first monthly plan payment has gone through/);
  // annual billing, in the owner's words, and month-to-month scoped to monthly plans
  assert.match(terms, /Core and Autopilot may be billed annually: 10× your locked monthly rate/, 'the Terms keep their Dec 13 annual clause until the Terms rebuild');
  assert.match(lib.ANNUAL, /Lead Catch/); assert.doesNotMatch(lib.ANNUAL, /Autopilot|two months free/);
  assert.match(terms, /Front Desk is not offered on annual billing/);
  for (const hit of terms.match(/[^.>]*month-to-month[^.<]*/g) || []) assert.match(hit, /Monthly plans are month-to-month/);
  // build-only: every inclusion that needs a plan is named as not included
  assert.match(terms, /Hosting, updates, lead alerts, and phone answering are not included without a monthly plan/);
  // portfolio permission is an optional question (a box at signup, a Yes/No on Stripe's checkout), never a default
  assert.match(terms, /Showing your website in our marketing is your choice/);
  assert.match(terms, /you are asked an optional question/);
  assert.match(terms, /Saying no, or leaving it unanswered, changes nothing about your service/);
  assert.doesNotMatch(terms, /If you tick it|optional box/);
  assert.match(terms, new RegExp(CONSENT_TEXT.portfolio));
  assert.doesNotMatch(terms, /By working with us, you give Sunstead permission/);
});

// ---------------------------------------------------------------- cooldowns
test('auth-guard: 5 misses pause the account 15 minutes; the next pause in a day is 1 hour', async () => {
  seed();
  const account = guard.accountKey('Owner-A@Example.test ');
  assert.equal(account, guard.accountKey('owner-a@example.test'));
  let out;
  for (let i = 0; i < 4; i++) out = await guard.record(fake.db, { kind: 'password', account, ip: '198.51.100.1', ok: false }, T0 + i * 1000);
  assert.equal(out.locked, false);
  assert.equal(out.remaining, 1);
  out = await guard.record(fake.db, { kind: 'password', account, ip: '198.51.100.1', ok: false }, T0 + 5000);
  assert.equal(out.locked, true);
  assert.equal(Date.parse(out.until) - (T0 + 5000), 15 * 60000);
  assert.equal((await guard.check(fake.db, { account, ip: null }, T0 + 6000)).locked, true);
  assert.equal((await guard.check(fake.db, { account, ip: null }, T0 + 16 * 60000)).locked, false);
  // after the pause: five more misses -> level 2, one hour
  const t1 = T0 + 20 * 60000;
  for (let i = 0; i < 5; i++) out = await guard.record(fake.db, { kind: 'totp', account, ip: '198.51.100.1', ok: false }, t1 + i * 1000);
  assert.equal(out.locked, true);
  assert.equal(out.level, 2);
  assert.equal(Date.parse(out.until) - (t1 + 4000), 60 * 60000);
});

test('auth-guard: a success resets the count; an admin can clear a pause; IPs pause at 30', async () => {
  seed();
  const account = guard.accountKey('owner-a@example.test');
  for (let i = 0; i < 4; i++) await guard.record(fake.db, { kind: 'password', account, ip: null, ok: false }, T0 + i * 1000);
  await guard.record(fake.db, { kind: 'password', account, ip: null, ok: true }, T0 + 5000);
  const after = await guard.record(fake.db, { kind: 'password', account, ip: null, ok: false }, T0 + 6000);
  assert.equal(after.locked, false);
  assert.equal(after.remaining, 4);
  for (let i = 0; i < 4; i++) await guard.record(fake.db, { kind: 'password', account, ip: null, ok: false }, T0 + 7000 + i);
  assert.equal((await guard.check(fake.db, { account }, T0 + 8000)).locked, true);
  await guard.clear(fake.db, `acct:${account}`, 'admin@example.test', T0 + 9000);
  assert.equal((await guard.check(fake.db, { account }, T0 + 9500)).locked, false);
  // 30 misses from one IP across 30 different emails
  let last;
  for (let i = 0; i < 30; i++) last = await guard.record(fake.db, { kind: 'password', account: guard.accountKey(`x${i}@example.test`), ip: '192.0.2.7', ok: false }, T0 + 20000 + i);
  assert.equal(last.locked, true);
  assert.equal(last.scope, 'ip');
  assert.equal((await guard.check(fake.db, { account: guard.accountKey('new@example.test'), ip: '192.0.2.7' }, T0 + 21000)).scope, 'ip');
  assert.equal(guard.waitText(new Date(T0 + 15 * 60000).toISOString(), T0), '15 minutes');
  assert.equal(guard.waitText(new Date(T0 + 4 * 3600000).toISOString(), T0), '4 hours');
});

test('auth-login: wrong passwords pause sign-in and email the account owner once; answers never confirm an email', async () => {
  seed();
  const login = require('../netlify/functions/auth-login').handler;
  const sent = [];
  const deps = { now: T0, notify: async (to, name) => sent.push([to, name]), passwordGrant: async () => ({ error: 'Invalid login credentials', status: 400, code: 'invalid_credentials' }) };
  const statuses = [];
  for (let i = 0; i < 5; i++) statuses.push((await login(ev({ email: 'owner-a@example.test', password: 'nope' }), null, deps)).statusCode);
  assert.deepEqual(statuses, [401, 401, 401, 401, 429]);
  assert.deepEqual(sent, [['owner-a@example.test', 'paused']]);
  const sixth = await login(ev({ email: 'owner-a@example.test', password: 'right' }), null, { ...deps, passwordGrant: async () => { throw new Error('must not be called while paused'); } });
  assert.equal(sixth.statusCode, 429);
  assert.equal(parse(sixth).error, 'paused');
  // an address with no account gets the same answers and no email
  const ghost = [];
  for (let i = 0; i < 5; i++) ghost.push((await login(ev({ email: 'nobody@example.test', password: 'x' }, { ip: '203.0.113.50' }), null, deps)).statusCode);
  assert.deepEqual(ghost, [401, 401, 401, 401, 429]);
  assert.equal(sent.length, 1);
  assert.ok(fake.rows('audit_log').some((r) => r.kind === 'auth.locked'));
  assert.ok(fake.rows('auth_attempts').every((r) => !('email' in r) && /^[0-9a-f]{64}$/.test(r.account_key)));
});

test('auth-login: a right password returns the session and says when a code comes next', async () => {
  seed();
  const login = require('../netlify/functions/auth-login').handler;
  const session = { access_token: 'at', refresh_token: 'rt', expires_in: 3600, expires_at: 1, token_type: 'bearer' };
  const r = await login(ev({ email: 'owner-a@example.test', password: 'right' }), null, { now: T0, passwordGrant: async () => ({ data: { ...session, user: { id: A, factors: [{ id: 'f1', status: 'verified', factor_type: 'totp' }, { id: 'f2', status: 'unverified', factor_type: 'totp' }] } } }) });
  assert.equal(r.statusCode, 200);
  const body = parse(r);
  assert.equal(body.session.access_token, 'at');
  assert.deepEqual(body.mfa.factors.map((f) => f.id), ['f1']);
  assert.ok(fake.rows('audit_log').some((x) => x.kind === 'auth.login' && x.outcome === 'done'));
});

// ---------------------------------------------------------------- backup codes
test('mfa: ten backup codes, stored only as scrypt hashes, each works once', async () => {
  seed();
  const codes = await mfa.createBackupCodes(A, { db: fake.db });
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const c of codes) assert.match(c, /^[a-hj-km-np-z2-9]{5}-[a-hj-km-np-z2-9]{5}$/);
  const stored = fake.rows('mfa_backup_codes');
  assert.equal(stored.length, 10);
  for (const s of stored) {
    assert.match(s.code_hash, /^scrypt\$/);
    assert.ok(codes.every((c) => !s.code_hash.includes(c) && !s.code_hash.includes(c.replace('-', ''))));
  }
  assert.equal(await mfa.useBackupCode(A, codes[3].toUpperCase().replace('-', ' '), { db: fake.db }), true);
  assert.equal(await mfa.useBackupCode(A, codes[3], { db: fake.db }), false);
  assert.equal(await mfa.useBackupCode(A, 'zzzzz-zzzzz', { db: fake.db }), false);
  assert.equal(await mfa.backupCodesLeft(A, { db: fake.db }), 9);
});

// ---------------------------------------------------------------- two-step codes
test('auth-mfa: the first right code turns two-step on and returns backup codes once', async () => {
  seed();
  const handler = require('../netlify/functions/auth-mfa').handler;
  const sent = [];
  const deps = {
    now: T0, notify: async (to, name) => sent.push(name),
    userFromToken: async () => userA({ factors: [{ id: 'f1', status: 'unverified', factor_type: 'totp' }] }),
    gotrue: { challengeAndVerify: async (t, f, code) => (code === '123456' ? { data: { access_token: 'aal2', refresh_token: 'r' } } : { error: 'Invalid TOTP code entered', status: 422 }) },
  };
  const bad = await handler(ev({ action: 'verify', factor_id: 'f1', code: '000000', purpose: 'enroll' }), null, deps);
  assert.equal(bad.statusCode, 401);
  assert.equal(fake.rows('mfa_backup_codes').length, 0);
  const ok = await handler(ev({ action: 'verify', factor_id: 'f1', code: '123456', purpose: 'enroll' }), null, deps);
  assert.equal(ok.statusCode, 200);
  const body = parse(ok);
  assert.equal(body.session.access_token, 'aal2');
  assert.equal(body.backup_codes.length, 10);
  assert.deepEqual(sent, ['mfaOn']);
  assert.ok(fake.rows('audit_log').some((r) => r.kind === 'mfa.enrolled'));
});

test('auth-mfa: five wrong codes pause sign-in (shown in the demo for the proof)', async () => {
  seed();
  const handler = require('../netlify/functions/auth-mfa').handler;
  const deps = { now: T0, notify: async () => {}, userFromToken: async () => enrolledA('aal1'), gotrue: { challengeAndVerify: async () => ({ error: 'Invalid TOTP code entered', status: 422 }) } };
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await handler(ev({ action: 'verify', factor_id: 'f1', code: '111111', purpose: 'signin' }), null, deps)).statusCode);
  assert.deepEqual(codes, [401, 401, 401, 401, 429, 429]);
});

test('auth-mfa: a backup code removes the lost authenticator and asks for a new one', async () => {
  seed();
  const handler = require('../netlify/functions/auth-mfa').handler;
  const codes = await mfa.createBackupCodes(A, { db: fake.db });
  fake.rows('profiles').find((p) => p.id === A).mfa_nudged_at = new Date(T0 - 86400000).toISOString();
  const deleted = [];
  const deps = { now: T0, notify: async () => {}, userFromToken: async () => enrolledA('aal1'), gotrue: { adminListFactors: async () => ({ data: { factors: [{ id: 'f1', factor_type: 'totp' }] } }), adminDeleteFactor: async (u, f) => { deleted.push(f); return { data: {} }; } } };
  assert.equal((await handler(ev({ action: 'backup', code: 'aaaaa-aaaaa' }), null, deps)).statusCode, 401);
  const r = await handler(ev({ action: 'backup', code: codes[0] }), null, deps);
  assert.equal(r.statusCode, 200);
  assert.equal(parse(r).reenroll, true);
  assert.deepEqual(deleted, ['f1']);
  assert.equal(fake.rows('mfa_backup_codes').length, 0);
  assert.ok(fake.rows('audit_log').some((x) => x.kind === 'mfa.recovered' && x.outcome === 'done'));
  assert.equal(fake.rows('profiles').find((p) => p.id === A).mfa_nudged_at, null, 'the two-step offer comes back at the next sign-in');
});

// ---------------------------------------------------------------- the session check every function uses
test('userFromToken: an account with two-step sign-in is refused without the code (aal1)', async () => {
  const token = (aal) => ['h', Buffer.from(JSON.stringify({ aal, session_id: 's1' })).toString('base64url'), 'sig'].join('.');
  global.fetch = async () => ({ ok: true, json: async () => ({ id: A, email: 'a@x.test', factors: [{ id: 'f1', status: 'verified' }] }) });
  sb.db = realDb; // userFromToken doesn't use the db
  try {
    const real = require('../netlify/lib/supabase');
    assert.equal(await real.userFromToken(token('aal1')), null);
    assert.equal((await real.userFromToken(token('aal1'), { allowAal1: true })).aal, 'aal1');
    const u = await real.userFromToken(token('aal2'));
    assert.equal(u.aal, 'aal2');
    assert.equal(u.mfa_enrolled, true);
    global.fetch = async () => ({ ok: true, json: async () => ({ id: B, email: 'b@x.test', factors: [] }) });
    assert.equal((await real.userFromToken(token('aal1'))).id, B);
  } finally { sb.db = fake.db; global.fetch = realFetch; }
});

// ---------------------------------------------------------------- step-up, security actions, re-accept
test('account-security: password change needs a fresh step-up; a wrong password counts toward the pause', async () => {
  seed();
  const handler = require('../netlify/functions/account-security').handler;
  const calls = [];
  const deps = {
    now: T0, notify: async (to, name) => calls.push(name), userFromToken: async () => userA(),
    gotrue: {
      passwordGrant: async (e, p) => (p === 'correct horse' ? { data: { access_token: 'x' } } : { error: 'Invalid login credentials', status: 400, code: 'invalid_credentials' }),
      isBadCredentials: require('../netlify/lib/gotrue').isBadCredentials,
      adminUpdateUser: async (id, body) => { calls.push(`update:${body.password}`); return { data: {} }; },
    },
  };
  const first = await handler(ev({ action: 'password', password: 'brand new pass' }), null, deps);
  assert.equal(first.statusCode, 403);
  assert.deepEqual(parse(first), { error: 'step_up_required', step_up: 'password' });
  assert.equal((await handler(ev({ action: 'step_up', password: 'wrong' }), null, deps)).statusCode, 401);
  assert.equal((await handler(ev({ action: 'step_up', password: 'correct horse' }), null, deps)).statusCode, 200);
  const changed = await handler(ev({ action: 'password', password: 'brand new pass' }), null, deps);
  assert.equal(changed.statusCode, 200);
  assert.deepEqual(calls, ['update:brand new pass', 'passwordChanged']);
  // ten minutes later the step-up has run out
  const later = await handler(ev({ action: 'password', password: 'another one' }), null, { ...deps, now: T0 + 11 * 60000 });
  assert.equal(later.statusCode, 403);
});

test('account-security: a password-only session of a two-step account sees only the code screen', async () => {
  seed();
  const handler = require('../netlify/functions/account-security').handler;
  const r = await handler(ev(null, { method: 'GET' }), null, { now: T0, userFromToken: async () => enrolledA('aal1') });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(Object.keys(parse(r)).sort(), ['factors', 'mfa_challenge']);
  const post = await handler(ev({ action: 'legal_accept', agree: true }), null, { now: T0, userFromToken: async () => enrolledA('aal1') });
  assert.equal(post.statusCode, 403);
});

test('account-security: status offers 2FA at first login, then monthly; re-accept writes a consent record', async () => {
  seed();
  const handler = require('../netlify/functions/account-security').handler;
  const deps = { now: T0, userFromToken: async () => userA() };
  let s = parse(await handler(ev(null, { method: 'GET' }), null, deps));
  assert.equal(s.nudge, 'first');
  assert.equal(s.legal.needed, true);
  await handler(ev({ action: 'nudge_dismiss' }), null, deps);
  s = parse(await handler(ev(null, { method: 'GET' }), null, deps));
  assert.equal(s.nudge, null);
  s = parse(await handler(ev(null, { method: 'GET' }), null, { ...deps, now: T0 + 31 * 86400000 }));
  assert.equal(s.nudge, 'monthly');
  const acc = await handler(ev({ action: 'legal_accept', agree: true }), null, deps);
  assert.equal(acc.statusCode, 200);
  const rec = fake.rows('consent_records').find((r) => r.surface === 'reaccept');
  assert.equal(rec.business_id, A);
  assert.equal(rec.terms_version, legal.LEGAL.terms.version);
  assert.equal(rec.consent_text, legal.CONSENT_TEXT.reaccept);
  assert.equal(rec.ip, '203.0.113.9');
  assert.equal(rec.user_agent, 'TestBrowser/1.0');
  s = parse(await handler(ev(null, { method: 'GET' }), null, deps));
  assert.equal(s.legal.needed, false);
});

// ---------------------------------------------------------------- signup consent
test('portal-signup: refused without the Terms box; the consent record is written by the server', async () => {
  seed();
  const gotrue = require('../netlify/lib/gotrue');
  const realSignUp = gotrue.signUp;
  const NEW = '44444444-4444-4444-8444-444444444444';
  gotrue.signUp = async ({ email }) => (email === 'taken@example.test'
    ? { data: { id: 'fake', identities: [] } }
    : (fake.rows('profiles').push({ id: NEW, email }), { data: { id: NEW, email, identities: [{ id: 'i' }] } }));
  try {
    const handler = require('../netlify/functions/portal-signup').handler;
    const form = { email: 'New@Example.test', password: 'long enough', business_name: 'Delta Detailing', owner_first_name: 'Dee', phone: '', domain: '' };
    // Closed by default: payment is the signup.
    delete process.env.PORTAL_SIGNUP;
    const closed = await handler(ev({ ...form, agree_terms: true }));
    assert.equal(closed.statusCode, 410);
    assert.equal(parse(closed).error, 'signup_closed');
    assert.equal(fake.rows('consent_records').length, 0);
    process.env.PORTAL_SIGNUP = 'open';
    const no = await handler(ev({ ...form, agree_terms: false }));
    assert.equal(no.statusCode, 400);
    assert.equal(parse(no).error, 'terms_required');
    assert.equal(fake.rows('consent_records').length, 0);
    const yes = await handler(ev({ ...form, agree_terms: true, portfolio_ok: true }));
    assert.equal(yes.statusCode, 200);
    assert.equal(parse(yes).confirm, true);
    const recs = fake.rows('consent_records');
    assert.equal(recs.length, 2);
    const terms = recs.find((r) => r.consent_text === legal.CONSENT_TEXT.signup);
    assert.equal(terms.surface, 'signup');
    assert.equal(terms.business_id, NEW);
    assert.equal(terms.email, 'new@example.test');
    assert.equal(terms.terms_version, legal.LEGAL.terms.version);
    assert.equal(terms.privacy_version, legal.LEGAL.privacy.version);
    assert.equal(terms.ip, '203.0.113.9');
    assert.ok(recs.find((r) => r.consent_text === legal.CONSENT_TEXT.portfolio));
    const p = fake.rows('profiles').find((x) => x.id === NEW);
    assert.equal(p.terms_version_accepted, legal.LEGAL.terms.version);
    assert.equal(p.portfolio_ok, true);
    const taken = await handler(ev({ ...form, email: 'taken@example.test', agree_terms: true }));
    assert.equal(taken.statusCode, 409);
    assert.equal(fake.rows('consent_records').length, 2);
  } finally { gotrue.signUp = realSignUp; delete process.env.PORTAL_SIGNUP; }
});

// ---------------------------------------------------------------- export
test('account-export: owner only, after a step-up; one CSV with a type column, formula-safe', async () => {
  seed();
  fake.rows('leads').push(
    { business_id: A, received_at: '2026-12-10T10:00:00Z', contact_name: '=HYPERLINK("x")', phone: '813', email: 'c@example.test', service: 'Drain', message: 'Hi, "quote"', source_page: '/', classification: 'real', source: 'form' },
    { business_id: B, received_at: '2026-12-11T10:00:00Z', contact_name: 'Not yours', classification: 'real' },
  );
  fake.rows('calls').push({ business_id: A, started_at: '2026-12-11T09:00:00Z', caller_name: 'Pat', caller_number: '+18135550100', tag: 'New lead', is_lead: true, summary: 'Wants a quote', duration_s: 95, transcript: 'Agent: hi' });
  const handler = require('../netlify/functions/account-export').handler;
  const deps = { now: T0, userFromToken: async () => userA() };
  const gated = await handler(ev(null, { method: 'GET' }), null, deps);
  assert.equal(gated.statusCode, 403);
  await mfa.grantStepUp(A, 'password', { db: fake.db, now: T0 });
  const r = await handler(ev(null, { method: 'GET' }), null, deps);
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['Content-Type'], /text\/csv/);
  const lines = r.body.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines[0], accountData.HEADER.join(','));
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^phone call,/);
  assert.match(lines[2], /^form lead,.*"'=HYPERLINK\(""x""\)"/);
  assert.doesNotMatch(r.body, /Not yours/);
  assert.ok(fake.rows('audit_log').some((x) => x.kind === 'data.exported' && x.business_id === A));
  // another client's id in the query is refused for a non-admin
  const other = await handler(ev(null, { method: 'GET', q: { business: B } }), null, deps);
  assert.equal(other.statusCode, 403);
});

// ---------------------------------------------------------------- deletion
test('account-delete: schedules deletion 60 days after the paid period; export open for 30', async () => {
  seed();
  const handler = require('../netlify/functions/account-delete').handler;
  const periodEnd = Math.floor((T0 + 10 * 86400000) / 1000);
  const stripeCalls = [];
  const sent = [];
  const deps = { now: T0, userFromToken: async () => userA(), notify: async (to, name, d) => sent.push([to, name, d]), stripeRequest: async (m, path, params) => { stripeCalls.push([path, params]); return { status: 'active', current_period_end: periodEnd }; } };
  assert.equal((await handler(ev({ action: 'request', confirm: 'DELETE' }), null, deps)).statusCode, 403);
  await mfa.grantStepUp(A, 'password', { db: fake.db, now: T0 });
  assert.equal((await handler(ev({ action: 'request' }), null, deps)).statusCode, 400);
  const r = await handler(ev({ action: 'request', confirm: 'DELETE' }), null, deps);
  assert.equal(r.statusCode, 200);
  const req = parse(r).request;
  assert.deepEqual(stripeCalls[0], ['subscriptions/sub_a', { cancel_at_period_end: 'true' }]);
  assert.equal(Date.parse(req.plan_ends_at), periodEnd * 1000);
  assert.equal(Date.parse(req.export_until) - periodEnd * 1000, 30 * 86400000);
  assert.equal(Date.parse(req.delete_after) - periodEnd * 1000, 60 * 86400000);
  assert.equal(sent[0][1], 'deletionScheduled');
  assert.equal(fake.rows('profiles').length, 3, 'nothing is deleted today');
  const admin = await handler(ev({ action: 'request', confirm: 'DELETE' }), null, { ...deps, userFromToken: async () => ({ id: ADM, email: 'admin@example.test', aal: 'aal2' }) });
  assert.equal(admin.statusCode, 409);
});

test('account-delete: keeping the account needs no step-up and undoes the Stripe cancel', async () => {
  seed();
  const handler = require('../netlify/functions/account-delete').handler;
  fake.rows('deletion_requests').push({ id: 'd1', business_id: A, status: 'scheduled', requested_at: new Date(T0).toISOString(), plan_ends_at: new Date(T0 + 10 * 86400000).toISOString(), delete_after: new Date(T0 + 70 * 86400000).toISOString() });
  const stripeCalls = [];
  const deps = { now: T0, userFromToken: async () => userA(), notify: async () => {}, stripeRequest: async (m, path, params) => { stripeCalls.push([path, params]); return { status: 'active' }; } };
  const r = await handler(ev({ action: 'cancel' }), null, deps);
  assert.equal(r.statusCode, 200);
  assert.equal(fake.rows('deletion_requests')[0].status, 'cancelled');
  assert.deepEqual(stripeCalls[0], ['subscriptions/sub_a', { cancel_at_period_end: 'false' }]);
  assert.ok(fake.rows('audit_log').some((x) => x.kind === 'deletion.cancelled'));
});

test('portal pages: payment is the signup (no password signup form); dashboard and admin load the trust script', () => {
  const fs = require('node:fs'), path = require('node:path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'portal', f), 'utf8');
  const signup = read('signup.html').split('</body>')[0].replace(/<script[^>]*data-src[^>]*>[\s\S]*?<\/script>/g, '');
  assert.match(signup, /Your account starts at checkout/);
  assert.doesNotMatch(signup, /type="password"/, 'no password signup before payment');
  assert.doesNotMatch(signup, /portal-signup|auth\.signUp\(/);
  assert.doesNotMatch(read('index.html'), /Sign up free/);
  for (const f of ['dashboard.html', 'admin.html', 'index.html', 'reset.html']) assert.match(read(f), /SSTrust/, f);
  const page = read('index.html').split('</body>')[0].split(/<script[^>]*data-src="\/portal\/supabase[^"]*"[^>]*>/).pop();
  assert.match(read('index.html'), /api\('auth-login'|auth-login/, 'sign-in goes through auth-login so cooldowns apply');
  assert.doesNotMatch(page.replace(/<script[^>]*data-src[^>]*>[\s\S]*?<\/script>/g, ''), /\.signInWithPassword\(/, 'the page script never signs in around the cooldown');
});

test('privacy-run: deletes recordings after 90 days and runs due deletions', async () => {
  seed();
  const DAY = 86400000;
  fake.rows('calls').push(
    { id: 'c-old', business_id: A, retell_call_id: 'call_old', started_at: new Date(T0 - 91 * DAY).toISOString(), transcript: 'old', media_purged_at: null },
    { id: 'c-new', business_id: A, retell_call_id: 'call_new', started_at: new Date(T0 - 10 * DAY).toISOString(), transcript: 'new', media_purged_at: null },
  );
  fake.rows('deletion_requests').push({ id: 'd1', business_id: B, email: 'owner-b@example.test', business_name: 'Bravo Roofing', status: 'scheduled', requested_at: '2026-10-01T00:00:00Z', delete_after: new Date(T0 - DAY).toISOString() });
  const deletedCalls = [], deletedBiz = [], sent = [];
  const run = require('../netlify/functions/privacy-run').handler;
  const r = await run({}, null, { now: T0, retell: { configured: () => true, deleteCall: async (id) => deletedCalls.push(id) }, deleteBusiness: async (id) => { deletedBiz.push(id); return { files: 2, form_keys: 1 }; }, notify: async (to, name) => sent.push([to, name]) });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(deletedCalls, ['call_old']);
  assert.equal(fake.rows('calls').find((c) => c.id === 'c-old').transcript, null);
  assert.equal(fake.rows('calls').find((c) => c.id === 'c-new').transcript, 'new');
  assert.deepEqual(deletedBiz, [B]);
  assert.equal(fake.rows('deletion_requests')[0].status, 'deleted');
  assert.deepEqual(sent, [['owner-b@example.test', 'deletionDone']]);
});

test('account-data: deleteBusiness removes files, leads, calls and the account; refuses admins', async () => {
  seed();
  fake.rows('leads').push({ business_id: B, business_key: 'bravo-quote' }, { business_id: A });
  fake.rows('calls').push({ business_id: B });
  fake.rows('form_routes').push({ form_name: 'bravo-quote', business_id: B });
  fake.rows('autopilot_leads').push({ business_key: 'bravo-quote' }, { business_key: 'alpha-quote' });
  const storage = [];
  const fetchImpl = async (url, opts) => {
    storage.push([opts.method, url.replace(/^.*\/storage\/v1\//, ''), JSON.parse(opts.body)]);
    if (url.includes('/list/')) {
      const { prefix } = JSON.parse(opts.body);
      return { ok: true, json: async () => (prefix === `${B}/` ? [{ name: 'sunstead', id: null }, { name: 'menu.pdf', id: 'x' }] : [{ name: 'logo.png', id: 'y' }]) };
    }
    return { ok: true, json: async () => ({}) };
  };
  const deletedUsers = [];
  const out = await accountData.deleteBusiness(B, { db: fake.db, fetchImpl, G: { adminDeleteUser: async (id) => { deletedUsers.push(id); return { data: {} }; } } });
  assert.equal(out.files, 2);
  assert.deepEqual(storage.find((s) => s[0] === 'DELETE')[2].prefixes.sort(), [`${B}/menu.pdf`, `${B}/sunstead/logo.png`]);
  assert.deepEqual(fake.rows('leads').map((l) => l.business_id), [A]);
  assert.equal(fake.rows('calls').length, 0);
  assert.deepEqual(fake.rows('autopilot_leads').map((l) => l.business_key), ['alpha-quote']);
  assert.deepEqual(deletedUsers, [B]);
  await assert.rejects(accountData.deleteBusiness(ADM, { db: fake.db, fetchImpl, G: { adminDeleteUser: async () => ({}) } }), /admin/);
});

test('account-data: deleteBusiness carries on when the Autopilot tables were never created', async () => {
  seed();
  fake.rows('leads').push({ business_id: B, business_key: 'bravo-quote' });
  fake.rows('form_routes').push({ form_name: 'bravo-quote', business_id: B });
  const db = async (method, path, opts) => {
    if (/^autopilot_/.test(path)) { const e = new Error("Could not find the table 'public." + path.split('?')[0] + "' in the schema cache"); e.status = 400; throw e; }
    return fake.db(method, path, opts);
  };
  const fetchImpl = async (url) => ({ ok: true, json: async () => (url.includes('/list/') ? [] : {}) });
  const deleted = [];
  await accountData.deleteBusiness(B, { db, fetchImpl, G: { adminDeleteUser: async (id) => { deleted.push(id); return { data: {} }; } } });
  assert.equal(fake.rows('leads').length, 0);
  assert.deepEqual(deleted, [B]);
  const other = async (method, path, opts) => { if (/^autopilot_/.test(path)) { const e = new Error('permission denied'); e.status = 403; throw e; } return fake.db(method, path, opts); };
  seed();
  fake.rows('form_routes').push({ form_name: 'bravo-quote', business_id: B });
  await assert.rejects(accountData.deleteBusiness(B, { db: other, fetchImpl, G: { adminDeleteUser: async () => ({ data: {} }) } }), /permission denied/);
});

// ---------------------------------------------------------------- the admin requirement
test('admin requirement: off by default; when on, an admin without the code is sent to two-step setup', async () => {
  seed();
  const { adminGate } = require('../netlify/lib/admin-data');
  const realUser = sb.userFromToken;
  sb.userFromToken = async () => ({ id: ADM, email: 'admin@example.test', aal: 'aal1', mfa_enrolled: false, factors: [] });
  try {
    assert.ok((await adminGate('t')).admin, 'off: a password-only admin is still an admin');
    fake.rows('app_settings').push({ key: 'admin_mfa_required', value: 'on' });
    const g = await adminGate('t');
    assert.equal(g.admin, null);
    assert.equal(g.reason, 'mfa_enroll');
    sb.userFromToken = async () => ({ id: ADM, email: 'admin@example.test', aal: 'aal2', mfa_enrolled: true, factors: [{ id: 'f', status: 'verified' }] });
    assert.ok((await adminGate('t')).admin);
  } finally { sb.userFromToken = realUser; }
});

test('admin requirement: refuses to turn on until the admin has two-step, the code and backup codes', async () => {
  seed();
  const realUser = sb.userFromToken;
  const handler = require('../netlify/functions/admin-account').handler;
  sb.userFromToken = async () => ({ id: ADM, email: 'admin@example.test', aal: 'aal1', mfa_enrolled: false, factors: [] });
  try {
    const no = await handler(ev({ action: 'admin_mfa', value: 'on' }));
    assert.equal(no.statusCode, 409);
    assert.equal(fake.rows('app_settings').length, 0);
    sb.userFromToken = async () => ({ id: ADM, email: 'admin@example.test', aal: 'aal2', mfa_enrolled: true, factors: [{ id: 'f', status: 'verified' }] });
    await mfa.createBackupCodes(ADM, { db: fake.db });
    const yes = await handler(ev({ action: 'admin_mfa', value: 'on' }));
    assert.equal(yes.statusCode, 200);
    assert.equal(fake.rows('app_settings')[0].value, 'on');
  } finally { sb.userFromToken = realUser; }
});

// ---------------------------------------------------------------- the migration
test('migration: every new table has row level security, and schema.sql carries the same statements', () => {
  const fs = require('node:fs');
  const mig = fs.readFileSync(require('node:path').join(__dirname, '../supabase/migration-trust-dec12.sql'), 'utf8');
  const schema = fs.readFileSync(require('node:path').join(__dirname, '../supabase/schema.sql'), 'utf8');
  for (const t of ['consent_records', 'mfa_backup_codes', 'auth_attempts', 'auth_locks', 'deletion_requests', 'app_settings', 'auth_step_ups']) {
    assert.match(mig, new RegExp(`alter table public\\.${t} enable row level security`));
  }
  assert.match(mig, /create policy "client reads own leads" on public\.leads\s+for select using \(public\.can_access_business\(business_id\)\)/);
  assert.match(mig, /as restrictive for all to authenticated/);
  assert.match(mig, /insert into public\.app_settings \(key, value\) values \('admin_mfa_required', 'off'\)/);
  assert.doesNotMatch(mig, /raw_user_meta_data->>'comp'/);
  assert.ok(schema.includes(mig.slice(mig.indexOf('-- 1. Signup: the browser'))), 'schema.sql is in sync with the migration');
});
