// Portal v2, Phase 2 — request threads, previews, guided editors, specials, messages, files and the
// Portal add-on. Pure logic first, then every new or changed function through its real handler with
// Supabase, Stripe and email mocked (no network, no database).
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const lib = (f) => require(path.join(__dirname, '..', 'netlify', 'lib', f));
const fn = (f) => require(path.join(__dirname, '..', 'netlify', 'functions', f));
const R = require(path.join(__dirname, '..', 'portal', 'lib', 'request-core.js'));
const V = lib('validate.js');
const { identify, ADDONS } = lib('catalog.js');
// Test IDs stand in for the real ones filled in after Stripe setup (netlify/lib/stripe-ids.js).
const IDS = lib('stripe-ids.js');
for (const k of Object.keys(IDS)) Object.assign(IDS[k], { linkId: 'plink_test_' + k, priceId: 'price_test_' + k, url: IDS[k].url || 'https://buy.stripe.com/test_' + k });

const TODAY = '2026-11-17';
const OPEN = { closed: false, open: '09:00', close: '17:00' };
const week = (o) => Object.assign({ mon: OPEN, tue: OPEN, wed: OPEN, thu: OPEN, fri: OPEN, sat: { closed: false, open: '10:00', close: '14:00' }, sun: { closed: true } }, o || {});

/* ======================= pure logic ======================= */

test('timeline: preview steps are skipped when a change goes straight to Done, and dated when used', () => {
  const req = { status: 'done', created_at: '2026-11-01T10:00:00Z' };
  const t = R.timeline(req, [{ kind: 'status', meta: { to: 'in_progress' }, created_at: '2026-11-02T10:00:00Z' }, { kind: 'status', meta: { to: 'done' }, created_at: '2026-11-03T10:00:00Z' }]);
  assert.deepEqual(t.map((s) => s.state), ['done', 'done', 'skipped', 'skipped', 'current']);
  assert.equal(t[4].at, '2026-11-03T10:00:00Z');
  const p = R.timeline({ status: 'preview_ready', created_at: '2026-11-01' }, [{ kind: 'status', meta: { to: 'preview_ready' }, created_at: '2026-11-04' }]);
  assert.deepEqual(p.map((s) => s.state), ['done', 'done', 'current', 'todo', 'todo']);
  assert.deepEqual(R.clientActions('preview_ready'), { approve: true, tweaks: true, comment: true });
  assert.equal(R.clientActions('in_progress').approve, false);
  // Reopened after Done: back to In progress, later steps open again.
  assert.deepEqual(R.timeline({ status: 'in_progress', created_at: '2026-11-01' }, []).map((s) => s.state), ['done', 'current', 'todo', 'todo', 'todo']);
});

test('statuses are the same list on the server, in the shared core and in the database check', () => {
  assert.deepEqual(V.STATUSES, ['submitted', 'in_progress', 'preview_ready', 'approved', 'done']);
  const sql = require('node:fs').readFileSync(path.join(__dirname, '..', 'supabase', 'migration-portal-v2.sql'), 'utf8');
  for (const s of V.STATUSES) assert.match(sql, new RegExp(`'${s}'`));
  // The newest migration carries the type check the database enforces today (Dec 7: text_edit, bigger_change).
  const latest = require('node:fs').readFileSync(path.join(__dirname, '..', 'supabase', 'migration-orchestra-portal-dec7.sql'), 'utf8');
  for (const t of Object.keys(V.TYPES).concat(Object.keys(V.EDITORS))) assert.match(latest.match(/requests_type_check[\s\S]*?\)\);/)[0], new RegExp(`'${t}'`), t);
  assert.equal(V.canMoveStatus('in_progress', 'preview_ready'), true);
  assert.equal(V.canMoveStatus('approved', 'approved'), false);
});

test('hours editor: every day needs times or "closed"; overnight hours are allowed; special dates are checked', () => {
  const ok = R.validateHours({ regular: week({ fri: { closed: false, open: '17:00', close: '02:00' } }), holidays: [{ date: '2026-12-25', label: 'Christmas', closed: true }] }, TODAY);
  assert.equal(ok.ok, true);
  assert.equal(R.fmtSlot(ok.clean.regular.fri), '5:00 PM – 2:00 AM (next day)');
  assert.equal(R.fmtSlot(ok.clean.regular.sun), 'Closed');
  const bad = R.validateHours({ regular: week({ mon: { closed: false, open: '09:00', close: '09:00' }, tue: {} }), holidays: [
    { date: '2026-12-25', closed: true }, { date: '2026-12-25', closed: true }, { date: '2025-01-01', closed: true }, { date: '2026-02-30', closed: true }] }, TODAY);
  assert.equal(bad.ok, false);
  assert.match(bad.errors['regular.mon'], /can't be the same/);
  assert.match(bad.errors['regular.tue'], /Add an opening and closing time/);
  assert.match(bad.errors['holidays.1'], /listed twice/);
  assert.match(bad.errors['holidays.2'], /from today/);
  assert.match(bad.errors['holidays.3'], /Pick a date/);
  assert.match(R.validateHours({ regular: week(), holidays: Array(21).fill({ date: '2026-12-01', closed: true }) }, TODAY).errors.holidays, /Up to 20/);
});

test('hours diff says exactly what changes, against the hours on file', () => {
  const before = { regular: week(), holidays: [{ date: '2026-11-26', label: 'Thanksgiving', closed: true }] };
  const after = { regular: week({ sat: { closed: false, open: '09:00', close: '15:00' }, sun: OPEN }), holidays: [{ date: '2026-12-25', label: 'Christmas', closed: true }] };
  assert.deepEqual(R.hoursDiff(before, after), [
    'Saturday: 10:00 AM – 2:00 PM → 9:00 AM – 3:00 PM',
    'Sunday: Closed → 9:00 AM – 5:00 PM',
    'Christmas (Fri, Dec 25, 2026): Closed — new',
    'Thanksgiving (Thu, Nov 26, 2026): removed',
  ]);
  assert.equal(R.hoursDiff(null, { regular: week() }).length, 7, 'first time: every day is listed');
  assert.deepEqual(R.hoursDiff(before, before), []);
});

test('price list editor: rows, actions and readable lines', () => {
  const ok = R.validatePriceList({ section: 'Brunch', rows: [
    { action: 'change', item: 'Shrimp & grits', old_price: '$16', price: '$18' },
    { action: 'add', item: 'Hot honey biscuit', price: '$7', description: 'With whipped butter' },
    { action: 'remove', item: 'Fruit cup', old_price: '$5', price: 'ignored' }] });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.clean.rows.map(R.priceLine), ['Change: Shrimp & grits — $16 → $18', 'Add: Hot honey biscuit — $7. With whipped butter', 'Remove: Fruit cup (was $5)']);
  assert.equal(ok.clean.rows[2].price, '', 'a removed item keeps no new price');
  const bad = R.validatePriceList({ rows: [{ action: 'drop', item: 'x' }, { action: 'add', item: '' }, { action: 'add', item: 'Tea' }] });
  assert.match(bad.errors['rows.0'], /add, change or remove/);
  assert.match(bad.errors['rows.1'], /item name/);
  assert.match(bad.errors['rows.2'], /new price or description/);
  assert.match(R.validatePriceList({ rows: [] }).errors.rows, /at least one/);
  assert.match(R.validatePriceList({ rows: Array(61).fill({ action: 'add', item: 'x', price: '1' }) }).errors.rows, /Up to 60/);
});

test('specials: dates are checked, and the calendar sorts live, upcoming and past', () => {
  assert.equal(R.validateSpecial({ special_title: 'Half-off wings', special_text: 'Mondays', start: '2026-11-20', end: '2026-12-20' }, TODAY).ok, true);
  assert.match(R.validateSpecial({ special_title: 'x', special_text: 'y', start: '2026-12-20', end: '2026-12-01' }, TODAY).errors.end, /before the start/);
  assert.match(R.validateSpecial({ special_title: 'x', special_text: 'y', start: '2026-10-01', end: '2026-10-10' }, TODAY).errors.end, /already ended/);
  assert.match(R.validateSpecial({ special_title: 'x', special_text: 'y', start: '2026-12-01', end: '2028-01-10' }, TODAY).errors.end, /a year or less/);
  assert.deepEqual(Object.keys(R.validateSpecial({}, TODAY).errors).sort(), ['end', 'special_text', 'special_title', 'start']);
  const sp = (id, status, start, end) => ({ id, type: 'special', status, details: { start, end } });
  const cal = R.specialsCalendar([
    sp('live', 'done', '2026-11-10', '2026-11-30'), sp('sched', 'done', '2026-12-01', '2026-12-05'),
    sp('wait', 'in_progress', '2026-11-15', '2026-11-30'), sp('old', 'done', '2026-10-01', '2026-10-31'),
    { id: 'not-a-special', type: 'menu_update', status: 'done', details: {} }], TODAY);
  assert.deepEqual(cal.live.map((x) => x.req.id), ['live']);
  assert.deepEqual(cal.upcoming.map((x) => [x.req.id, x.state]), [['wait', 'waiting'], ['sched', 'scheduled']]);
  assert.deepEqual(cal.past.map((x) => x.req.id), ['old']);
  assert.equal(R.quarterOf('2026-11-17'), '2026-Q4');
});

test('photo drop: every photo uploaded, photos only, and each has a place', () => {
  const paths = ['u/1-0-a.jpg', 'u/1-1-b.png'];
  const ok = R.validatePhotoDrop({ photos: [{ path: paths[0], caption: 'Patio', placement: 'Gallery' }, { path: paths[1], placement: 'Home page' }] }, paths);
  assert.equal(ok.ok, true);
  assert.match(R.validatePhotoDrop({ photos: [{ path: 'u/x.jpg', placement: 'Gallery' }] }, ['u/x.jpg', 'u/y.jpg']).errors.photos, /didn't upload/);
  assert.match(R.validatePhotoDrop({ photos: [{ path: 'u/menu.pdf', placement: 'Gallery' }] }, ['u/menu.pdf']).errors['photos.0'], /photos only/);
  assert.match(R.validatePhotoDrop({ photos: [{ path: 'u/a.jpg', placement: 'Roof' }] }, ['u/a.jpg']).errors['photos.0'], /where this photo should go/);
});

test('server validation uses the same editor rules as the browser, and limits files per type', () => {
  const d = { regular: week(), holidays: [] };
  const server = V.validateRequest('hours_update', d, { today: TODAY });
  const browser = R.validateEditor('hours_update', d, { today: TODAY });
  assert.deepEqual(server, browser);
  assert.equal(server.title, 'Hours update');
  assert.equal(V.validateRequest('special', { special_title: 'Wings', special_text: 'x', start: '2026-11-20', end: '2026-11-22' }, { today: TODAY }).title, 'Special: Wings');
  assert.equal(V.validateRequest('pricing_change', { item: 'Tea', new_price: '$3' }).ok, true, 'existing types unchanged');
  assert.equal(V.maxFilesFor('photo_drop'), 20);
  assert.equal(V.maxFilesFor('hours_update'), 0);
  assert.equal(V.maxFilesFor('menu_update'), 3);
  assert.equal(V.validateAttachments(Array.from({ length: 20 }, (_, i) => `u1/${i}.jpg`), 'u1', 20).ok, true);
  assert.match(V.validateAttachments(['u1/a.jpg'], 'u1', 0).error, /doesn't take files/);
  assert.match(V.validateAttachments(['u1/a.jpg', 'u1/a.jpg'], 'u1').error, /twice/);
});

test('messages and preview links are validated the same everywhere', () => {
  assert.equal(V.validateMessage('  hi  ').clean, 'hi');
  assert.equal(V.validateMessage('   ').ok, false);
  assert.equal(V.validateMessage('x'.repeat(4001)).ok, false);
  assert.equal(V.validatePreviewUrl('https://preview.netlify.app/menu').ok, true);
  assert.equal(V.validatePreviewUrl('javascript:alert(1)').ok, false);
  assert.equal(V.validatePreviewUrl('not a url').ok, false);
});

test('files, notifications and "send again" helpers', () => {
  assert.equal(R.folderFor('IMG_2041.HEIC'), 'photos');
  assert.equal(R.folderFor('menu.pdf', 'application/pdf'), 'documents');
  assert.equal(R.folderFor('photo', 'image/png'), 'photos');
  assert.equal(R.fileName('u1/1731000000000-0-brunch-menu.jpg'), 'brunch-menu.jpg');
  assert.equal(R.shouldNotify(null, '2026-11-17T10:00:00Z'), true);
  assert.equal(R.shouldNotify('2026-11-17T09:55:00Z', '2026-11-17T10:00:00Z', 10), false);
  assert.equal(R.shouldNotify('2026-11-17T09:45:00Z', '2026-11-17T10:00:00Z', 10), true);
  assert.deepEqual(R.resendDetails('special', { special_title: 'Wings', special_text: 'x', start: '2026-11-20', end: '2026-11-22' }), { special_title: 'Wings', special_text: 'x', start: '', end: '' });
  assert.equal(R.resendDetails('photo_drop', { photos: [] }), null, 'photos must be chosen again');
  assert.equal('before' in R.resendDetails('hours_update', { regular: {}, before: {}, changes: [] }), false);
  const sections = R.describe('price_list', { section: 'Drinks', rows: [{ action: 'add', item: 'Tea', price: '$3' }] });
  assert.deepEqual(sections, [{ heading: 'Changes to Drinks', lines: ['Add: Tea — $3'] }]);
});

test('catalog: the $199/mo Portal add-on is its own product, never a plan or a build', () => {
  assert.deepEqual(identify({ mode: 'subscription', priceId: 'price_test_portal_management' }), { kind: 'addon', key: 'portal_management' });
  assert.deepEqual(identify({ mode: 'payment', paymentLinkId: 'plink_test_one_pager' }), { kind: 'build', key: 'one_pager' }, 'the retired $199 one-time One-Pager still matches by its own link');
  assert.equal(identify({ mode: 'payment', priceId: 'price_test_portal_management' }), null, 'the add-on is never a one-time build');
  assert.deepEqual(identify({ mode: 'subscription', priceId: 'price_test_upkeep_large' }), { kind: 'plan', key: 'upkeep_large' });
  assert.equal(ADDONS.portal_management.link, 'https://buy.stripe.com/5kQfZa7E7bdY8UPa6f9Zm0b');
  const html = require('node:fs').readFileSync(path.join(__dirname, '..', 'portal', 'dashboard.html'), 'utf8');
  assert.equal(html.includes('buy.stripe.com'), false, 'no bare payment link left in the dashboard');
});

/* ======================= functions (mocked) ======================= */

const sb = lib('supabase.js'), email = lib('email.js'), stripe = lib('stripe.js');
let users, profiles, tables, sent, stripeCalls, subs;
const KEYS = { conversations: 'business_id', business_settings: 'business_id', client_files: 'path', request_favorites: 'request_id' };
function matches(row, q) {
  for (const [k, v] of q.entries()) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
    if (v.startsWith('eq.') && String(row[k]) !== decodeURIComponent(v.slice(3))) return false;
    if (v.startsWith('ilike.') && String(row[k]).toLowerCase() !== decodeURIComponent(v.slice(6)).toLowerCase()) return false;
  }
  return true;
}
sb.userFromToken = async (t) => users[t] || null;
sb.getProfile = async (id) => profiles[id] || null;
sb.updateProfile = async (id, patch) => { Object.assign(profiles[id], patch); return profiles[id]; };
sb.db = async (method, p, opts = {}) => {
  const [table, query = ''] = p.split('?');
  const q = new URLSearchParams(query);
  if (table === 'profiles' && method === 'GET') return Object.values(profiles).filter((r) => matches(r, q));
  const rows = tables[table] || (tables[table] = []);
  if (method === 'GET') {
    let out = rows.filter((r) => matches(r, q));
    const order = q.get('order');
    if (order) { const [col, dir] = order.split('.'); out = out.slice().sort((a, b) => (a[col] < b[col] ? -1 : 1) * (dir === 'desc' ? -1 : 1)); }
    if (q.get('limit')) out = out.slice(0, Number(q.get('limit')));
    return out;
  }
  if (method === 'POST') {
    if (table === 'stripe_events' && rows.some((r) => r.id === opts.body.id)) { const e = new Error('dup'); e.status = 409; throw e; }
    const list = Array.isArray(opts.body) ? opts.body : [opts.body];
    const out = [];
    for (const b of list) {
      const key = KEYS[table], existing = key && rows.find((r) => r[key] === b[key]);
      if (existing) { if (/merge-duplicates/.test(opts.prefer || '')) { Object.assign(existing, b); out.push(existing); } continue; }
      const row = Object.assign({ id: table === 'requests' ? crypto.randomUUID() : rows.length + 1, created_at: new Date().toISOString() }, b);
      rows.push(row); out.push(row);
    }
    return /return=representation/.test(opts.prefer || '') ? out : null;
  }
  if (method === 'PATCH') { const hit = rows.filter((r) => matches(r, q)); hit.forEach((r) => Object.assign(r, opts.body)); return hit; }
  if (method === 'DELETE') { tables[table] = rows.filter((r) => !matches(r, q)); return null; }
  return null;
};
email.sendEmail = async (m) => { sent.push(m); };
stripe.stripeRequest = async (method, p) => { stripeCalls.push(method + ' ' + p); const id = p.split('/')[1]; if (method === 'GET' && subs[id]) return subs[id]; if (method === 'DELETE') return {}; const e = new Error('nf'); e.status = 404; throw e; };
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_only';
process.env.STRIPE_SECRET_KEY = 'sk_test_only';

const OWN = '11111111-1111-4111-8111-111111111111', STF = '22222222-2222-4222-8222-222222222222', ADM = '44444444-4444-4444-8444-444444444444', OTH = '33333333-3333-4333-8333-333333333333';
const REQ = 'aaaaaaaa-0000-4000-8000-000000000001';
beforeEach(() => {
  users = { tok_owner: { id: OWN }, tok_staff: { id: STF }, tok_admin: { id: ADM }, tok_other: { id: OTH } };
  profiles = {
    [OWN]: { id: OWN, email: 'owner@cafe.test', owner_first_name: 'Pat', business_name: 'Pelican & Pine', plan: 'upkeep', plan_status: 'active', is_admin: false, portal_addon_status: 'none', stripe_subscription_id: 'sub_plan', stripe_customer_id: 'cus_1' },
    [STF]: { id: STF, email: 'sam@cafe.test', owner_first_name: 'Sam', plan: null, plan_status: 'none', is_admin: false },
    [ADM]: { id: ADM, email: 'hello@sunsteadstudio.com', is_admin: true, plan_status: 'none' },
    [OTH]: { id: OTH, email: 'other@x.test', owner_first_name: 'Oz', plan: 'upkeep', plan_status: 'active', is_admin: false },
  };
  tables = {
    team_members: [{ business_id: OWN, user_id: STF, role: 'staff' }],
    requests: [{ id: REQ, account_id: OWN, type: 'menu_update', title: 'Menu update: Brunch', status: 'in_progress', details: {}, attachments: [], created_at: '2026-11-10T10:00:00Z' }],
    request_messages: [], messages: [], conversations: [], client_files: [], business_settings: [], activity_log: [], stripe_events: [], unmatched_payments: [],
  };
  sent = []; stripeCalls = []; subs = {};
});
const post = (token, body) => ({ httpMethod: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body: JSON.stringify(body) });
const out = (r) => JSON.parse(r.body);

test('request thread: client and staff comment (Sunstead is emailed); Sunstead replies (client is emailed); strangers see nothing', async () => {
  const thread = fn('request-thread.js');
  let r = await thread.handler(post('tok_owner', { request_id: REQ, action: 'post', body: 'Can the brunch photo be bigger?' }));
  assert.equal(r.statusCode, 200);
  assert.equal(out(r).entry.author_name, 'Pat');
  assert.equal(sent[0].to, 'hello@sunsteadstudio.com'); assert.match(sent[0].text, /> Can the brunch photo be bigger\?/);
  r = await thread.handler(post('tok_staff', { request_id: REQ, action: 'post', body: 'And the hours line too' }));
  assert.equal(r.statusCode, 200, 'staff of the business can comment');
  r = await thread.handler(post('tok_admin', { request_id: REQ, action: 'post', body: 'On it — preview by Friday.' }));
  assert.equal(out(r).entry.from_sunstead, true);
  assert.equal(sent[2].to, 'owner@cafe.test'); assert.match(sent[2].subject, /Sunstead replied/);
  assert.equal(tables.activity_log.at(-1).kind, 'comment');
  assert.equal((await thread.handler(post('tok_other', { request_id: REQ, action: 'post', body: 'hi' }))).statusCode, 404);
  assert.equal((await thread.handler(post('tok_owner', { request_id: REQ, action: 'post', body: '   ' }))).statusCode, 422);
  assert.equal((await thread.handler(post(null, { request_id: REQ, action: 'post', body: 'x' }))).statusCode, 401);
  assert.equal(tables.request_messages.length, 3);
});

test('preview approval: only while the preview is waiting, only by the client, and only once', async () => {
  const thread = fn('request-thread.js');
  assert.equal((await thread.handler(post('tok_owner', { request_id: REQ, action: 'approve' }))).statusCode, 409, 'nothing to approve yet');
  tables.requests[0].status = 'preview_ready'; tables.requests[0].preview_url = 'https://preview.example/menu';
  assert.equal((await thread.handler(post('tok_admin', { request_id: REQ, action: 'approve' }))).statusCode, 403);
  const r = await thread.handler(post('tok_owner', { request_id: REQ, action: 'approve', body: 'Looks great' }));
  assert.equal(r.statusCode, 200);
  assert.equal(tables.requests[0].status, 'approved');
  assert.ok(tables.requests[0].approved_at);
  assert.deepEqual(tables.request_messages.map((m) => [m.kind, m.meta.to || m.body]), [['approve', 'Looks great'], ['status', 'approved']]);
  assert.match(sent[0].subject, /Approved by Pelican & Pine/);
  assert.equal((await thread.handler(post('tok_owner', { request_id: REQ, action: 'approve' }))).statusCode, 409, 'a second click does nothing');
});

test('request tweaks: needs a note, sends the request back to In progress, tells Sunstead', async () => {
  const thread = fn('request-thread.js');
  tables.requests[0].status = 'preview_ready';
  assert.equal((await thread.handler(post('tok_owner', { request_id: REQ, action: 'tweaks', body: '' }))).statusCode, 422);
  const r = await thread.handler(post('tok_owner', { request_id: REQ, action: 'tweaks', body: 'Make the price bigger' }));
  assert.equal(out(r).status, 'in_progress');
  assert.match(sent[0].subject, /Tweaks requested/); assert.match(sent[0].text, /Make the price bigger/);
});

test('admin status: preview needs a link, every move is recorded on the thread, updated_at moves, client emailed', async () => {
  const upd = fn('admin-update-request.js');
  assert.equal((await upd.handler(post('tok_owner', { id: REQ, status: 'done' }))).statusCode, 403);
  let r = await upd.handler(post('tok_admin', { id: REQ, status: 'preview_ready' }));
  assert.equal(r.statusCode, 422); assert.match(out(r).error, /preview link/);
  assert.equal((await upd.handler(post('tok_admin', { id: REQ, status: 'preview_ready', preview_url: 'javascript:alert(1)' }))).statusCode, 422);
  r = await upd.handler(post('tok_admin', { id: REQ, status: 'preview_ready', preview_url: 'https://deploy-preview-12--cafe.netlify.app/menu' }));
  assert.equal(r.statusCode, 200);
  assert.equal(tables.requests[0].preview_url, 'https://deploy-preview-12--cafe.netlify.app/menu');
  assert.notEqual(tables.requests[0].updated_at, undefined);
  assert.deepEqual(tables.request_messages[0].meta, { from: 'in_progress', to: 'preview_ready' });
  assert.match(sent[0].subject, /Preview ready/); assert.match(sent[0].text, /approve it or ask for tweaks/);
  // The approved pack writes the request's address as #/requests/<id>; the dashboard opens it as #/changes/<id>.
  assert.match(sent[0].text, new RegExp(`dashboard\\.html#/requests/${REQ}`), 'the email opens that request');
  r = await upd.handler(post('tok_admin', { id: REQ, preview_url: 'https://deploy-preview-13--cafe.netlify.app/menu' }));
  assert.equal(out(r).preview_url, 'https://deploy-preview-13--cafe.netlify.app/menu');
  assert.equal(sent.length, 1, 'changing only the link sends no email');
  assert.equal(out(await upd.handler(post('tok_admin', { id: REQ, status: 'preview_ready' }))).unchanged, true);
});

test('hours update marked Done becomes the hours on file', async () => {
  const upd = fn('admin-update-request.js');
  const regular = week({ sun: OPEN });
  tables.requests.push({ id: 'aaaaaaaa-0000-4000-8000-000000000002', account_id: OWN, type: 'hours_update', title: 'Hours update', status: 'in_progress', details: { regular, holidays: [{ date: '2026-12-25', label: 'Christmas', closed: true }] } });
  await upd.handler(post('tok_admin', { id: 'aaaaaaaa-0000-4000-8000-000000000002', status: 'done' }));
  assert.equal(tables.business_settings.length, 1);
  assert.deepEqual(tables.business_settings[0].hours.regular.sun, OPEN);
  assert.equal(tables.business_settings[0].hours.holidays[0].label, 'Christmas');
});

test('submit: guided editors make ordinary requests; hours keep a before → after; photo drop takes 20; attachments land in Files', async () => {
  const submit = fn('submit-request.js');
  tables.business_settings.push({ business_id: OWN, hours: { regular: week(), holidays: [] } });
  let r = await submit.handler(post('tok_owner', { type: 'hours_update', details: { regular: week({ sun: OPEN }), holidays: [] } }));
  assert.equal(r.statusCode, 200);
  const hours = tables.requests.at(-1);
  assert.equal(hours.type, 'hours_update'); assert.equal(hours.status, 'submitted');
  assert.deepEqual(hours.details.changes, ['Sunday: Closed → 9:00 AM – 5:00 PM']);
  assert.deepEqual(hours.details.before.regular.sun, { closed: true });
  const photos = Array.from({ length: 5 }, (_, i) => `${OWN}/1731000000000-${i}-patio-${i}.jpg`);
  r = await submit.handler(post('tok_owner', { type: 'photo_drop', attachments: photos, details: { photos: photos.map((p) => ({ path: p, caption: 'Patio', placement: 'Gallery' })) } }));
  assert.equal(r.statusCode, 200);
  assert.equal(out(r).title, 'Photo drop: 5 photos');
  assert.equal(tables.client_files.length, 5);
  assert.deepEqual([...new Set(tables.client_files.map((f) => f.folder))], ['photos']);
  assert.equal(tables.client_files[0].name, 'patio-0.jpg');
  r = await submit.handler(post('tok_owner', { type: 'hours_update', attachments: [`${OWN}/x.jpg`], details: { regular: week(), holidays: [] } }));
  assert.equal(r.statusCode, 422, 'hours updates take no files');
  r = await submit.handler(post('tok_owner', { type: 'menu_update', attachments: [`${OWN}/a`, `${OWN}/b`, `${OWN}/c`, `${OWN}/d`], details: { what: 'x', change: 'y' } }));
  assert.equal(r.statusCode, 422, 'existing types keep their 3-file limit');
  r = await submit.handler(post('tok_owner', { type: 'special', details: { special_title: 'Wings', special_text: 'Half off', start: '2026-01-01', end: '2026-01-02' } }));
  assert.equal(r.statusCode, 422); assert.match(out(r).fields.end, /already ended/);
});

test('messages: client and staff write to Sunstead; one email per burst; Sunstead must pick a client; read clears the badge', async () => {
  const m = fn('messages.js');
  let r = await m.handler(post('tok_owner', { action: 'send', body: 'Quick question about the patio photos' }));
  assert.equal(r.statusCode, 200); assert.equal(out(r).emailed, true);
  assert.equal(tables.conversations.length, 1);
  assert.equal(sent[0].to, 'hello@sunsteadstudio.com');
  r = await m.handler(post('tok_owner', { action: 'send', body: 'Also the hours' }));
  assert.equal(out(r).emailed, false, 'second line of the same chat: no second email');
  r = await m.handler(post('tok_staff', { action: 'send', business_id: OWN, body: 'Hi from Sam' }));
  assert.equal(r.statusCode, 200); assert.equal(tables.messages.at(-1).business_id, OWN);
  assert.equal((await m.handler(post('tok_admin', { action: 'send', body: 'hello' }))).statusCode, 422);
  r = await m.handler(post('tok_admin', { action: 'send', business_id: OWN, body: 'Photos are up!' }));
  assert.equal(out(r).message.from_sunstead, true);
  assert.equal(sent.at(-1).to, 'owner@cafe.test');
  assert.equal(tables.activity_log.at(-1).kind, 'message');
  assert.equal(tables.conversations[0].sunstead_read_at, tables.messages.at(-1).created_at);
  await m.handler(post('tok_owner', { action: 'read' }));
  assert.ok(tables.conversations[0].client_read_at >= tables.messages.at(-1).created_at);
  assert.equal((await m.handler(post('tok_other', { action: 'send', business_id: OWN, body: 'sneaky' }))).statusCode, 404);
  assert.equal((await m.handler(post('tok_owner', { action: 'send', body: 'x'.repeat(4001) }))).statusCode, 422);
});

test('files: clients index their own uploads (active plan); Sunstead delivers into the client\'s folder and the client is emailed', async () => {
  const f = fn('files.js');
  let r = await f.handler(post('tok_owner', { action: 'register', items: [{ path: `${OWN}/1-0-logo.png`, name: 'logo.png', size: 2048, mime: 'image/png' }, { path: `${OWN}/1-1-lease.pdf`, name: 'lease.pdf', mime: 'application/pdf' }] }));
  assert.equal(r.statusCode, 200);
  assert.deepEqual(tables.client_files.map((x) => x.folder), ['photos', 'documents']);
  assert.equal((await f.handler(post('tok_owner', { action: 'register', items: [{ path: `${OTH}/steal.pdf` }] }))).statusCode, 422);
  assert.equal((await f.handler(post('tok_owner', { action: 'register', items: [{ path: `${OWN}/../${OTH}/x.pdf` }] }))).statusCode, 422);
  assert.equal((await f.handler(post('tok_staff', { action: 'register', items: [{ path: `${STF}/a.pdf` }] }))).statusCode, 403, 'no active plan of their own');
  assert.equal((await f.handler(post('tok_owner', { action: 'deliver', business_id: OWN, items: [{ path: `${OWN}/sunstead/x.zip` }] }))).statusCode, 403);
  assert.equal((await f.handler(post('tok_admin', { action: 'deliver', business_id: OWN, items: [{ path: `${OWN}/x.zip` }] }))).statusCode, 422, 'deliverables go in the sunstead/ folder');
  r = await f.handler(post('tok_admin', { action: 'deliver', business_id: OWN, items: [{ path: `${OWN}/sunstead/1-0-site-files.zip`, name: 'site-files.zip', size: 5000000, note: 'Full site backup' }] }));
  assert.equal(r.statusCode, 200);
  const d = tables.client_files.at(-1);
  assert.equal(d.folder, 'deliverables'); assert.equal(d.from_sunstead, true); assert.equal(d.note, 'Full site backup');
  assert.match(sent.at(-1).subject, /New file from Sunstead: site-files.zip/);
  assert.equal((await f.handler(post('tok_owner', { action: 'register', items: Array(11).fill({ path: `${OWN}/a` }) }))).statusCode, 422);
});

test('add-on checkout: goes through the catalog with the account attached, needs an active plan, once', async () => {
  const real = fn('start-checkout.js');
  const sc = { handler: (e) => real.run(e, { checkLink: async () => true }) }; // Stripe agrees with the catalog
  let r = await sc.handler(post('tok_owner', { addon: 'portal_management' }));
  assert.equal(r.statusCode, 200);
  const u = new URL(out(r).url);
  assert.equal(u.origin + u.pathname, 'https://buy.stripe.com/5kQfZa7E7bdY8UPa6f9Zm0b');
  assert.equal(u.searchParams.get('client_reference_id'), OWN);
  assert.equal(u.searchParams.get('prefilled_email'), 'owner@cafe.test');
  assert.equal(profiles[OWN].portal_addon_status, 'pending');
  assert.equal(profiles[OWN].plan_status, 'active', 'the plan is untouched');
  assert.equal((await sc.handler(post('tok_staff', { addon: 'portal_management' }))).statusCode, 422, 'needs an active plan');
  assert.equal((await sc.handler(post('tok_owner', { addon: 'nope' }))).statusCode, 422);
  profiles[OWN].portal_addon_status = 'active';
  assert.match(out(await sc.handler(post('tok_owner', { addon: 'portal_management' }))).error, /already active/);
  assert.match(out(await sc.handler(post('tok_owner', { plan: 'managed' }))).error, /isn't offered any more/, 'legacy plans are not sold');
  assert.match(out(await sc.handler(post('tok_owner', { plan: 'core' }))).error, /not an upgrade/, 'a grandfathered client keeps their plan');
  // The guard: a link that is off, or that sells a different amount, is never handed out, and nothing is marked pending.
  const ck = lib('checkout.js');
  profiles[OWN].portal_addon_status = null;
  const addon = lib('catalog.js').ADDONS.portal_management;
  const stripe = (price, active = true) => async (m, p) => (/line_items/.test(p) ? { data: [{ quantity: 1, price }] } : { id: addon.linkId, active });
  const good = { active: true, currency: 'usd', type: 'recurring', unit_amount: addon.cents, recurring: { interval: 'month', interval_count: 1 } };
  assert.equal(await ck.checkLink(addon, { request: stripe(good), key: 'k', now: 1 }), true);
  await assert.rejects(ck.checkLink(addon, { request: stripe({ ...good, unit_amount: addon.cents + 100 }), key: 'k', now: 1e9 }), (e) => e.code === 'price_mismatch');
  await assert.rejects(ck.checkLink(addon, { request: stripe(good, false), key: 'k', now: 2e9 }), (e) => e.code === 'price_mismatch' && /turned off/.test(e.message));
  await assert.rejects(ck.checkLink(addon, { request: stripe(good), key: '', now: 3e9 }), (e) => e.code === 'not_configured');
  const r2 = await real.run(post('tok_owner', { addon: 'portal_management' }), { checkLink: (i) => ck.checkLink(i, { request: stripe({ ...good, unit_amount: 1 }), key: 'k', now: 4e9 }) });
  assert.equal(r2.statusCode, 502); assert.match(out(r2).error, /nothing was charged/);
  assert.notEqual(profiles[OWN].portal_addon_status, 'pending', 'a refused checkout leaves the account as it was');
});

function signed(type, object) {
  const body = JSON.stringify({ id: 'evt_' + crypto.randomBytes(6).toString('hex'), type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex');
  return { httpMethod: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body };
}
const PRICE = { 7500: 'price_test_upkeep', 13000: 'price_test_core', 15000: 'price_test_upkeep_large', 39900: 'price_test_managed', 19900: 'price_test_portal_management' };
const sub = (id, cents, extra) => Object.assign({ id, status: 'active', current_period_end: 1797000000, items: { data: [{ quantity: 1, price: { id: PRICE[cents] || 'price_not_sunstead', unit_amount: cents } }] } }, extra || {});

test('add-on webhook: activates the add-on beside the plan, never cancels the plan, and follows cancellation', async () => {
  const wh = fn('stripe-webhook.js');
  profiles[OWN].portal_addon_status = 'pending';
  profiles[OWN].locked_rate_cents = 7500;
  subs.sub_addon = sub('sub_addon', 19900, { status: 'trialing', trial_end: 1797000000 });
  const r = await wh.handler(signed('checkout.session.completed', { id: 'cs_1', mode: 'subscription', payment_status: 'no_payment_required', amount_subtotal: 0, client_reference_id: OWN, customer: 'cus_new', subscription: 'sub_addon', customer_details: { email: 'owner@cafe.test' } }));
  assert.equal(r.statusCode, 200);
  const p = profiles[OWN];
  assert.equal(p.portal_addon_status, 'active');
  assert.equal(p.portal_addon_subscription_id, 'sub_addon');
  assert.equal(p.portal_addon_rate_cents, 19900);
  assert.equal(p.plan, 'upkeep'); assert.equal(p.locked_rate_cents, 7500); assert.equal(p.stripe_subscription_id, 'sub_plan');
  assert.equal(p.stripe_customer_id, 'cus_1', 'billing keeps the customer it already had');
  assert.equal(stripeCalls.some((c) => c.startsWith('DELETE')), false, 'the plan subscription is never cancelled');
  assert.equal(tables.unmatched_payments.length, 0);
  assert.match(sent[0].subject, /Portal Management is active/);
  await wh.handler(signed('customer.subscription.deleted', sub('sub_addon', 19900, { status: 'canceled' })));
  assert.equal(p.portal_addon_status, 'inactive');
  assert.equal(p.plan_status, 'active', 'cancelling the add-on leaves the plan alone');
  await wh.handler(signed('customer.subscription.updated', sub('sub_plan', 7500)));
  assert.equal(p.portal_addon_status, 'inactive', 'plan updates leave the add-on alone');
});

test('add-on bought before this release can be linked from unmatched payments like any product', async () => {
  const { applyPaidCheckout } = lib('apply.js');
  const res = await applyPaidCheckout({ accountId: OWN, product: identify({ mode: 'subscription', priceId: 'price_test_portal_management' }), amountCents: 19900, mode: 'subscription', customerId: 'cus_x', subscriptionId: 'sub_old_addon' });
  assert.equal(res.kind, 'addon');
  assert.equal(profiles[OWN].portal_addon_status, 'active');
  assert.equal(profiles[OWN].plan, 'upkeep');
});
