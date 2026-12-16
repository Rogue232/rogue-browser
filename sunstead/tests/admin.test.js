// Owner view (admin command center): the shared numbers in portal/lib/admin-core.js and the
// owner-only functions (snapshot, email snapshot, costs, notes) through their real handlers.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const A = require(path.join(__dirname, '..', 'portal', 'lib', 'admin-core.js'));
const lib = (f) => require(path.join(__dirname, '..', 'netlify', 'lib', f));
const fn = (f) => require(path.join(__dirname, '..', 'netlify', 'functions', f));

const NOW = new Date('2026-11-18T15:00:00Z');
const ago = (d, h) => new Date(NOW.getTime() - (d * 24 + (h || 0)) * 3600000).toISOString();
const C = (id, o) => Object.assign({ id, email: id + '@x.test', business_name: 'Biz ' + id, plan: null, plan_status: 'none', account_type: 'free', locked_rate_cents: null, is_admin: false, created_at: ago(100) }, o);
const clients = [
  C('a', { plan: 'upkeep', plan_status: 'active', account_type: 'paid', locked_rate_cents: 7500, created_at: ago(3) }),
  C('b', { plan: 'managed', plan_status: 'active', account_type: 'paid', locked_rate_cents: 29900, portal_addon_status: 'active', portal_addon_rate_cents: 19900, created_at: ago(9) }),
  C('c', { plan: 'upkeep_large', plan_status: 'active', account_type: 'comp', locked_rate_cents: 0, created_at: ago(40) }),
  C('d', { plan: 'upkeep', plan_status: 'inactive', account_type: 'paid', locked_rate_cents: 7500, created_at: ago(200) }),
  C('e', { plan: 'upkeep_large', plan_status: 'active', account_type: 'paid', locked_rate_cents: null, trial_ends_at: ago(-5), created_at: ago(1) }),
  C('adm', { is_admin: true, created_at: ago(1) }),
];

test('MRR counts paying plans at their locked rate plus active add-ons; comp and inactive never count', () => {
  const m = A.mrr(clients);
  assert.equal(m.plans, 7500 + 29900 + 15000, 'locked rates; no locked rate falls back to the plan price');
  assert.equal(m.addons, 19900);
  assert.equal(m.total, 72300);
  assert.equal(m.paying, 3); assert.equal(m.comp, 1); assert.equal(m.compValue, 15000); assert.equal(m.addonCount, 1);
  // Older plan keys are grouped as Lead Catch (the only rules they get), each at its own locked rate.
  assert.deepEqual(m.byPlan.core, { count: 3, cents: 7500 + 29900 + 15000 });
  assert.deepEqual(Object.keys(m.byPlan), ['core', 'autopilot', 'front_desk']);
  assert.equal(A.money(72300), '$723'); assert.equal(A.money(1250), '$12.50'); assert.equal(A.money(-500), '−$5');
});

test('signups per week, activation, trials ending', () => {
  const w = A.signupsPerWeek(clients, NOW, 4);
  assert.equal(w.starts.length, 4); assert.equal(w.starts[3], '2026-11-16', 'weeks start on Monday');
  assert.deepEqual(w.counts, [0, 0, 2, 1], 'Nov 9 and Nov 15 fall in the week of Nov 9; admins are never counted');
  assert.deepEqual(A.activation(clients, NOW, 30), { signups: 3, active: 3, pct: 100 });
  const t = A.trials(clients, NOW);
  assert.equal(t.length, 1); assert.equal(t[0].client.id, 'e'); assert.equal(t[0].daysLeft, 5);
  assert.equal(A.initials('Pelican & Pine Café'), 'PC'); assert.equal(A.initials(''), '?'); assert.equal(A.initials('bob'), 'B');
});

test('requests: open means Sunstead\'s move; overdue after 48 hours; waiting on the client is separate', () => {
  const reqs = [
    { id: 'r1', status: 'submitted', created_at: ago(3), account_id: 'a', title: 'Old one' },
    { id: 'r2', status: 'in_progress', created_at: ago(0, 5), account_id: 'a', title: 'Fresh' },
    { id: 'r3', status: 'preview_ready', created_at: ago(10), account_id: 'b', title: 'Waiting' },
    { id: 'r4', status: 'done', created_at: ago(9), updated_at: ago(2), account_id: 'b', title: 'Done' },
    { id: 'r5', status: 'approved', created_at: ago(5), account_id: 'b', title: 'Approved, not live' },
  ];
  assert.deepEqual(A.requestStats(reqs, NOW), { open: 3, overdue: 2, waiting: 1, doneWeek: 1, donePrevWeek: 0, total: 5 });
  assert.equal(A.isOverdue(reqs[2], NOW), false, 'a preview waiting on the client is not overdue for Sunstead');
  assert.equal(A.ageLabel(30), '1 day'); assert.equal(A.ageLabel(5), '5 hours');
});

test('needs attention lists only actionable things, oldest request first, and is empty when all is well', () => {
  const reqs = [{ id: 'r1', status: 'submitted', created_at: ago(5), account_id: 'a', title: 'Fix menu' }, { id: 'r2', status: 'in_progress', created_at: ago(3), account_id: 'b', title: 'New photos' }];
  const items = A.attention({ clients, requests: reqs, payments: [{ id: 'p1', amount_cents: 19900, email: 'x@y.z', mode: 'subscription' }], unread: { a: 2 } }, NOW);
  assert.deepEqual(items.map((i) => i.kind), ['request', 'request', 'trial', 'payment', 'message']);
  assert.equal(items[0].route, 'requests/r1'); assert.equal(items[0].tone, 'high', 'over 4 days is high');
  assert.match(items[2].title, /free month ends in 5 days/);
  assert.match(items[3].title, /\$199 payment didn’t match/);
  assert.equal(items[4].route, 'messages/a');
  assert.deepEqual(A.attention({ clients: [], requests: [], payments: [], unread: {} }, NOW), []);
  assert.deepEqual(A.unreadByBusiness([{ business_id: 'a', sunstead_read_at: ago(2) }], [
    { business_id: 'a', from_sunstead: false, created_at: ago(1) }, { business_id: 'a', from_sunstead: false, created_at: ago(3) },
    { business_id: 'a', from_sunstead: true, created_at: ago(0) }, { business_id: 'zz', from_sunstead: false, created_at: ago(0) }]), { a: 1 });
});

test('snapshots: today\'s row, and the comparison only when history reaches back', () => {
  const s = A.snapshot(clients, [{ status: 'submitted', created_at: ago(1) }], NOW);
  assert.deepEqual(s, { day: '2026-11-18', mrr_cents: 72300, paying: 3, comp: 1, addons: 1, open_requests: 1, clients: 5, signups_7d: 2 });
  const snaps = [{ day: '2026-10-20', mrr_cents: 50000 }, { day: '2026-11-11', mrr_cents: 60000 }];
  assert.equal(A.snapshotAgo(snaps, NOW, 30).day, '2026-10-20', 'within 3 days of 30 days ago');
  assert.equal(A.snapshotAgo(snaps, NOW, 60), null);
  assert.deepEqual(A.change(72300, 50000, A.money, '30 days ago'), { text: '+$223 vs 30 days ago', dir: 'up' });
  assert.deepEqual(A.change(3, null, null, 'last week'), { text: 'No earlier figure yet', dir: 'flat' });
  assert.deepEqual(A.change(2, 5, null, 'last week'), { text: '−3 vs last week', dir: 'down' });
});

test('costs: validation, monthly equivalents, and margins (total and per client)', () => {
  assert.equal(A.validateCost({ name: 'Netlify Pro', category: 'hosting', cadence: 'monthly', amount: '$19', starts_on: '2026-01-01' }).clean.amount_cents, 1900);
  const bad = A.validateCost({ name: '', category: 'snacks', cadence: 'weekly', amount: '-5', starts_on: 'soon', ends_on: '2025-01-01', business_id: 'nope' });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['amount', 'business_id', 'cadence', 'category', 'name', 'starts_on']);
  assert.match(A.validateCost({ name: 'x', category: 'other', cadence: 'monthly', amount: '1', starts_on: '2026-02-01', ends_on: '2026-01-01' }).errors.ends_on, /before the start/);
  const costs = [
    { name: 'Hosting', category: 'hosting', cadence: 'monthly', amount_cents: 2500, starts_on: '2026-01-01', ends_on: null, business_id: null },
    { name: 'Domain', category: 'domain', cadence: 'yearly', amount_cents: 2400, starts_on: '2026-01-01', ends_on: null, business_id: 'b' },
    { name: 'Photographer', category: 'contractor', cadence: 'one_time', amount_cents: 30000, starts_on: '2026-11-03', ends_on: null, business_id: 'b' },
    { name: 'Old tool', category: 'software', cadence: 'monthly', amount_cents: 9900, starts_on: '2025-01-01', ends_on: '2026-06-30', business_id: null },
  ];
  const m = A.margins(clients, costs, NOW);
  assert.equal(m.costs, 2500 + 200, 'yearly spread over 12; one-time and ended costs excluded');
  assert.equal(m.margin, 72300 - 2700); assert.equal(m.pct, 96); assert.equal(m.shared, 2500); assert.equal(m.oneTimeThisMonth, 30000);
  const b = m.perClient.find((x) => x.client.id === 'b');
  assert.deepEqual([b.revenue, b.costs, b.margin], [49800, 200, 49600], '$299 plan + $199 add-on − $2 domain');
  assert.equal(m.perClient.some((x) => x.client.id === 'c'), false, 'comp accounts with no costs have no margin row');
});

/* ---------------- functions ---------------- */
const sb = lib('supabase.js'), email = lib('email.js');
let tables, sent;
const ADM = '44444444-4444-4444-8444-444444444444', OWN = '11111111-1111-4111-8111-111111111111';
sb.userFromToken = async (t) => ({ tok_admin: { id: ADM }, tok_owner: { id: OWN } })[t] || null;
sb.getProfile = async (id) => tables.profiles.find((p) => p.id === id) || null;
sb.db = async (method, p, opts = {}) => {
  const [table, query = ''] = p.split('?');
  const q = new URLSearchParams(query), rows = tables[table] || (tables[table] = []);
  const match = (r) => [...q.entries()].every(([k, v]) => ['select', 'order', 'limit'].includes(k) || (v === 'is.null' ? r[k] == null : !v.startsWith('eq.') || String(r[k]) === decodeURIComponent(v.slice(3))));
  if (method === 'GET') return rows.filter(match);
  if (method === 'POST') {
    const b = opts.body;
    if (table === 'admin_snapshots') { const i = rows.findIndex((r) => r.day === b.day); if (i !== -1) rows[i] = b; else rows.push(b); return null; }
    const row = Object.assign({ id: table === 'admin_notes' ? rows.length + 1 : 'aaaaaaaa-0000-4000-8000-00000000000' + rows.length }, b); rows.push(row); return [row];
  }
  if (method === 'PATCH') { const hit = rows.filter(match); hit.forEach((r) => Object.assign(r, opts.body)); return hit; }
  if (method === 'DELETE') { tables[table] = rows.filter((r) => !match(r)); return null; }
  return null;
};
email.sendEmail = async (m) => { sent.push(m); };
beforeEach(() => {
  sent = [];
  tables = {
    profiles: [{ id: ADM, email: 'hello@sunsteadstudio.com', is_admin: true, created_at: ago(300) }, { id: OWN, email: 'pat@cafe.test', business_name: 'Pelican & Pine', plan: 'upkeep', plan_status: 'active', account_type: 'paid', locked_rate_cents: 7500, is_admin: false, created_at: ago(2) }],
    requests: [{ id: 'r1', account_id: OWN, title: 'Fix menu', status: 'submitted', created_at: ago(4) }],
    unmatched_payments: [], conversations: [], messages: [], admin_snapshots: [{ day: '2026-10-19', mrr_cents: 0 }], admin_costs: [], admin_notes: [],
  };
});
const post = (token, body) => ({ httpMethod: 'POST', headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
const out = (r) => JSON.parse(r.body);

test('snapshot: owner-only; "take" writes one row per day; "email" sends the caller the numbers and what needs attention', async () => {
  const h = fn('admin-snapshot.js').handler;
  assert.equal((await h(post('tok_owner', { action: 'take' }))).statusCode, 403);
  await h(post('tok_admin', { action: 'take' })); await h(post('tok_admin', { action: 'take' }));
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(tables.admin_snapshots.filter((s) => s.day === today).length, 1);
  assert.equal(tables.admin_snapshots.find((s) => s.day === today).mrr_cents, 7500);
  const r = await h(post('tok_admin', { action: 'email' }));
  assert.equal(r.statusCode, 200); assert.equal(sent[0].to, 'hello@sunsteadstudio.com');
  assert.match(sent[0].text, /Monthly recurring revenue: \$75\/mo/);
  assert.match(sent[0].text, /Signups this week: 1/);
  assert.match(sent[0].text, /Fix menu \(Pelican & Pine · open \d+ days\)/);
  assert.equal((await h(post('tok_admin', { action: 'nope' }))).statusCode, 422);
  const run = await fn('admin-snapshot-run.js').handler({});
  assert.equal(JSON.parse(run.body).ok, true);
});

test('costs: owner-only add, change, remove — same validation as the page', async () => {
  const h = fn('admin-costs.js').handler;
  const cost = { name: 'Netlify Pro', category: 'hosting', cadence: 'monthly', amount: '19', starts_on: '2026-01-01' };
  assert.equal((await h(post('tok_owner', { action: 'add', cost }))).statusCode, 403);
  let r = await h(post('tok_admin', { action: 'add', cost: Object.assign({}, cost, { amount: 'lots' }) }));
  assert.equal(r.statusCode, 422); assert.match(out(r).fields.amount, /amount in dollars/);
  r = await h(post('tok_admin', { action: 'add', cost: Object.assign({}, cost, { business_id: '99999999-9999-4999-8999-999999999999' }) }));
  assert.equal(r.statusCode, 422, 'unknown client');
  r = await h(post('tok_admin', { action: 'add', cost: Object.assign({}, cost, { business_id: OWN }) }));
  assert.equal(r.statusCode, 200); assert.equal(tables.admin_costs[0].amount_cents, 1900); assert.equal(tables.admin_costs[0].business_id, OWN);
  const id = out(r).cost.id;
  r = await h(post('tok_admin', { action: 'update', id, cost: Object.assign({}, cost, { amount: '25.50' }) }));
  assert.equal(tables.admin_costs[0].amount_cents, 2550);
  await h(post('tok_admin', { action: 'delete', id }));
  assert.equal(tables.admin_costs.length, 0);
  assert.equal((await h(post('tok_admin', { action: 'delete', id: 'x' }))).statusCode, 422);
});

test('notes: owner-only, never empty, removable', async () => {
  const h = fn('admin-notes.js').handler;
  assert.equal((await h(post('tok_owner', { action: 'add', business_id: OWN, body: 'hi' }))).statusCode, 403);
  assert.equal((await h(post('tok_admin', { action: 'add', business_id: OWN, body: '  ' }))).statusCode, 422);
  const r = await h(post('tok_admin', { action: 'add', business_id: OWN, body: 'Prefers texts over calls.' }));
  assert.equal(r.statusCode, 200); assert.equal(tables.admin_notes[0].author_id, ADM);
  await h(post('tok_admin', { action: 'delete', id: out(r).note.id }));
  assert.equal(tables.admin_notes.length, 0);
});

test('owner view tables are admin-only in the migration, and the Founding Five card is gone from the owner page', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migration-portal-v2.sql'), 'utf8');
  for (const t of ['admin_snapshots', 'admin_costs', 'admin_notes']) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`));
    assert.match(sql, new RegExp(`on public\\.${t} for select using \\(public\\.is_admin\\(\\)\\)`));
  }
  const page = fs.readFileSync(path.join(__dirname, '..', 'portal', 'admin.html'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'portal', 'admin.js'), 'utf8');
  assert.equal(/Founding Five|founding_five_claimed|fCount/.test(page), false);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8'), /\[functions\."admin-snapshot-run"\]\s+schedule = "17 12 \* \* \*"/);
});
