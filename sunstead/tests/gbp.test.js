// The Google Business Profile card (Dec 14, 2026). What this file proves, with no network and no real email:
//   - the client's card has three steps, and the third ("Done, we're managing it") is reached only when
//     Sunstead confirms Manager access on its own end, or a daily pull reads the profile. Nothing a
//     client can send reaches it.
//   - Sunstead is a Manager, never an Owner: an Owner answer is refused and written to the audit trail
//   - a service-area business is never asked for, and never stores, a street address
//   - names, services and descriptions stuffed with towns or sales words are refused
//   - the saves are limited (the limit triggers) and the "Manager added" note goes to the studio once
//   - before the migration has run there is no card, and nothing breaks
//   - the Lincoln and Carone packs hold only what each website says; the rest is asked for
// Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { makeFakeDb } = require('./helpers/fake-db');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

process.env.SITE_URL = 'https://sunsteadstudio.com';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'service';

const fake = makeFakeDb({ unique: { gbp_profiles: [['business_id']] } });
const sb = require('../netlify/lib/supabase');
// noTable: the finish migration hasn't run, so gbp_profiles doesn't exist.
let noTable = false;
sb.db = async (method, p, opts) => {
  if (noTable && /^gbp_profiles\b/.test(p)) throw Object.assign(new Error('Could not find the table \'public.gbp_profiles\' in the schema cache'), { status: 404, code: 'PGRST205' });
  return fake.db(method, p, opts);
};
let users = {};
const profileRow = (id) => fake.rows('profiles').find((p) => p.id === id) || null;
sb.userFromToken = async (t) => users[t] || null;
sb.getProfile = async (id) => profileRow(id);
sb.updateProfile = async (id, patch) => Object.assign(profileRow(id), patch);

const email = require('../netlify/lib/email');
const { OWNER } = email;
let sent = [];
email.sendEmail = async (msg) => { sent.push(msg); return { id: `re_${sent.length}` }; };

const G = require('../portal/lib/gbp-core.js');
const P = require('../portal/lib/plan-core.js');
const abuse = require('../netlify/lib/abuse');
const gbp = require('../netlify/lib/gbp');
const { packs } = require('../netlify/lib/gbp-packs');
const gbpProfile = require('../netlify/functions/gbp-profile.js');
const adminClient = require('../netlify/functions/admin-client.js');
const consoleLib = require('../netlify/lib/admin-console.js');
const packScript = require('../scripts/gbp-pack.cjs');

const OWN = '11111111-1111-4111-8111-111111111111';
const ADM = '22222222-2222-4222-8222-222222222222';
const LIN = '33333333-3333-4333-8333-333333333333';
const client = (over = {}) => ({ id: OWN, email: 'sam@bayside.example', business_name: 'Bayside Barber', owner_first_name: 'Sam', phone: '8135550142', domain: 'bayside.example',
  plan: 'core', plan_status: 'active', account_type: 'paid', is_admin: false, ...over });
const DETAILS = { name: 'Bayside Barber', category: 'Barber shop', services: ['Haircuts', 'Beard trims'], phone: '8135550142', website: 'bayside.example',
  location_type: 'storefront', address: { line1: '12 Main St', city: 'Tampa', state: 'FL', zip: '33602' }, service_areas: [], hours: { mode: 'none' },
  description: 'Bayside Barber cuts hair for men and kids. Walk in or book ahead.', owner_google_email: 'sam.bayside@gmail.com', has_existing: 'no' };

const ev = (token, body, qs) => ({ httpMethod: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, 'x-nf-client-connection-ip': '203.0.113.9' }, queryStringParameters: qs || {}, body: body === undefined ? null : JSON.stringify(body) });
const asClient = async (body, qs) => { const r = await gbpProfile.handler(ev('tok_own', body, qs)); return [r.statusCode, JSON.parse(r.body)]; };
const asAdmin = async (body) => { const r = await adminClient.handler(ev('tok_adm', { business_id: OWN, ...body })); return [r.statusCode, JSON.parse(r.body)]; };
const row = (id = OWN) => fake.rows('gbp_profiles').find((r) => r.business_id === id);
const audits = (kind) => fake.rows('audit_log').filter((a) => a.kind === kind);

beforeEach(() => {
  fake.reset(); sent = []; noTable = false;
  fake.rows('profiles').push(client(), { id: ADM, email: 'admin@example.com', plan: null, plan_status: 'none', is_admin: true });
  users = { tok_own: { id: OWN, email: 'sam@bayside.example' }, tok_adm: { id: ADM, email: 'admin@example.com' } };
});

/* ------------------------------------------------------------------ the three steps */
test('six statuses, three steps: only Sunstead\'s confirmation or a working pull reaches "Done"', () => {
  assert.deepEqual(G.STEPS, ['Confirm your details', 'Verify with Google', 'Done, we\'re managing it']);
  const at = '2026-12-14T15:00:00Z';
  const cases = [
    [{}, {}, 'not_started', 1],
    [{ details_confirmed_at: at }, {}, 'info_complete', 2],
    [{ details_confirmed_at: at, verifying_at: at }, {}, 'verification_pending', 2],
    [{ details_confirmed_at: at, verifying_at: at, manager_added_at: at }, {}, 'manager_invited', 2],
    [{ details_confirmed_at: at, manager_added_at: at, manager_confirmed_at: at }, {}, 'connected', 3],
    [{ details_confirmed_at: at, manager_confirmed_at: at, on_site_at: at }, {}, 'live_on_site', 3],
    [{ details_confirmed_at: at }, { gbp_status: 'connected' }, 'connected', 3],
    [{ details_confirmed_at: at, manager_confirmed_at: at }, { gbp_status: 'error' }, 'access_lost', 3],
  ];
  for (const [r, conn, status, step] of cases) {
    assert.equal(G.status(r, conn), status);
    assert.equal(G.clientStep(status), step);
    assert.equal(G.card(status).title, status === 'access_lost' ? 'Google access stopped working' : G.STEPS[step - 1]);
  }
  // The client saying "I added you" is step 2, in words that don't claim more.
  const waiting = G.card('manager_invited');
  assert.equal(waiting.done, false);
  assert.match(waiting.line, /checking the Manager invite on our end/);
  assert.equal(G.card('access_lost').done, false);
  // On site without manager access is not "live on site".
  assert.equal(G.status({ details_confirmed_at: at, on_site_at: at }, {}), 'info_complete');
});

test('the sentences: 30 to 60 days and no promise; Manager, not Owner; real reviews only', () => {
  assert.match(G.EXPECT, /first 30 to 60 days are quiet/);
  assert.match(G.EXPECT, /nobody can promise/);
  assert.match(G.MANAGER_RULE, /^Choose Manager, not Owner\./);
  assert.match(G.MANAGER_RULE, /remove us at any time/);
  assert.match(G.REVIEWS_RULE, /never write, buy or trade reviews/);
  const all = [G.EXPECT, G.MANAGER_RULE, G.REVIEWS_RULE, G.VERIFY_RULE, ...Object.keys(G.STATUS_WORDS).map((s) => G.card(s).line)].join(' ');
  assert.doesNotMatch(all, /rank|more calls|more leads|guarantee|first page|text message|\bSMS\b/i);
  for (const url of Object.values(G.LINKS)) assert.match(url, /^https:\/\/(business|support)\.google\.com\//);
});

/* ------------------------------------------------------------------ the details */
test('details: a complete storefront passes; an empty one names every missing answer', () => {
  const v = G.validate(DETAILS, { final: true, managerEmail: OWNER, accountName: 'Bayside Barber' });
  assert.equal(v.ok, true); assert.deepEqual(v.warnings, []);
  assert.equal(v.clean.phone, '(813) 555-0142');
  assert.equal(v.clean.website, 'https://bayside.example');
  const empty = G.validate({ name: 'Bayside Barber' }, { final: true });
  assert.deepEqual(Object.keys(empty.errors).sort(), ['category', 'description', 'has_existing', 'hours', 'location_type', 'owner_google_email', 'phone', 'services']);
  // A draft checks only what is filled in.
  assert.equal(G.validate({ name: 'Bayside Barber' }, {}).ok, true);
  assert.equal(G.missing({}).length, 9);
});

test('a service-area business never stores a street address, even when one is sent', () => {
  const v = G.validate({ ...DETAILS, location_type: 'service_area', service_areas: ['Hillsborough County'], address: { line1: '9 Home Rd', city: 'Tampa', state: 'FL', zip: '33602' } }, { final: true, managerEmail: OWNER });
  assert.equal(v.ok, true);
  assert.equal(v.clean.address, null);
  assert.doesNotMatch(JSON.stringify(v.clean), /9 Home Rd/);
  const pack = G.pack(v.clean, { managerEmail: OWNER });
  const fields = pack.steps.find((s) => s.key === 'details').fields;
  assert.equal(fields.find((f) => f.label === 'Address'), undefined);
  assert.match(fields.find((f) => f.label === 'Location').note, /home address stays off your profile/);
  // No areas named: it can't be confirmed, because a service-area profile with no areas is empty.
  assert.ok(G.validate({ ...DETAILS, location_type: 'service_area', service_areas: [] }, { final: true }).errors.service_areas);
  // A storefront needs its address.
  assert.ok(G.validate({ ...DETAILS, address: {} }, { final: true }).errors.address);
});

test('stuffing is refused: towns in services, links and repeated towns in the description, extras in the name', () => {
  const bad = G.validate({ ...DETAILS, name: 'Bayside Barber | Tampa', services: ['Haircuts Tampa', 'Best fades'], description: 'Barber in Tampa. http://example.com' }, { final: true, managerEmail: OWNER });
  assert.match(bad.errors.name, /real business name only/);
  assert.match(bad.errors.services, /no towns or sales words/);
  assert.match(bad.errors.description, /links/);
  const repeat = G.validate({ ...DETAILS, description: 'Tampa barber. Best Tampa cuts. Tampa fades for Tampa.' }, { final: true });
  assert.ok(repeat.errors.description, 'a town named over and over is refused');
  assert.ok(G.validate({ ...DETAILS, name: 'Bayside Barber near me' }, { final: true }).errors.name);
  assert.ok(G.validate({ ...DETAILS, description: 'x'.repeat(G.MAX.description + 1) }, { final: true }).errors.description);
  // The owner of the profile is the client: Sunstead's own address can't be entered as the owner.
  assert.match(G.validate({ ...DETAILS, owner_google_email: OWNER.toUpperCase() }, { final: true, managerEmail: OWNER }).errors.owner_google_email, /Sunstead's address/);
  // A name that differs from the account is a warning for the owner to check, not a refusal.
  const differs = G.validate({ ...DETAILS, name: 'Bayside Barbers' }, { final: true, accountName: 'Bayside Barber' });
  assert.equal(differs.ok, true); assert.equal(differs.warnings.length, 1);
});

test('the pack: five steps, verification is the client\'s, and the invite is Manager to the studio address', () => {
  const pack = G.pack(DETAILS, { managerEmail: OWNER });
  assert.deepEqual(pack.steps.map((s) => s.key), ['signin', 'find', 'details', 'verify', 'manager']);
  const manager = pack.steps[4];
  assert.equal(manager.fields.find((f) => f.label === 'Email to invite').copy, OWNER);
  assert.deepEqual(manager.fields.find((f) => f.label === 'Access').lines, ['Manager']);
  assert.match(pack.steps[3].text.join(' '), /can't do this step for you|Only you|Sunstead can never/i);
  assert.deepEqual(pack.unknown, []);
  const html = G.packHtml(pack, (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), { state: { verifying: true } });
  assert.match(html, /Verification started/);
  assert.match(html, /data-gbp-act="manager_added"/);
  assert.doesNotMatch(html, /data-gbp-act="verifying"/, 'a ticked step loses its button');
  // What isn't known is marked, never filled in.
  const thin = G.pack({ name: 'Bayside Barber' }, { managerEmail: OWNER });
  assert.ok(thin.unknown.includes('Phone') && thin.unknown.includes('Hours'));
  assert.match(G.packHtml(thin, String, { buttons: false }), /Needs your answer/);
});

/* ------------------------------------------------------------------ the client's function */
test('client: starts at step 1 from the account\'s own facts, and needs a sign-in and an active plan', async () => {
  assert.equal((await gbpProfile.handler(ev('nope'))).statusCode, 401);
  const [s, d] = await asClient();
  assert.equal(s, 200);
  assert.equal(d.card.step, 1); assert.equal(d.status, 'not_started');
  assert.equal(d.details.name, 'Bayside Barber');
  assert.equal(d.details.website, 'https://bayside.example');
  assert.equal(d.managerEmail, OWNER);
  assert.equal(d.pack, undefined, 'the pack appears once the details are confirmed');
  assert.equal(fake.rows('gbp_profiles').length, 0, 'looking writes nothing');
  profileRow(OWN).plan_status = 'cancelled';
  const [locked] = await asClient();
  assert.equal(locked, 403);
});

test('client: confirm, start verification, say the invite is sent. The card stays on step 2 and the studio is told once', async () => {
  let [s, d] = await asClient({ action: 'confirm', details: { name: 'Bayside Barber' } });
  assert.equal(s, 422); assert.ok(d.fields.phone);
  assert.equal(row(), undefined, 'a refused confirm saves nothing');
  [s, d] = await asClient({ action: 'verifying' });
  assert.equal(s, 409, 'the details come first');

  [s, d] = await asClient({ action: 'confirm', details: DETAILS });
  assert.equal(s, 200); assert.equal(d.status, 'info_complete'); assert.equal(d.card.step, 2);
  assert.equal(d.pack.steps.length, 5);
  assert.equal(row().details_confirmed_by, 'sam@bayside.example');

  [s, d] = await asClient({ action: 'verifying' });
  assert.equal(d.status, 'verification_pending');
  [s, d] = await asClient({ action: 'manager_added' });
  assert.equal(d.status, 'manager_invited'); assert.equal(d.card.step, 2); assert.equal(d.card.done, false);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, OWNER);
  assert.match(sent[0].subject, /Bayside Barber says the Manager invite is sent/);
  assert.match(sent[0].text, /If it says Owner, ask them to change it to Manager/);
  assert.match(sent[0].text, new RegExp(`/portal/admin\\.html#/clients/${OWN}`));
  await asClient({ action: 'manager_added' });
  assert.equal(sent.length, 1, 'pressing it again sends nothing');
  assert.equal(audits('gbp.manager_added').length, 1);

  [s, d] = await asClient({ action: 'undo', what: 'manager_added' });
  assert.equal(d.status, 'verification_pending');
  [s] = await asClient({ action: 'undo', what: 'details' });
  assert.equal(s, 422);
});

test('a client can\'t mark the profile connected, whatever they send', async () => {
  await asClient({ action: 'confirm', details: DETAILS });
  for (const body of [{ action: 'connected' }, { action: 'manager_confirmed' }, { action: 'gbp_manager', role: 'manager' }]) {
    const [s] = await asClient(body);
    assert.equal(s, 422, JSON.stringify(body));
  }
  // Extra fields ride along with a real action and are dropped.
  await asClient({ action: 'manager_added', manager_confirmed_at: '2026-12-14T00:00:00Z', on_site_at: '2026-12-14T00:00:00Z', status: 'connected' });
  const [, d] = await asClient({ action: 'confirm', details: { ...DETAILS, manager_confirmed_at: '2026-12-14T00:00:00Z' } });
  assert.equal(row().manager_confirmed_at == null, true);
  assert.equal(row().on_site_at == null, true);
  assert.equal(JSON.stringify(row().details).includes('manager_confirmed_at'), false);
  assert.equal(d.card.step, 2);
  // The client page has no such button either.
  const page = read('portal/views/google.js');
  assert.doesNotMatch(page, /manager_confirmed|gbp_manager|on_site/);
  // And the database: clients have no policy that writes this table (the server's key does it).
  const sql = read('supabase/migration-finish-dec13.sql');
  const section = sql.slice(sql.indexOf('create table if not exists public.gbp_profiles'));
  assert.match(section, /alter table public\.gbp_profiles enable row level security/);
  assert.doesNotMatch(section.slice(0, section.indexOf('enforce_mfa_policies')), /on public\.gbp_profiles\s+for (insert|update|delete|all)/i);
});

test('an admin looking at a client\'s portal sees the card and changes nothing', async () => {
  await asClient({ action: 'confirm', details: DETAILS });
  const look = await gbpProfile.handler(ev('tok_adm', undefined, { as: OWN }));
  assert.equal(look.statusCode, 200);
  assert.equal(JSON.parse(look.body).status, 'info_complete');
  const write = await gbpProfile.handler({ ...ev('tok_adm', { action: 'verifying' }), queryStringParameters: { as: OWN } });
  assert.equal(write.statusCode, 403);
  assert.equal(row().verifying_at == null, true);
});

test('the saves are limited: the 16th in an hour is refused with a wait, and nothing is saved by it', async () => {
  const [[max]] = abuse.LIMITS['client.gbp'].account;
  assert.equal(max, 15);
  await asClient({ action: 'confirm', details: DETAILS });
  for (let i = 1; i < max; i++) {
    const [s] = await asClient({ action: i % 2 ? 'verifying' : 'undo', what: 'verifying' });
    assert.equal(s, 200, `save ${i + 1}`);
  }
  const before = JSON.stringify(row());
  const r = await gbpProfile.handler(ev('tok_own', { action: 'manager_added' }));
  assert.equal(r.statusCode, 429);
  assert.match(JSON.parse(r.body).error, /Try again in/);
  assert.equal(JSON.stringify(row()), before);
  assert.equal(sent.length, 0, 'the refused press sent no note');
  // Looking is not limited.
  assert.equal((await asClient())[0], 200);
});

test('before the migration: no card, no error, and a save says it isn\'t switched on', async () => {
  noTable = true;
  const [s, d] = await asClient();
  assert.equal(s, 200); assert.equal(d.available, false);
  const [w, e] = await asClient({ action: 'confirm', details: DETAILS });
  assert.equal(w, 409); assert.equal(e.code, 'not_ready');
  const [a, ae] = await asAdmin({ action: 'gbp_manager', role: 'manager' });
  assert.equal(a, 409); assert.match(ae.error, /migration-finish-dec13\.sql/);
  assert.deepEqual(gbp.ownerView(client(), null, {}, false), { available: false });
  // The setup checklist falls back to the old wording when there is no card.
  const old = P.setupChecklist({ profile: client(), setup: {}, google: {} });
  assert.equal(old.steps.find((x) => x.key === 'gbp').label, 'Google Business Profile access');
});

/* ------------------------------------------------------------------ the owner's side */
test('owner: "Confirm manager access" refuses Owner, needs confirmed details, and is what moves the card to Done', async () => {
  let [s, d] = await asAdmin({ action: 'gbp_manager', role: 'manager' });
  assert.equal(s, 409, 'no details confirmed yet');
  await asClient({ action: 'confirm', details: DETAILS });
  await asClient({ action: 'manager_added' });

  [s, d] = await asAdmin({ action: 'gbp_manager' });
  assert.equal(s, 422, 'the role has to be said');
  [s, d] = await asAdmin({ action: 'gbp_manager', role: 'owner' });
  assert.equal(s, 422); assert.equal(d.code, 'owner_role');
  assert.match(d.error, /never an Owner/);
  assert.equal(row().manager_confirmed_at == null, true);
  assert.equal(audits('gbp.manager_refused')[0].outcome, 'refused');
  assert.equal((await asClient())[1].card.step, 2);

  [s, d] = await asAdmin({ action: 'gbp_manager', role: 'manager' });
  assert.equal(s, 200); assert.equal(d.gbp.status, 'connected');
  assert.equal(row().manager_confirmed_by, 'admin@example.com');
  assert.equal(audits('gbp.manager_confirmed').length, 1);
  const [, seen] = await asClient();
  assert.equal(seen.card.title, 'Done, we\'re managing it'); assert.equal(seen.card.done, true);
  assert.deepEqual(seen.links, { maps: null, review: null, onSite: false });
  // Twice is once.
  [s, d] = await asAdmin({ action: 'gbp_manager', role: 'manager' });
  assert.equal(d.already, true); assert.equal(audits('gbp.manager_confirmed').length, 1);
  // Once managed, the client's changes go through Website changes.
  const [c, ce] = await asClient({ action: 'confirm', details: DETAILS });
  assert.equal(c, 409); assert.equal(ce.code, 'managed');

  // Taking it back returns the card to step 2.
  [s, d] = await asAdmin({ action: 'gbp_manager', on: false });
  assert.equal(d.gbp.status, 'manager_invited');
  assert.equal((await asClient())[1].card.step, 2);
});

test('owner: links are Google\'s own, and "on the website" needs manager access and a link', async () => {
  await asClient({ action: 'confirm', details: DETAILS });
  let [s, d] = await asAdmin({ action: 'gbp_links', place_id: 'not a place id' });
  assert.equal(s, 422); assert.ok(d.fields.place_id);
  [s, d] = await asAdmin({ action: 'gbp_links', maps_url: 'https://maps.example.com/x' });
  assert.equal(s, 422); assert.ok(d.fields.maps_url);
  [s, d] = await asAdmin({ action: 'gbp_links', place_id: 'ChIJN1t_tDeuEmsRUsoyG83frY4', maps_url: 'https://maps.google.com/?cid=123', review_url: 'https://g.page/r/abc/review' });
  assert.equal(s, 200); assert.equal(d.gbp.placeId, 'ChIJN1t_tDeuEmsRUsoyG83frY4');

  [s, d] = await asAdmin({ action: 'gbp_on_site', on: true });
  assert.equal(s, 409, 'not managed yet');
  await asAdmin({ action: 'gbp_manager', role: 'manager' });
  [s, d] = await asAdmin({ action: 'gbp_on_site', on: true });
  assert.equal(s, 200); assert.equal(d.gbp.status, 'live_on_site');
  const [, seen] = await asClient();
  assert.equal(seen.links.review, 'https://g.page/r/abc/review'); assert.equal(seen.links.onSite, true);
  // Clearing the links clears "on the website" with them.
  [s, d] = await asAdmin({ action: 'gbp_links', place_id: '', maps_url: '', review_url: '' });
  assert.equal(d.gbp.status, 'connected');
  [s, d] = await asAdmin({ action: 'gbp_on_site', on: true });
  assert.equal(s, 409);
});

test('owner: a draft from the pack is the client\'s to confirm; a changed draft needs their Confirm again', async () => {
  fake.rows('profiles').push(client({ id: LIN, email: 'office@lincoln.example', business_name: 'Lincoln Welding & Fabrication', domain: 'lincolnfabfl.com', phone: null }));
  users.tok_lin = { id: LIN, email: 'office@lincoln.example' };
  const admin = async (body) => { const r = await adminClient.handler(ev('tok_adm', { business_id: LIN, ...body })); return [r.statusCode, JSON.parse(r.body)]; };
  let [s, d] = await asAdmin({ action: 'gbp_details', from_pack: true });
  assert.equal(s, 422, 'Bayside has no pack');

  [s, d] = await admin({ action: 'gbp_details', from_pack: true });
  assert.equal(s, 200);
  assert.equal(d.gbp.status, 'not_started', 'a draft is not a confirmation');
  assert.equal(d.gbp.pack.key, 'lincoln'); assert.equal(d.gbp.pack.ask.length, packs.lincoln.ask.length);
  assert.ok(d.gbp.missing.includes('Hours') && d.gbp.missing.includes('Owner\'s Google account'));
  assert.equal(row(LIN).prefilled_by, 'admin@example.com');
  [s] = await admin({ action: 'gbp_details', from_pack: true });
  assert.equal(s, 409, 'the pack never overwrites saved details');
  const lin = await gbpProfile.handler(ev('tok_lin'));
  const seen = JSON.parse(lin.body);
  assert.equal(seen.card.step, 1); assert.equal(seen.prefilled, true);
  assert.deepEqual(seen.details.service_areas, packs.lincoln.details.service_areas);

  // "Confirmed with the client" needs every answer; the audit row says who said so.
  [s, d] = await admin({ action: 'gbp_details', details: row(LIN).details, confirmed: true });
  assert.equal(s, 422); assert.match(d.error, /aren't complete yet: .*Hours/);
  const full = { ...row(LIN).details, hours: { mode: 'none' }, owner_google_email: 'lincolnfab@gmail.com', has_existing: 'no' };
  [s, d] = await admin({ action: 'gbp_details', details: full, confirmed: true });
  assert.equal(s, 200); assert.equal(d.gbp.status, 'info_complete');
  assert.match(row(LIN).details_confirmed_by, /admin@example\.com \(confirmed with the client\)/);

  // Changing a confirmed draft un-confirms it, until the profile is managed.
  [s, d] = await admin({ action: 'gbp_details', details: { ...full, phone: '8135550199' } });
  assert.equal(d.gbp.status, 'not_started');
  await admin({ action: 'gbp_details', details: { ...full, phone: '8135550199' }, confirmed: true });
  await admin({ action: 'gbp_manager', role: 'manager' });
  [s, d] = await admin({ action: 'gbp_details', details: { ...full, phone: '8135550100' } });
  assert.equal(s, 200); assert.equal(d.gbp.status, 'connected', 'a correction keeps a managed profile managed');
  assert.equal(row(LIN).details.phone, '(813) 555-0100');
  // A managed profile's record can't be saved half empty.
  [s] = await admin({ action: 'gbp_details', details: { name: 'Lincoln Welding & Fabrication' } });
  assert.equal(s, 422);
});

test('the exception queue carries "says Manager added" until it is confirmed; the checklist follows the card', async () => {
  const clients = [client()], at = '2026-12-14T15:00:00Z', now = new Date('2026-12-15T15:00:00Z');
  const base = { clients, flags: [], incidents: [], setups: {}, conns: {}, unmatched: [], teardowns: [], now };
  const invited = consoleLib.exceptionItems({ ...base, gbps: { [OWN]: { details_confirmed_at: at, manager_added_at: at } } }).filter((x) => x.kind === 'gbp_confirm');
  assert.equal(invited.length, 1);
  assert.equal(invited[0].businessId, OWN); assert.equal(invited[0].since, at);
  assert.match(invited[0].detail, /check the access says Manager/);
  for (const g of [{ details_confirmed_at: at }, { details_confirmed_at: at, manager_added_at: at, manager_confirmed_at: at }, undefined]) {
    assert.equal(consoleLib.exceptionItems({ ...base, gbps: g ? { [OWN]: g } : {} }).filter((x) => x.kind === 'gbp_confirm').length, 0);
  }
  assert.match(read('portal/admin-exceptions.js'), /kinds: \['google_missing', 'gbp_confirm'\]/);

  const step = (gbpStatus) => P.setupChecklist({ profile: client(), setup: {}, google: {}, gbpStatus }).steps.find((x) => x.label === 'Google Business Profile');
  assert.equal(step('not_started').state, 'waiting');
  assert.equal(step('manager_invited').state, 'waiting');
  assert.equal(step('connected').state, 'done');
  assert.equal(step('live_on_site').state, 'done');
  assert.equal(step('access_lost').state, 'missing');
});

/* ------------------------------------------------------------------ the two packs */
test('Lincoln and Carone: only what each website says, the rest asked for, never a street address', () => {
  const lin = packs.lincoln.details, car = packs.carone.details;
  assert.equal(lin.name, 'Lincoln Welding & Fabrication');
  assert.equal(lin.phone, '(813) 927-1210');
  assert.deepEqual(lin.service_areas, ['Hillsborough County', 'Pasco County', 'Pinellas County', 'Hernando County', 'Manatee County']);
  assert.equal(car.phone, '', 'Carone\'s website has no phone number, so the pack has none');
  assert.deepEqual(car.service_areas, [], 'and names no service area');
  for (const [key, pk] of Object.entries(packs)) {
    const d = pk.details;
    assert.equal(d.location_type, 'service_area'); assert.equal(d.address, undefined);
    assert.equal(d.hours.mode, ''); assert.equal(d.owner_google_email, ''); assert.equal(d.has_existing, 'unsure');
    // What is there passes the same rules a client's own typing does.
    const v = G.validate(d, { managerEmail: OWNER });
    assert.equal(v.ok, true, `${key}: ${JSON.stringify(v.errors)}`);
    assert.ok(d.description.length <= G.MAX.description);
    assert.equal(G.validate(d, { final: true, managerEmail: OWNER }).ok, false, 'not confirmable until the client answers');
    assert.ok(pk.ask.some((q) => /^Hours:/.test(q)) && pk.ask.some((q) => /Google account/.test(q)));
    assert.doesNotMatch(JSON.stringify(pk), /\d+ (stars?|reviews?)|#1|top[- ]rated|guarantee/i);
    // Every suggestion is attached to a field the pack really shows.
    const labels = G.pack(d, { managerEmail: OWNER }).steps.flatMap((s) => s.fields.map((f) => f.label));
    for (const label of Object.keys(pk.suggested)) assert.ok(labels.includes(label), `${key}: "${label}" is a field in the pack`);
  }
  assert.ok(packs.carone.ask.some((q) => /^Phone:/.test(q)) && packs.carone.ask.some((q) => /^Service areas:/.test(q)));
  assert.ok(packs.carone.ask.some((q) => /illustrative examples\. Don't upload those to Google/.test(q)));
});

test('the standalone packs are the generator\'s output, and say what they must', () => {
  for (const key of Object.keys(packs)) {
    const file = packScript.fileFor(key);
    assert.ok(fs.existsSync(file), `run: node scripts/gbp-pack.cjs ${key}`);
    const html = fs.readFileSync(file, 'utf8');
    assert.equal(html, packScript.render(key), `${key}-pack.html is out of date: run node scripts/gbp-pack.cjs`);
    const text = html.replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, '\'').replace(/&quot;/g, '"').replace(/\s+/g, ' ');
    assert.ok(text.includes(packs[key].business));
    assert.ok(text.includes(OWNER), 'the address to invite');
    assert.match(text, /Choose Manager, not Owner\. You stay the owner of your profile/);
    assert.match(text, /first 30 to 60 days are quiet/);
    assert.match(text, /never write, buy or trade reviews/);
    assert.match(text, /Until we have confirmed it, we are not managing anything/);
    assert.match(text, /Needs your answer/);
    assert.match(text, /26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559/);
    assert.match(html, /<a href="https:\/\/sunsteadstudio\.com">Site by Sunstead Studio<\/a>/);
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    for (const q of packs[key].ask) assert.ok(text.includes(q), `asks: ${q}`);
    assert.doesNotMatch(text, /\bagency\b|ADA compliant|\bSMS\b|text message|\bNick\b|rank(ing)? (higher|first)|more calls/i);
    assert.doesNotMatch(html, /googletagmanager|gtag\(/, 'a pack carries no tag');
    assert.doesNotMatch(html, /animation-timeline/);
  }
  const car = fs.readFileSync(packScript.fileFor('carone'), 'utf8');
  assert.doesNotMatch(car, /\(\d{3}\) \d{3}-\d{4}/, 'no phone number was invented for Carone');
});

/* ------------------------------------------------------------------ wiring */
test('wiring: the pages load the shared scripts, Home leads to the page, and the function is limited', () => {
  const dash = read('portal/dashboard.html'), adminHtml = read('portal/admin.html');
  for (const src of ['/portal/lib/gbp-core.js', '/portal/lib/gbp-form.js', '/portal/views/google.js']) assert.ok(dash.includes(`data-src="${src}"`), `dashboard loads ${src}`);
  for (const src of ['/portal/lib/gbp-core.js', '/portal/lib/gbp-form.js']) assert.ok(adminHtml.includes(`data-src="${src}"`), `owner view loads ${src}`);
  assert.ok(dash.indexOf('/portal/views/google.js') < dash.indexOf('data-src="/portal/views/home.js"'), 'google.js loads before home.js');
  const home = read('portal/views/home.js');
  assert.match(home, /SSGoogle\.here\(\)/); assert.match(home, /SSGoogle\.card\(/);
  const page = read('portal/views/google.js');
  assert.match(page, /#\/home\/google/);
  assert.match(page, /SS\.api\('gbp-profile'/);
  const fnSrc = read('netlify/functions/gbp-profile.js');
  assert.match(fnSrc, /abuse\.gate\(event, 'client\.gbp'/);
  assert.match(read('portal/admin-clients.js'), /action: 'gbp_manager', business_id: detail\.id, role: picked\.value/);
  // The studio address is never typed into the browser code: the server hands it over.
  for (const f of ['portal/views/google.js', 'portal/lib/gbp-core.js', 'portal/lib/gbp-form.js', 'portal/admin-clients.js']) assert.ok(!read(f).includes(OWNER), `${f} doesn't hard-code the studio address`);
  // schema.sql and the migration describe the same table.
  const cols = (sql) => { const m = sql.match(/create table if not exists public\.gbp_profiles \(([\s\S]*?)\n\);/); return m && m[1].replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim(); };
  assert.ok(cols(read('supabase/schema.sql')));
  assert.equal(cols(read('supabase/schema.sql')), cols(read('supabase/migration-finish-dec13.sql')));
});
