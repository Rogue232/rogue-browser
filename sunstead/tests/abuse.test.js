// Abuse protection (Dec 13, 2026). What this file proves, with no network and no real email:
//   - every threshold in netlify/lib/abuse.js triggers: N requests go through, request N+1 is refused
//     with 429 and a Retry-After, and the same request goes through again once the window has passed
//   - each endpoint that can be made to send email is wired to its limit (the refusal happens in the
//     real handler, and nothing is sent or changed by the refused request)
//   - the owner's block list shuts a connection out of sign-in, password reset and signup, and lifts
//   - public senders refuse to run when the counts can't be read; signed-in actions and lead alerts carry on
//   - the hidden form field, the spam score and the lead-alert flood guard
//   - new accounts made outside checkout are scored, flagged and get no welcome email
// Run with: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { makeFakeDb } = require('./helpers/fake-db');

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'service';
process.env.SITE_URL = 'https://sunsteadstudio.com';
process.env.PROFILE_WEBHOOK_SECRET = 'profile-hook-for-tests';
delete process.env.FORM_FORWARD_SECRET;
delete process.env.PORTAL_SIGNUP;

const ROOT = path.join(__dirname, '..');
const sb = require('../netlify/lib/supabase');
const email = require('../netlify/lib/email');
const gotrue = require('../netlify/lib/gotrue');
const { OWNER } = email;

const fake = makeFakeDb({ unique: { risk_flags: [['kind', 'source_id']], email_sends: [['template', 'event_key']], ip_blocks: [['ip']] } });
// 'down': the counts can't be read (a database error). 'missing': the Dec 13 migration hasn't run.
let broken = null;
const db = async (method, p, opts) => {
  if (broken && /^(rate_events|ip_blocks)\b/.test(p)) {
    const e = new Error(broken === 'missing' ? 'Could not find the table \'public.rate_events\' in the schema cache' : 'upstream connect error');
    e.status = broken === 'missing' ? 404 : 500;
    throw e;
  }
  return fake.db(method, p, opts);
};
const real = { db: sb.db, user: sb.userFromToken, profile: sb.getProfile, update: sb.updateProfile, send: email.sendEmail, signUp: gotrue.signUp };
let users = {};
let sent = [];
sb.db = db;
sb.userFromToken = async (t) => users[t] || null;
sb.getProfile = async (id) => fake.rows('profiles').find((p) => p.id === id) || null;
sb.updateProfile = async (id, patch) => Object.assign(fake.rows('profiles').find((p) => p.id === id), patch);
email.sendEmail = async (msg) => { sent.push(msg); return { id: `re_${sent.length}` }; };
process.on('exit', () => { sb.db = real.db; sb.userFromToken = real.user; sb.getProfile = real.profile; sb.updateProfile = real.update; email.sendEmail = real.send; gotrue.signUp = real.signUp; });

// Required after the stubs: these read sendEmail and friends when they load.
const abuse = require('../netlify/lib/abuse');
const rate = require('../netlify/lib/rate-limit');
const spam = require('../netlify/lib/spam-score');
const fakeAccount = require('../netlify/lib/fake-account');
const mfa = require('../netlify/lib/mfa');
const fn = (f) => require(path.join(ROOT, 'netlify', 'functions', f)).handler;

const { HOUR, DAY } = rate;
const T0 = Date.parse('2026-12-13T15:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const ADM = '33333333-3333-4333-8333-333333333333';
const parse = (r) => JSON.parse(r.body);
const pub = (body, ip = '203.0.113.9') => ({ httpMethod: 'POST', body: JSON.stringify(body), headers: { 'x-nf-client-connection-ip': ip, 'user-agent': 'TestBrowser/1.0' } });
const ev = (body, { method = 'POST', token = 'tok_a', ip = '203.0.113.9', q } = {}) => ({
  httpMethod: method, body: body ? JSON.stringify(body) : undefined, queryStringParameters: q,
  headers: { authorization: `Bearer ${token}`, 'x-nf-client-connection-ip': ip, 'user-agent': 'TestBrowser/1.0' },
});
const userA = (extra = {}) => ({ id: A, email: 'owner-a@example.test', aal: 'aal1', mfa_enrolled: false, factors: [], ...extra });
function seed() {
  fake.reset(); broken = null; sent = [];
  users = { tok_a: userA(), tok_adm: { id: ADM, email: 'admin@example.test', aal: 'aal2' } };
  fake.rows('profiles').push(
    { id: A, email: 'owner-a@example.test', business_name: 'Alpha Plumbing', owner_first_name: 'Ana', is_admin: false, plan: 'core', plan_status: 'active', account_type: 'paid', stripe_customer_id: 'cus_a', stripe_subscription_id: 'sub_a' },
    { id: B, email: 'owner-b@example.test', business_name: 'Bravo Roofing', is_admin: false, plan: 'core', plan_status: 'active', account_type: 'paid', stripe_customer_id: 'cus_b' },
    { id: ADM, email: 'admin@example.test', business_name: 'Sunstead', is_admin: true },
  );
}
// N earlier requests already counted for one subject, a minute ago by the real clock.
const counted = (bucket, key, n, at = Date.now() - 60000) => { for (let i = 0; i < n; i++) fake.rows('rate_events').push({ at: iso(at - i), bucket, key }); };
const limited = (r) => { assert.equal(r.statusCode, 429, r.body); return parse(r); };

/* ------------------------------------------------------------------ every threshold in the list */
const KINDS = ['ip', 'email', 'account', 'key', 'sender'];
const subject = (kind, i) => ({
  ip: kind === 'ip' ? '203.0.113.50' : `198.51.100.${i + 1}`,
  email: kind === 'email' ? 'same@example.test' : `person${i}@example.test`,
  account: kind === 'account' ? 'account-under-test' : `account-${i}`,
  key: kind === 'key' ? 'form-under-test' : `form-${i}`,
  sender: kind === 'sender' ? 'same-sender@example.test' : `sender${i}@example.test`,
});
let proven = 0;
for (const [bucket, lim] of Object.entries(abuse.LIMITS)) {
  for (const kind of KINDS) {
    for (const [max, win] of lim[kind] || []) {
      test(`limit ${bucket}: ${max} in ${abuse.windowWords(win)} per ${kind} go through, the next is refused with a wait, and it opens again after the wait`, async () => {
        seed();
        // Spread across the window, so a shorter limit on the same subject never gets in the way.
        const step = Math.floor(win / (max + 1));
        for (let i = 0; i < max; i++) {
          const stop = await abuse.gate(null, bucket, subject(kind, i), { db, now: T0 + i * step });
          assert.equal(stop, null, `request ${i + 1} of ${max} should go through`);
        }
        const at = T0 + max * step;
        const stop = await abuse.gate(null, bucket, subject(kind, max), { db, now: at });
        assert.ok(stop, `request ${max + 1} should be refused`);
        assert.equal(stop.statusCode, 429);
        const body = JSON.parse(stop.body);
        assert.equal(body.error, 'rate_limited');
        assert.match(body.message, /Try again in /);
        // The wait is exactly until the oldest counted request leaves the window.
        const wait = Number(stop.headers['Retry-After']);
        assert.equal(wait, Math.ceil((win - max * step) / 1000));
        // A refused request isn't counted, and is written to the audit log once an hour, not every time.
        assert.equal(fake.rows('rate_events').filter((r) => r.bucket === bucket).length, max * abuse.rulesFor(bucket, subject(kind, 0)).filter((r, n, all) => all.findIndex((x) => x.key === r.key) === n).length);
        await abuse.gate(null, bucket, subject(kind, max + 1), { db, now: at + 1000 });
        assert.equal(fake.rows('audit_log').filter((a) => a.kind === 'abuse.limited').length, 1);
        assert.equal(fake.rows('audit_log')[0].outcome, 'refused');
        // Once the wait is over the same request goes through.
        assert.equal(await abuse.gate(null, bucket, subject(kind, max + 2), { db, now: at + wait * 1000 }), null);
        proven += 1;
      });
    }
  }
}

test('every limit in the list was exercised, and the list is the one the owner sees', () => {
  const rules = Object.values(abuse.LIMITS).reduce((n, l) => n + KINDS.reduce((m, k) => m + (l[k] || []).length, 0), 0);
  assert.equal(proven, rules);
  assert.ok(rules >= 30, `${rules} thresholds`);
  const shown = abuse.describe();
  assert.equal(shown.length, Object.keys(abuse.LIMITS).length);
  assert.deepEqual(shown.find((l) => l.bucket === 'auth.recover').rules, ['5 in an hour per connection', '20 in a day per connection', '3 in an hour per email address', '6 in a day per email address']);
  assert.deepEqual(shown.find((l) => l.bucket === 'form.alert').rules, ['30 in an hour per form', '100 in a day per form', '5 in an hour per sender']);
  assert.throws(() => abuse.rulesFor('not.a.bucket', {}), /No limit is defined/);
});

test('an email address is never stored in the counts, only its SHA-256', async () => {
  seed();
  await abuse.gate(null, 'auth.recover', { ip: '203.0.113.9', email: 'Someone@Example.test' }, { db, now: T0 });
  const keys = fake.rows('rate_events').map((r) => r.key);
  assert.equal(keys.some((k) => /someone|example\.test/i.test(k)), false);
  assert.ok(keys.includes(`email:${rate.sha('someone@example.test')}`));
});

/* ------------------------------------------------------------------ password reset (the "magic link" a stranger can ask for) */
test('password reset: 5 an hour per connection, then 429 and no email; 3 an hour per address whatever the connection', async () => {
  seed();
  const recover = fn('auth-recover.js');
  const asked = [];
  const deps = { now: T0, recover: async (addr) => { asked.push(addr); return { data: {} }; } };
  for (let i = 0; i < 5; i++) assert.equal((await recover(pub({ email: `client${i}@example.test` }), null, deps)).statusCode, 200);
  const sixth = await recover(pub({ email: 'client5@example.test' }), null, deps);
  const body = limited(sixth);
  assert.equal(body.error, 'rate_limited'); assert.match(body.message, /this connection/);
  assert.ok(Number(sixth.headers['Retry-After']) > 0);
  assert.equal(asked.length, 5, 'the refused request sent nothing');

  seed(); asked.length = 0;
  for (let i = 0; i < 3; i++) assert.equal((await recover(pub({ email: 'victim@example.test' }, `198.51.100.${i + 1}`), null, deps)).statusCode, 200);
  const fourth = await recover(pub({ email: 'Victim@Example.test' }, '198.51.100.77'), null, deps);
  assert.match(limited(fourth).message, /this email address/);
  assert.equal(asked.length, 3, 'one address can\'t be flooded from many connections');
});

test('password reset: the same answer for a client and a stranger; the hidden field and a bad address send nothing', async () => {
  seed();
  const recover = fn('auth-recover.js');
  const asked = [];
  const known = await recover(pub({ email: 'owner-a@example.test' }), null, { now: T0, recover: async (a) => { asked.push(a); return { data: {} }; } });
  const unknown = await recover(pub({ email: 'nobody@example.test' }), null, { now: T0, recover: async (a) => { asked.push(a); return { error: 'User not found', status: 400 }; } });
  assert.equal(known.statusCode, 200); assert.equal(unknown.statusCode, 200);
  assert.equal(known.body, unknown.body, 'no way to tell who has an account');
  assert.equal(asked[0], 'owner-a@example.test');
  const bot = await recover(pub({ email: 'owner-b@example.test', website: 'https://spam.example' }), null, { now: T0, recover: async (a) => { asked.push(a); return { data: {} }; } });
  assert.equal(bot.statusCode, 200); assert.equal(bot.body, known.body);
  assert.equal(asked.length, 2, 'the hidden field was filled in: no email');
  assert.equal(fake.rows('rate_events').filter((r) => r.key.includes(rate.sha('owner-b@example.test'))).length, 0);
  assert.equal((await recover(pub({ email: 'not-an-address' }), null, {})).statusCode, 400);
  assert.equal((await recover({ httpMethod: 'GET', headers: {} }, null, {})).statusCode, 405);
});

test('password reset fails closed when the counts can\'t be read, and still works before the migration has run', async () => {
  seed();
  const recover = fn('auth-recover.js');
  const asked = [];
  const deps = { now: T0, recover: async (a) => { asked.push(a); return { data: {} }; } };
  broken = 'down';
  const r = await recover(pub({ email: 'owner-a@example.test' }), null, deps);
  assert.equal(r.statusCode, 503); assert.equal(parse(r).error, 'try_later');
  assert.equal(asked.length, 0, 'unlimited is never an option for a public sender');
  // No table yet (the database update hasn't run): a reset goes, as it did before the limits existed.
  broken = 'missing';
  assert.equal((await recover(pub({ email: 'owner-a@example.test' }), null, deps)).statusCode, 200);
  assert.equal(asked.length, 1);
  broken = null;
});

/* ------------------------------------------------------------------ the block list */
const adminCall = (body, ip = '192.0.2.10') => fn('admin-account.js')(ev(body, { token: 'tok_adm', ip }), null, {
  adminGate: async () => ({ admin: { id: ADM, email: 'admin@example.test', is_admin: true }, user: users.tok_adm }),
  deleteBusiness: async (id) => { fake.tables.profiles = fake.rows('profiles').filter((p) => p.id !== id); return { account: true }; },
});

test('block list: a blocked connection gets 403 from sign-in, password reset and signup; lifting it opens them again', async () => {
  seed();
  const bad = '198.51.100.23';
  assert.equal((await adminCall({ action: 'ip_block', ip: 'not an address' })).statusCode, 422);
  assert.equal((await adminCall({ action: 'ip_block', ip: '999.1.1.1' })).statusCode, 422);
  const own = await adminCall({ action: 'ip_block', ip: '192.0.2.10' });
  assert.equal(own.statusCode, 409); assert.match(parse(own).error, /lock you out/);
  const r = await adminCall({ action: 'ip_block', ip: bad, reason: 'Hammering password reset' });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(fake.rows('ip_blocks').map((b) => [b.ip, b.reason, b.blocked_by, b.lifted_at]), [[bad, 'Hammering password reset', 'admin@example.test', null]]);
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'ip.blocked' && a.target === bad && a.actor === 'admin@example.test'));

  let grants = 0, resets = 0, signups = 0;
  const login = await fn('auth-login.js')(pub({ email: 'owner-a@example.test', password: 'correct horse' }, bad), null, { now: T0, passwordGrant: async () => { grants += 1; return { data: { user: { id: A } } }; } });
  assert.equal(login.statusCode, 403); assert.equal(parse(login).error, 'blocked');
  assert.ok(parse(login).message.includes(OWNER), 'the message says who to write to');
  assert.equal(grants, 0, 'the password is never checked for a blocked connection');
  const reset = await fn('auth-recover.js')(pub({ email: 'owner-a@example.test' }, bad), null, { now: T0, recover: async () => { resets += 1; return { data: {} }; } });
  assert.equal(reset.statusCode, 403); assert.equal(resets, 0);
  process.env.PORTAL_SIGNUP = 'open';
  gotrue.signUp = async () => { signups += 1; return { data: { id: crypto.randomUUID(), identities: [{}] } }; };
  try {
    const signup = await fn('portal-signup.js')(pub({ email: 'new@example.test', password: 'long enough', business_name: 'Delta Detailing', owner_first_name: 'Dee', agree_terms: true }, bad));
    assert.equal(signup.statusCode, 403); assert.equal(signups, 0);
  } finally { delete process.env.PORTAL_SIGNUP; gotrue.signUp = real.signUp; }
  // Anyone else is untouched.
  assert.equal((await fn('auth-recover.js')(pub({ email: 'owner-a@example.test' }, '203.0.113.9'), null, { now: T0, recover: async () => { resets += 1; return { data: {} }; } })).statusCode, 200);

  assert.equal((await adminCall({ action: 'ip_unblock', ip: '203.0.113.200' })).statusCode, 404);
  assert.equal((await adminCall({ action: 'ip_unblock', ip: bad })).statusCode, 200);
  assert.equal(fake.rows('ip_blocks')[0].lifted_by, 'admin@example.test');
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'ip.unblocked' && a.target === bad));
  assert.equal((await fn('auth-recover.js')(pub({ email: 'owner-b@example.test' }, bad), null, { now: T0, recover: async () => { resets += 1; return { data: {} }; } })).statusCode, 200);
  assert.equal(resets, 2);
  // Blocking the same address again re-opens the same row rather than failing.
  assert.equal((await adminCall({ action: 'ip_block', ip: bad })).statusCode, 200);
  assert.equal(fake.rows('ip_blocks').length, 1); assert.equal(fake.rows('ip_blocks')[0].lifted_at, null);
});

test('block list: only an admin can change it', async () => {
  seed();
  const r = await fn('admin-account.js')(ev({ action: 'ip_block', ip: '198.51.100.23' }), null, { adminGate: async () => ({ admin: null, reason: 'not_admin' }) });
  assert.equal(r.statusCode, 403);
  assert.equal(fake.rows('ip_blocks').length, 0);
});

/* ------------------------------------------------------------------ signup (closed unless the owner opens it) */
test('signup while open: 3 an hour per connection then 429; the hidden field makes no account; no counts, no accounts', async () => {
  seed();
  const signup = fn('portal-signup.js');
  const form = (i) => ({ email: `new${i}@example.test`, password: 'long enough', business_name: 'Delta Detailing', owner_first_name: 'Dee', agree_terms: true });
  assert.equal((await signup(pub(form(0)))).statusCode, 410, 'closed by default: payment is the signup');
  process.env.PORTAL_SIGNUP = 'open';
  let made = 0;
  gotrue.signUp = async ({ email: addr, data }) => { made += 1; const id = crypto.randomUUID(); fake.rows('profiles').push({ id, email: addr }); assert.equal(data.source, 'signup'); return { data: { id, email: addr, identities: [{ id: 'i' }] } }; };
  try {
    for (let i = 0; i < 3; i++) assert.equal((await signup(pub(form(i)))).statusCode, 200);
    const fourth = await signup(pub(form(3)));
    assert.match(limited(fourth).message, /this connection/);
    assert.equal(made, 3);
    const bot = await signup(pub({ ...form(9), website: 'x' }, '198.51.100.5'));
    assert.equal(bot.statusCode, 200); assert.equal(parse(bot).confirm, true);
    assert.equal(made, 3, 'a bot gets the usual answer and no account');
    broken = 'down';
    assert.equal((await signup(pub(form(10), '198.51.100.6'))).statusCode, 503);
    broken = 'missing';
    assert.equal((await signup(pub(form(11), '198.51.100.7'))).statusCode, 503, 'signup never runs unlimited');
    assert.equal(made, 3);
  } finally { delete process.env.PORTAL_SIGNUP; gotrue.signUp = real.signUp; broken = null; }
});

/* ------------------------------------------------------------------ signed-in account changes (each one sends email) */
test('account: 5 password changes an hour, 3 email changes an hour, 5 two-step changes an hour; then 429 and no email', async () => {
  seed();
  const security = fn('account-security.js');
  const notes = [];
  let changed = 0;
  const deps = { now: T0, userFromToken: async () => userA(), notify: async (to, name) => { notes.push(name); }, gotrue: { adminUpdateUser: async () => { changed += 1; return { data: {} }; }, updateUser: async () => { changed += 1; return { data: {} }; } } };
  // Without a fresh sign-in check nothing is counted.
  assert.equal((await security(ev({ action: 'password', password: 'brand new pass' }), null, deps)).statusCode, 403);
  assert.equal(fake.rows('rate_events').length, 0);
  await mfa.grantStepUp(A, mfa.stepUpMethod(userA()), { db, now: T0 });
  for (let i = 0; i < 5; i++) assert.equal((await security(ev({ action: 'password', password: `brand new pass ${i}` }), null, deps)).statusCode, 200);
  const sixth = await security(ev({ action: 'password', password: 'one more' }), null, deps);
  const body = limited(sixth);
  assert.equal(body.error, 'rate_limited'); assert.match(body.message, /this account/); assert.ok(sixth.headers['Retry-After']);
  assert.equal(changed, 5); assert.equal(notes.filter((n) => n === 'passwordChanged').length, 5);

  for (let i = 0; i < 3; i++) assert.equal((await security(ev({ action: 'email', email: `moved${i}@example.test` }), null, deps)).statusCode, 200);
  limited(await security(ev({ action: 'email', email: 'moved3@example.test' }), null, deps));
  assert.equal(notes.filter((n) => n === 'emailChangeRequested').length, 3);

  // Two-step: new backup codes and turning it off share one limit.
  const enrolled = userA({ aal: 'aal2', mfa_enrolled: true, factors: [{ id: 'f1', status: 'verified', factor_type: 'totp' }] });
  const deps2 = { ...deps, userFromToken: async () => enrolled, gotrue: { ...deps.gotrue, adminDeleteFactor: async () => { changed += 1; return { data: {} }; } } };
  await mfa.grantStepUp(A, mfa.stepUpMethod(enrolled), { db, now: T0 });
  for (let i = 0; i < 5; i++) assert.equal((await security(ev({ action: 'backup_regenerate' }), null, deps2)).statusCode, 200);
  limited(await security(ev({ action: 'mfa_disable', factor_id: 'f1' }), null, deps2));
  assert.equal(notes.includes('mfaOff'), false);
  // Another account is not slowed down by this one.
  users.tok_b = { id: B, email: 'owner-b@example.test', aal: 'aal1', mfa_enrolled: false, factors: [] };
  await mfa.grantStepUp(B, mfa.stepUpMethod(users.tok_b), { db, now: T0 });
  assert.equal((await security(ev({ action: 'password', password: 'brand new pass' }, { token: 'tok_b' }), null, { ...deps, userFromToken: async () => users.tok_b })).statusCode, 200);
});

test('account changes carry on when the counts can\'t be read: a client is never locked out of their own account', async () => {
  seed();
  await mfa.grantStepUp(A, mfa.stepUpMethod(userA()), { db, now: T0 });
  broken = 'down';
  const r = await fn('account-security.js')(ev({ action: 'password', password: 'brand new pass' }), null, { now: T0, userFromToken: async () => userA(), notify: async () => {}, gotrue: { adminUpdateUser: async () => ({ data: {} }) } });
  assert.equal(r.statusCode, 200);
  broken = null;
});

/* ------------------------------------------------------------------ the data-request endpoints */
test('data export: 5 an hour per account, then 429 with a wait; the studio\'s own exports aren\'t limited', async () => {
  seed();
  const exportFn = fn('account-export.js');
  const deps = { now: T0, userFromToken: async () => userA() };
  await mfa.grantStepUp(A, mfa.stepUpMethod(userA()), { db, now: T0 });
  for (let i = 0; i < 5; i++) {
    const r = await exportFn(ev(null, { method: 'GET' }), null, deps);
    assert.equal(r.statusCode, 200, r.body);
  }
  const sixth = await exportFn(ev(null, { method: 'GET' }), null, deps);
  const body = limited(sixth);
  assert.match(body.message, /Try again in /); assert.ok(sixth.headers['Retry-After']);
  assert.equal(fake.rows('audit_log').filter((a) => a.kind === 'data.exported').length, 5);
  // 30 an hour per connection, across accounts: one shared connection can't pull exports without end.
  seed();
  await mfa.grantStepUp(A, mfa.stepUpMethod(userA()), { db, now: T0 });
  counted('account.export', 'ip:203.0.113.9', 30, T0 - 60000);
  limited(await exportFn(ev(null, { method: 'GET' }), null, deps));
  // An admin opening a client's export is not counted.
  seed();
  const admin = { id: ADM, email: 'admin@example.test', aal: 'aal2', mfa_enrolled: false, factors: [] };
  await mfa.grantStepUp(ADM, mfa.stepUpMethod(admin), { db, now: T0 });
  for (let i = 0; i < 7; i++) assert.equal((await exportFn(ev(null, { method: 'GET', token: 'tok_adm', q: { business: A } }), null, { now: T0, userFromToken: async () => admin })).statusCode, 200);
  assert.equal(fake.rows('rate_events').length, 0);
});

test('account deletion: 3 requests or take-backs a day, the fourth is refused and changes nothing', async () => {
  seed();
  const del = fn('account-delete.js');
  const stripeCalls = [], notes = [];
  const deps = { now: T0, userFromToken: async () => userA(), notify: async (to, name) => { notes.push(name); }, stripeRequest: async (m, p, params) => { stripeCalls.push(params); return { id: 'sub_a', status: 'active', current_period_end: Math.floor((T0 + 10 * DAY) / 1000) }; } };
  await mfa.grantStepUp(A, mfa.stepUpMethod(userA()), { db, now: T0 });
  // A request that wouldn't go through (no confirmation typed) is not counted.
  assert.equal((await del(ev({ action: 'request' }), null, deps)).statusCode, 400);
  assert.equal(fake.rows('rate_events').length, 0);
  assert.equal((await del(ev({ action: 'request', confirm: 'DELETE' }), null, deps)).statusCode, 200);
  assert.equal((await del(ev({ action: 'cancel' }), null, deps)).statusCode, 200);
  assert.equal((await del(ev({ action: 'request', confirm: 'DELETE' }), null, deps)).statusCode, 200);
  const before = { stripe: stripeCalls.length, notes: notes.length, studio: sent.length };
  const fourth = await del(ev({ action: 'cancel' }), null, deps);
  assert.match(limited(fourth).message, /this account/);
  assert.deepEqual({ stripe: stripeCalls.length, notes: notes.length, studio: sent.length }, before, 'the refused request reached neither Stripe nor anyone\'s inbox');
  assert.equal(fake.rows('deletion_requests').filter((d) => d.status === 'scheduled').length, 1, 'the scheduled deletion is still as the client left it');
  // The next day it is open again.
  assert.equal((await del(ev({ action: 'cancel' }), null, { ...deps, now: T0 + DAY + 1000 })).statusCode, 200);
});

/* ------------------------------------------------------------------ messages, requests, replies, files */
test('client messages, change requests, replies and file uploads: each is refused at its limit, not before', async () => {
  const cases = [
    { bucket: 'client.message', max: 20, call: () => fn('messages.js')(ev({ action: 'send', body: 'Could you swap the photo on the home page?' })), table: 'messages' },
    { bucket: 'client.request', max: 10, call: () => fn('submit-request.js')(ev({ type: 'text_edit', page: 'Home', details: 'Change the phone number in the footer.' })), table: 'requests' },
    { bucket: 'client.reply', max: 20, call: () => fn('request-thread.js')(ev({ action: 'post', request_id: '55555555-5555-4555-8555-555555555555', body: 'Looks good, thank you.' })), table: 'request_events' },
    { bucket: 'client.files', max: 30, call: () => fn('files.js')(ev({ action: 'register', items: [{ path: `${A}/photo.jpg`, name: 'photo.jpg', size: 1200, mime: 'image/jpeg' }] })), table: 'files' },
  ];
  for (const c of cases) {
    seed();
    fake.rows('requests').push({ id: '55555555-5555-4555-8555-555555555555', account_id: A, status: 'in_progress', type: 'text_edit', created_at: iso(Date.now() - DAY) });
    counted(c.bucket, `acct:${A}`, c.max - 1);
    const last = await c.call();
    assert.notEqual(last.statusCode, 429, `${c.bucket}: request ${c.max} of ${c.max} is still allowed (${last.body})`);
    assert.equal(fake.rows('rate_events').filter((r) => r.bucket === c.bucket).length, c.max, `${c.bucket}: it was counted`);
    const rowsBefore = fake.rows(c.table).length, mailBefore = sent.length;
    const over = await c.call();
    assert.equal(over.statusCode, 429, `${c.bucket}: request ${c.max + 1} is refused (${over.body})`);
    assert.match(parse(over).error, /That's a lot of requests from this account\. Try again in /);
    assert.equal(fake.rows(c.table).length, rowsBefore, `${c.bucket}: nothing was stored`);
    assert.equal(sent.length, mailBefore, `${c.bucket}: nothing was emailed`);
  }
});

/* ------------------------------------------------------------------ lead alerts */
const carone = (over = {}, i = 0) => ({
  id: `sub_${i}_${Math.random().toString(36).slice(2)}`, form_name: 'carone-quote', site_url: 'https://caronecarellc.com', created_at: new Date().toISOString(),
  data: { name: 'Maria Lopez', contact: `maria${i}@example.com`, service: 'Pressure washing', details: 'Driveway and sidewalk, two-car garage.', ...over },
});
const forward = (payload) => fn('form-forward.js')({ httpMethod: 'POST', headers: {}, queryStringParameters: null, body: JSON.stringify(payload) });
const toOwner = () => sent.filter((m) => m.to !== OWNER);
const toStudio = () => sent.filter((m) => m.to === OWNER);

test('lead alerts: certain spam is kept from the owner, stored as spam, and the studio is told', async () => {
  seed();
  const ok = await forward(carone());
  assert.equal(parse(ok).ownerNotified, true);
  assert.equal(toOwner().length, 1); assert.equal(toStudio().length, 1);
  sent = [];
  // The hidden field no person fills in.
  const bot = await forward(carone({ 'bot-field': 'http://spam.example' }, 1));
  assert.equal(bot.statusCode, 200); assert.equal(parse(bot).held, 'spam'); assert.equal(parse(bot).ownerNotified, false);
  assert.equal(toOwner().length, 0, 'the owner never sees it');
  assert.equal(toStudio().length, 1); assert.match(toStudio()[0].subject, /^Held as spam/);
  assert.match(toStudio()[0].text, /Maria Lopez/, 'the studio can still read it, in case it was a person');
  // Three links in the message.
  sent = [];
  const links = await forward(carone({ details: 'Buy now https://a.example https://b.example https://c.example' }, 2));
  assert.equal(parse(links).held, 'spam'); assert.equal(toOwner().length, 0);
  const stored = fake.rows('leads');
  assert.equal(stored.length, 3, 'every submission is stored, held or not');
  assert.deepEqual(stored.map((l) => l.classification), ['real', 'spam', 'spam']);
});

test('lead alerts: the "held as spam" notes stop at 10 an hour per form, so a spam run can\'t bury the studio inbox', async () => {
  seed();
  for (let i = 0; i < 12; i++) await forward(carone({ 'bot-field': 'x' }, i));
  assert.equal(toOwner().length, 0);
  assert.equal(toStudio().length, 10);
  assert.equal(fake.rows('leads').length, 12);
});

test('lead alerts: 30 an hour on one form, then the owner\'s alerts pause, the studio is told once, and every submission is still kept', async () => {
  seed();
  counted('form.alert', 'key:carone-quote', 29);
  const last = await forward(carone({}, 30));
  assert.equal(parse(last).ownerNotified, true, 'alert 30 of 30 still goes');
  sent = [];
  const over = await forward(carone({}, 31));
  assert.equal(over.statusCode, 200); assert.equal(parse(over).held, 'flood'); assert.equal(parse(over).ownerNotified, false);
  assert.equal(toOwner().length, 0);
  assert.equal(toStudio().length, 1);
  assert.match(toStudio()[0].subject, /^Lead alerts paused for an hour/);
  assert.match(toStudio()[0].text, /more than 30 in an hour/);
  await forward(carone({}, 32)); await forward(carone({}, 33));
  assert.equal(sent.length, 1, 'told once an hour, not once per submission');
  assert.equal(fake.rows('leads').length, 4, 'nothing is lost: all four are on the client\'s record');
  // Another client's form is untouched.
  sent = [];
  const other = await forward({ id: 'sub_lincoln', form_name: 'sunstead-inquiry', site_url: 'https://sunsteadstudio.com', data: { name: 'Pat', email: 'pat@example.com', message: 'I run a roofing company and need a site.' } });
  assert.equal(parse(other).ownerNotified, true); assert.equal(sent.length, 1);
});

test('lead alerts: one sender gets 5 alerts an hour through; the sixth waits', async () => {
  seed();
  for (let i = 0; i < 5; i++) assert.equal(parse(await forward(carone({ contact: 'keen@example.com', details: `Message number ${i}` }, 0))).ownerNotified, true);
  assert.equal(toOwner().length, 5);
  const sixth = await forward(carone({ contact: 'keen@example.com', details: 'One more' }, 0));
  assert.equal(parse(sixth).held, 'flood');
  assert.equal(toOwner().length, 5);
  assert.match(toStudio()[toStudio().length - 1].text, /more than 5 in an hour from one sender/);
  // Someone else writing to the same business is not held up.
  assert.equal(parse(await forward(carone({}, 77))).ownerNotified, true);
});

test('lead alerts never wait on the counts: if they can\'t be read, the alert goes', async () => {
  seed();
  broken = 'down';
  const r = await forward(carone());
  assert.equal(parse(r).ownerNotified, true); assert.equal(toOwner().length, 1);
  broken = null;
});

/* ------------------------------------------------------------------ the spam score */
test('spam score: real enquiries score 0; the hidden field, links, spam wording and stacked soft signs are held', () => {
  const real = [
    { name: 'Maria Lopez', contact: 'maria@example.com', service: 'Pressure washing', details: 'Driveway and sidewalk, two-car garage.' },
    { name: 'Krzysztof Schwartz', email: 'k.schwartz@gmail.com', message: 'Need a quote for a metal railing. See https://photos.example/railing for the stairs.' },
    { name: 'Nguyen Plumbing', email: 'office@nguyenplumbing.com', details: 'Website for our shop, 6 pages. Call 813 after 3.' },
    { name: 'McKnight Strength Rhythms', email: 'hello@mcknight.fit', details: 'New gym site.' },
  ];
  for (const d of real) assert.equal(spam.score(d).spam, false, JSON.stringify(d));
  assert.equal(spam.score(real[0]).score, 0);
  assert.equal(spam.score({ ...real[0], 'bot-field': 'x' }).score, 100);
  assert.equal(spam.score({ ...real[0], details: 'https://a.example https://b.example https://c.example' }).spam, true);
  assert.equal(spam.score({ name: 'SEO Team', email: 'grow@agency.example', message: 'We offer guaranteed first page ranking and backlinks for your site' }).spam, true);
  // Soft signs alone don't hold a message; together they do.
  assert.equal(spam.score({ name: 'Jo', email: 'jo@mailinator.com', message: 'Can you clean my roof next week?' }).spam, false);
  const stacked = spam.score({ name: 'xKqZpRtWv', email: 'a@mailinator.com', message: 'hello https://x.example' });
  assert.equal(stacked.spam, true); assert.ok(stacked.score >= spam.THRESHOLD); assert.ok(stacked.reasons.length >= 3);
  assert.equal(spam.score({ name: 'A', message: '<a href="https://x.example">click</a> [url=https://y.example]y[/url]' }).spam, true);
  assert.equal(spam.score(null).spam, false);
});

/* ------------------------------------------------------------------ fake accounts */
const hook = (record, deps = {}) => fn('profile-created.js')({ httpMethod: 'POST', headers: { 'x-webhook-secret': process.env.PROFILE_WEBHOOK_SECRET }, body: JSON.stringify({ type: 'INSERT', record }) }, null, { now: Date.now(), adminGetUser: async () => ({ data: { user_metadata: {} } }), ...deps });
const fresh = (over = {}) => ({ id: crypto.randomUUID(), email: 'dana@danasdetailing.com', business_name: 'Dana\'s Detailing', owner_first_name: 'Dana', account_type: 'free', is_admin: false, ...over });

test('fake-account score: accounts we made score 0; one that appears while signup is closed is suspect', () => {
  const acct = { email: 'dana@danasdetailing.com', business_name: 'Dana\'s Detailing', owner_first_name: 'Dana' };
  for (const source of ['checkout', 'preview', 'comp']) assert.deepEqual(fakeAccount.score(acct, { source }), { score: 0, suspect: false, reasons: [] });
  const closed = fakeAccount.score(acct, { source: null, signupOpen: false });
  assert.equal(closed.suspect, true); assert.match(closed.reasons.join(' '), /signup is closed/i);
  assert.equal(fakeAccount.score(acct, { source: 'signup', signupOpen: true }).suspect, false, 'a normal signup while signup is open is left alone');
  assert.equal(fakeAccount.score({ email: 'x@mailinator.com', business_name: 'Dana\'s Detailing', owner_first_name: 'Dana' }, { source: 'signup', signupOpen: true }).suspect, true);
  assert.equal(fakeAccount.score({ email: 'q8z7x2k9@example.com', business_name: 'xKqZpRtWv', owner_first_name: 'Zxqvbn' }, { source: 'signup', signupOpen: true }).suspect, true);
  // A web address typed as the business name isn't enough on its own (owners do that); with a machine-made email it is.
  assert.equal(fakeAccount.score({ email: 'joe@joesplumbing.example', business_name: 'www.joesplumbing.example', owner_first_name: 'Joe' }, { source: 'signup', signupOpen: true }).suspect, false);
  assert.equal(fakeAccount.score({ email: 'user84736251@example.com', business_name: 'Visit https://spam.example now', owner_first_name: 'Al' }, { source: 'signup', signupOpen: true }).suspect, true);
  assert.equal(fakeAccount.score(acct, { source: 'signup', signupOpen: true, recentCount: 3 }).score, 40);
  assert.ok(fakeAccount.SUSPECT > 40, 'a burst alone flags nobody');
});

test('new account outside checkout: flagged for the owner, no welcome email, one note to the studio', async () => {
  seed();
  const r = fresh({ email: 'stranger@example.com' });
  fake.rows('profiles').push(r);
  const out = await hook(r);
  assert.equal(out.statusCode, 200);
  assert.deepEqual([parse(out).sent, parse(out).suspect], [false, true]);
  assert.equal(sent.filter((m) => m.to === 'stranger@example.com').length, 0, 'a stranger\'s address gets nothing from us');
  assert.equal(toStudio().length, 1); assert.match(toStudio()[0].subject, /^New account to check: stranger@example\.com/);
  const flag = fake.rows('risk_flags')[0];
  assert.equal(flag.source_id, `fake:${r.id}`); assert.equal(flag.kind, 'other'); assert.match(flag.detail, /No welcome email was sent/);
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'account.suspect' && a.outcome === 'held'));
  // The same webhook delivered twice doesn't make a second flag.
  await hook(r);
  assert.equal(fake.rows('risk_flags').length, 1);
});

test('new account: one we made (paid checkout, or the owner\'s invite) is never flagged, whatever it claims about itself', async () => {
  seed();
  // Paid checkout: the server left its marker just before making the account.
  const paid = fresh({ email: 'paid@example.com' });
  await fakeAccount.mark(db, paid.email);
  let out = await hook(paid, { adminGetUser: async () => ({ data: { user_metadata: { source: 'checkout' } } }) });
  assert.equal(parse(out).checkout, true);
  assert.equal(sent.length, 0, 'stripe-webhook sends that client their email; nothing goes from here');
  // The owner's complimentary invite.
  const comp = fresh({ email: 'friend@example.com', account_type: 'free' });
  out = await hook(comp, { adminGetUser: async () => ({ data: { invited_at: new Date().toISOString(), user_metadata: {} } }) });
  assert.equal(parse(out).suspect, undefined); assert.equal(fake.rows('risk_flags').length, 0);
  assert.equal(sent.filter((m) => m.to === comp.email).length, 0);
  // A stranger who writes "checkout" into their own account details gets no such pass.
  sent = [];
  const liar = fresh({ email: 'liar@example.com' });
  out = await hook(liar, { adminGetUser: async () => ({ data: { user_metadata: { source: 'checkout', comp: 'true' } } }) });
  assert.equal(parse(out).suspect, true);
  assert.equal(fake.rows('risk_flags').length, 1);
  assert.equal(sent.filter((m) => m.to === liar.email).length, 0);
});

test('new accounts: the "new signup" notes stop at 5 an hour; the flags carry the rest. Before the migration nothing changes', async () => {
  seed();
  for (let i = 0; i < 8; i++) await hook(fresh({ email: `wave${i}@example.com` }));
  assert.equal(toStudio().length, 5);
  assert.equal(fake.rows('risk_flags').length, 8, 'every one is still flagged');
  // The marker can't be read (no table yet): it behaves as it always did.
  seed(); broken = 'missing';
  const legacy = fresh({ email: 'early@example.com' });
  const out = await hook(legacy, { adminGetUser: async () => ({ data: { user_metadata: { source: 'checkout' } } }) });
  assert.equal(parse(out).checkout, true);
  assert.equal(fake.rows('risk_flags').length, 0);
  broken = null;
});

test('signup open: an ordinary new account gets its welcome; the hook refuses a wrong secret', async () => {
  seed();
  process.env.PORTAL_SIGNUP = 'open';
  try {
    const r = fresh();
    fake.rows('profiles').push(r);
    const out = await hook(r, { adminGetUser: async () => ({ data: { user_metadata: { source: 'signup' } } }) });
    assert.equal(parse(out).suspect, undefined);
    assert.equal(sent.filter((m) => m.to === r.email).length, 1, 'the free-account welcome from the approved pack');
    assert.equal(fake.rows('risk_flags').length, 0);
  } finally { delete process.env.PORTAL_SIGNUP; }
  const bad = await fn('profile-created.js')({ httpMethod: 'POST', headers: { 'x-webhook-secret': 'wrong' }, body: '{}' }, null, {});
  assert.equal(bad.statusCode, 401);
});

test('the owner\'s two answers to a flagged account: "It\'s real" sends the held welcome; "Remove" is fenced', async () => {
  seed();
  const r = fresh({ email: 'maybe@example.com' });
  fake.rows('profiles').push(r);
  await hook(r);
  sent = [];
  // It's real.
  let out = await adminCall({ action: 'suspect_real', account_id: r.id });
  assert.equal(out.statusCode, 200, out.body); assert.equal(parse(out).welcome, 'sent');
  assert.equal(sent.filter((m) => m.to === r.email).length, 1);
  assert.ok(fake.rows('risk_flags')[0].resolved_at); assert.equal(fake.rows('risk_flags')[0].resolved_by, 'admin@example.test');
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'account.suspect_cleared'));
  assert.equal((await adminCall({ action: 'suspect_real', account_id: r.id })).statusCode, 409, 'nothing left to answer');

  // Remove: only a flagged account with no plan and no payments, and only with its email sent back.
  const junk = fresh({ email: 'junk@example.com' });
  fake.rows('profiles').push(junk);
  await hook(junk);
  assert.equal((await adminCall({ action: 'suspect_remove', account_id: junk.id })).statusCode, 422, 'the email must be repeated');
  assert.equal((await adminCall({ action: 'suspect_remove', account_id: junk.id, confirm_email: 'other@example.com' })).statusCode, 422);
  assert.ok(fake.rows('profiles').find((p) => p.id === junk.id));
  assert.equal((await adminCall({ action: 'suspect_remove', account_id: A, confirm_email: 'owner-a@example.test' })).statusCode, 409, 'a paying client has no flag and is never removed here');
  // A flagged account that has since paid is refused too.
  const paid = fresh({ email: 'paid-later@example.com' });
  fake.rows('profiles').push(paid);
  await hook(paid);
  Object.assign(fake.rows('profiles').find((p) => p.id === paid.id), { stripe_customer_id: 'cus_x', plan: 'core', plan_status: 'active', account_type: 'paid' });
  out = await adminCall({ action: 'suspect_remove', account_id: paid.id, confirm_email: paid.email });
  assert.equal(out.statusCode, 409); assert.match(parse(out).error, /plan or a payment/);
  assert.ok(fake.rows('profiles').find((p) => p.id === paid.id));
  // An admin account can't be removed even if someone flags it.
  fake.rows('risk_flags').push({ id: 'flag_adm', kind: 'other', source_id: `fake:${ADM}`, business_id: ADM, resolved_at: null });
  assert.equal((await adminCall({ action: 'suspect_remove', account_id: ADM, confirm_email: 'admin@example.test' })).statusCode, 422);
  out = await adminCall({ action: 'suspect_remove', account_id: junk.id, confirm_email: 'JUNK@example.com' });
  assert.equal(out.statusCode, 200, out.body);
  assert.equal(fake.rows('profiles').find((p) => p.id === junk.id), undefined);
  assert.ok(fake.rows('risk_flags').find((f) => f.source_id === `fake:${junk.id}`).resolved_at);
  assert.ok(fake.rows('audit_log').find((a) => a.kind === 'account.suspect_removed' && a.outcome === 'done' && a.target === 'junk@example.com'));
});

/* ------------------------------------------------------------------ what the Security view reads */
test('Security view data: the block list, every limit in words, the limits hit in the last day, accounts to check', async () => {
  seed();
  const { security } = require('../netlify/lib/admin-security');
  const junk = fresh({ email: 'junk@example.com' });
  fake.rows('profiles').push(junk);
  await hook(junk);
  await adminCall({ action: 'ip_block', ip: '198.51.100.23', reason: 'test' });
  const now = Date.now();
  for (let i = 0; i < 7; i++) await abuse.gate(null, 'auth.recover', { ip: '198.51.100.99', email: `p${i}@example.test` }, { db, now });
  fake.rows('audit_log').forEach((a) => { a.at = a.at || iso(now); });
  const s = await security({ id: ADM, mfa_enrolled: false }, { db, now });
  assert.equal(s.abuse.available, true);
  assert.deepEqual(s.abuse.blocks.map((b) => b.ip), ['198.51.100.23']);
  assert.equal(s.abuse.limits.length, Object.keys(abuse.LIMITS).length);
  assert.equal(s.abuse.limited.length, 1);
  assert.equal(s.abuse.limited[0].ip, '198.51.100.99');
  assert.match(s.abuse.limited[0].detail, /^auth\.recover: more than 5 in an hour from this connection/);
  assert.deepEqual(s.abuse.suspects.map((p) => [p.email, p.id]), [['junk@example.com', junk.id]]);
  assert.doesNotMatch(s.abuse.suspects[0].why, /No welcome email/);
  // Before the migration the section says so instead of failing.
  broken = 'missing';
  const early = await security({ id: ADM }, { db, now });
  assert.equal(early.abuse.available, false); assert.deepEqual(early.abuse.blocks, []);
  broken = null;
});

/* ------------------------------------------------------------------ nothing that sends email is left unguarded */
test('every function that can send email is limited, admin-only, signed, or runs on a schedule', () => {
  const GUARD = {
    'account-delete.js': 'limit', 'account-security.js': 'limit', 'auth-login.js': 'lockout', 'auth-mfa.js': 'lockout', 'auth-recover.js': 'limit',
    'files.js': 'limit', 'gbp-profile.js': 'limit', 'messages.js': 'limit', 'plan-cancel.js': 'limit', 'portal-signup.js': 'limit', 'preview.js': 'limit',
    'request-thread.js': 'limit', 'submit-request.js': 'limit', 'form-forward.js': 'limit', 'profile-created.js': 'secret',
    'admin-account.js': 'admin', 'admin-client.js': 'admin', 'admin-snapshot.js': 'admin', 'admin-update-request.js': 'admin', 'fleet-control.js': 'admin', 'autopilot-admin.js': 'admin', 'fleet-admin.js': 'admin',
    'stripe-webhook.js': 'signed', 'retell-webhook.js': 'signed', 'autopilot-tap.js': 'signed', 'autopilot-reply.js': 'secret', 'fleet-sync.js': 'signed',
    'email-run.js': 'schedule', 'fleet-outbox-run.js': 'schedule', 'privacy-run.js': 'schedule', 'report-run.js': 'schedule', 'autopilot-run.js': 'schedule',
    'billing-guard-run.js': 'schedule', 'google-pull-run.js': 'schedule', 'admin-snapshot-run.js': 'schedule', 'site-check-run.js': 'schedule', 'fleet-pods-run.js': 'schedule', 'health-check-run.js': 'schedule',
  };
  const PROOF = {
    limit: /abuse\)?\.(gate|decide)\(|rate\.check\(/,
    lockout: /guard\.(check|record)\(/,
    admin: /adminGate|requireAdmin|is_admin/,
    signed: /signature|verifySignature|timingSafeEqual|verify\(/i,
    secret: /secretMatches|SECRET/,
  };
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  const dir = path.join(ROOT, 'netlify', 'functions');
  const senders = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).filter((f) => /sendEmail|mailer\.|notify\(|triggers\.|autopilot\.send|send\(\{/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.ok(senders.length >= 15, `${senders.length} functions send email`);
  for (const f of senders) {
    const kind = GUARD[f];
    assert.ok(kind, `${f} sends email but isn't classified here: add its guard, then add it to this list`);
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    if (kind === 'schedule') assert.match(toml, new RegExp(`\\[functions\\."?${f.replace('.js', '')}"?\\][^\\[]*schedule`), `${f} should be a scheduled function`);
    else assert.match(src, PROOF[kind], `${f} should carry its ${kind} check`);
  }
  // The four client endpoints and the data-request endpoints name their own bucket.
  for (const [f, bucket] of Object.entries({ 'messages.js': 'client.message', 'submit-request.js': 'client.request', 'request-thread.js': 'client.reply', 'files.js': 'client.files', 'gbp-profile.js': 'client.gbp', 'account-export.js': 'account.export', 'account-delete.js': 'account.delete', 'plan-cancel.js': 'plan.cancel', 'auth-recover.js': 'auth.recover', 'portal-signup.js': 'auth.signup', 'form-forward.js': 'form.alert' })) {
    assert.ok(fs.readFileSync(path.join(dir, f), 'utf8').includes(`'${bucket}'`), `${f} uses ${bucket}`);
  }
});

test('the sign-in page asks our function for a reset, never Supabase directly, and carries the hidden field', () => {
  const html = fs.readFileSync(path.join(ROOT, 'portal', 'index.html'), 'utf8');
  assert.match(html, /SS\.api\('auth-recover'/);
  assert.doesNotMatch(html, /auth\.resetPasswordForEmail\(/, 'the page itself never calls Supabase for a reset');
  assert.match(html, /id="resetSite"/);
});
