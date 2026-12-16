// Per-client vendor costs: the Retell teardown when Front Desk ends or a client moves off it (retry
// once, then flag), and the monthly audit that names every leak by client and stays silent when
// everything matches. No network: Retell and Porkbun are a fetch stand-in, Supabase is in memory.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { makeFakeDb } = require('./helpers/fake-db');

const ROOT = path.join(__dirname, '..');
const lib = (f) => path.join(ROOT, 'netlify', 'lib', f);

process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_only';
process.env.STRIPE_SECRET_KEY = 'sk_test_only';
process.env.RETELL_API_KEY = 'retell-key-for-tests';
delete process.env.PORKBUN_API_KEY; delete process.env.PORKBUN_SECRET_API_KEY;

const IDS = require(lib('stripe-ids.js'));
for (const k of Object.keys(IDS)) Object.assign(IDS[k], { linkId: 'plink_t_' + k, priceId: 'price_t_' + k });

const fake = makeFakeDb({ unique: { stripe_events: [['id']], vendor_resources: [['vendor', 'kind', 'external_id']] } });
const sb = require(lib('supabase.js'));
sb.db = fake.db;
sb.getProfile = async (id) => fake.rows('profiles').find((p) => p.id === id) || null;
sb.updateProfile = async (id, patch) => { const p = fake.rows('profiles').find((x) => x.id === id); Object.assign(p, patch); return p; };
const email = require(lib('email.js'));
let sent = [];
email.sendEmail = async (m) => { sent.push(m); return { id: 'x' }; };
require(lib('analytics-provision.js')).ensureAnalyticsSite = async () => {};
const vendors = require(lib('vendors.js'));
const webhook = require(path.join(ROOT, 'netlify', 'functions', 'stripe-webhook.js')).handler;

/* ---- Retell / Porkbun stand-in ---- */
let calls, retellFails, liveNumbers, liveAgents, porkbun;
global.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  calls.push({ host: u.host, method: opts.method || 'GET', path: u.pathname, auth: (opts.headers || {}).Authorization });
  const reply = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body), json: async () => body });
  if (u.host === 'api.retellai.com') {
    if ((opts.method || 'GET') === 'DELETE') {
      const n = (retellFails[u.pathname] || 0);
      if (n > 0) { retellFails[u.pathname] = n - 1; return reply(500, { message: 'Retell is having a moment' }); }
      if (retellFails[u.pathname] === -404) return reply(404, { message: 'not found' });
      return reply(200, {});
    }
    if (u.pathname === '/v2/list-phone-numbers') return reply(200, { items: liveNumbers, has_more: false });
    if (u.pathname === '/v2/list-agents') return reply(200, { items: liveAgents, has_more: false });
  }
  if (u.host === 'api.porkbun.com') return reply(200, { status: 'SUCCESS', domains: porkbun });
  return reply(404, {});
};

const FD = '11111111-1111-4111-8111-111111111111';
const CORE = '22222222-2222-4222-8222-222222222222';
const GONE = '33333333-3333-4333-8333-333333333333';
beforeEach(() => {
  fake.reset(); sent = []; calls = []; retellFails = {}; liveNumbers = []; liveAgents = []; porkbun = [];
  fake.rows('profiles').push(
    { id: FD, email: 'owner@hvac.test', business_name: 'Bay Air HVAC', plan: 'front_desk', plan_status: 'active', stripe_subscription_id: 'sub_fd', locked_rate_cents: 50000, domain: 'bayairhvac.com' },
    { id: CORE, email: 'owner@barber.test', business_name: 'Fade Room', plan: 'core', plan_status: 'active', stripe_subscription_id: 'sub_core', domain: 'faderoom.com' },
    { id: GONE, email: 'owner@roof.test', business_name: 'Gulf Roofing', plan: 'core', plan_status: 'inactive', domain: 'gulfroofing.com' },
  );
  fake.rows('vendor_resources').push(
    { id: 'vr1', account_id: FD, business_name: 'Bay Air HVAC', vendor: 'retell', kind: 'agent', external_id: 'agent_bayair', needs_plan: 'front_desk', status: 'active' },
    { id: 'vr2', account_id: FD, business_name: 'Bay Air HVAC', vendor: 'retell', kind: 'phone_number', external_id: '+18135550101', needs_plan: 'front_desk', status: 'active' },
    { id: 'vr3', account_id: FD, business_name: 'Bay Air HVAC', vendor: 'retell', kind: 'llm', external_id: 'llm_bayair', needs_plan: 'front_desk', status: 'active' },
  );
});

function signed(type, object) {
  const body = JSON.stringify({ id: 'evt_' + crypto.randomBytes(6).toString('hex'), type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex');
  return { httpMethod: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body };
}
const sub = (id, priceKey, extra = {}) => ({ id, status: 'active', customer: 'cus_1', current_period_end: Math.floor(Date.now() / 1000) + 20 * 86400, items: { data: [{ quantity: 1, price: { id: 'price_t_' + priceKey, unit_amount: { front_desk: 50000, core: 15000 }[priceKey] } }] }, ...extra });
const deletes = () => calls.filter((c) => c.host === 'api.retellai.com' && c.method === 'DELETE').map((c) => c.path);
const fdProfile = () => fake.rows('profiles').find((p) => p.id === FD);

/* ======================= teardown ======================= */

test('teardown: Front Desk subscription ends -> account inactive, number then agent then LLM deleted, logged, same run', async () => {
  const r = await webhook(signed('customer.subscription.deleted', sub('sub_fd', 'front_desk', { status: 'canceled' })));
  assert.equal(r.statusCode, 200);
  assert.equal(fdProfile().plan_status, 'inactive');
  assert.deepEqual(deletes(), ['/delete-phone-number/%2B18135550101', '/delete-agent/agent_bayair', '/delete-retell-llm/llm_bayair']);
  assert.ok(calls.every((c) => c.auth === 'Bearer retell-key-for-tests'), 'key read from the environment');
  const log = fake.rows('vendor_teardowns');
  assert.equal(log.length, 3);
  assert.ok(log.every((x) => x.ok && x.business_name === 'Bay Air HVAC' && x.trigger === 'subscription_ended' && x.result && x.attempts === 1));
  assert.ok(fake.rows('vendor_resources').every((x) => x.status === 'released' && x.released_at));
  assert.equal(sent.length, 0, 'no alert when everything released');
});

test('teardown: a cancel REQUEST (still running to period end) releases nothing', async () => {
  const r = await webhook(signed('customer.subscription.updated', sub('sub_fd', 'front_desk', { cancel_at_period_end: true })));
  assert.equal(r.statusCode, 200);
  assert.equal(fdProfile().plan_status, 'active');
  assert.deepEqual(deletes(), []);
  assert.equal(fake.rows('vendor_teardowns').length, 0);
});

test('teardown: moving off Front Desk (to Lead Catch) releases the line in the same run', async () => {
  await webhook(signed('customer.subscription.updated', sub('sub_fd', 'core')));
  assert.equal(fdProfile().plan, 'core');
  assert.equal(fdProfile().plan_status, 'active');
  assert.equal(deletes().length, 3);
  assert.ok(fake.rows('vendor_teardowns').every((x) => x.trigger === 'moved_off_front_desk'));
});

test('teardown: a Lead Catch client ending touches no Retell resource', async () => {
  await webhook(signed('customer.subscription.deleted', sub('sub_core', 'core', { status: 'canceled' })));
  assert.deepEqual(deletes(), []);
  assert.equal(fake.rows('vendor_teardowns').length, 0);
});

test('teardown: a Retell failure is retried once; a second failure is flagged as orphan risk and emailed, never silent', async () => {
  retellFails['/delete-phone-number/%2B18135550101'] = 2; // fails twice
  retellFails['/delete-agent/agent_bayair'] = 1;           // fails once, then works
  await webhook(signed('customer.subscription.deleted', sub('sub_fd', 'front_desk', { status: 'canceled' })));
  const log = fake.rows('vendor_teardowns');
  const num = log.find((x) => x.kind === 'phone_number');
  assert.equal(num.ok, false);
  assert.equal(num.attempts, 2);
  assert.match(num.result, /HTTP 500/);
  const agent = log.find((x) => x.kind === 'agent');
  assert.equal(agent.ok, true);
  assert.equal(agent.attempts, 2);
  assert.equal(fake.rows('vendor_resources').find((x) => x.kind === 'phone_number').status, 'release_failed');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'hello@sunsteadstudio.com');
  assert.match(sent[0].subject, /Phone line not released: Bay Air HVAC/);
  assert.match(sent[0].text, /\(813\) 555-0101/);
  assert.match(sent[0].text, /orphan-number risk/);
  assert.equal(fdProfile().plan_status, 'inactive', 'the account still flips inactive');
  const core = require(path.join(ROOT, 'portal', 'lib', 'admin-core.js'));
  const items = core.vendorItems(null, log);
  assert.equal(items.length, 1);
  assert.match(items[0].title, /Orphan number risk: Bay Air HVAC/);
});

test('teardown: already gone at Retell (404) counts as released', async () => {
  retellFails['/delete-agent/agent_bayair'] = -404;
  await webhook(signed('customer.subscription.deleted', sub('sub_fd', 'front_desk', { status: 'canceled' })));
  assert.ok(fake.rows('vendor_teardowns').every((x) => x.ok));
});

test('teardown: no Retell records for a Front Desk client -> flagged and emailed', async () => {
  fake.rows('vendor_resources').length = 0;
  await webhook(signed('customer.subscription.deleted', sub('sub_fd', 'front_desk', { status: 'canceled' })));
  const log = fake.rows('vendor_teardowns');
  assert.equal(log.length, 1);
  assert.equal(log[0].ok, false);
  assert.equal(sent.length, 1);
});

test('teardown: no API key -> both tries fail and the line is flagged', async () => {
  const key = process.env.RETELL_API_KEY; delete process.env.RETELL_API_KEY;
  try {
    const out = await vendors.teardownFrontDesk(fdProfile(), { trigger: 'subscription_ended', retryDelayMs: 0 });
    assert.equal(out.failed.length, 3);
    assert.ok(fake.rows('vendor_teardowns').every((x) => !x.ok && /RETELL_API_KEY/.test(x.result)));
    assert.equal(sent.length, 1);
  } finally { process.env.RETELL_API_KEY = key; }
});

/* ======================= monthly audit ======================= */

test('audit: everything matches -> no email, run stored with no exceptions', async () => {
  liveNumbers = [{ phone_number: '+18135550101', nickname: 'Bay Air HVAC' }, { phone_number: '+18135559999', nickname: 'Sunstead demo line [house]' }];
  liveAgents = [{ agent_id: 'agent_bayair', agent_name: 'Bay Air HVAC' }, { agent_id: 'agent_demo', agent_name: 'Sunstead demo line [house]' }];
  process.env.PORKBUN_API_KEY = 'pk'; process.env.PORKBUN_SECRET_API_KEY = 'sk';
  porkbun = [{ domain: 'sunsteadstudio.com', autoRenew: 1 }, { domain: 'bayairhvac.com', autoRenew: 1 }];
  try {
    const r = await vendors.runAudit({ now: new Date('2027-01-01T12:17:00Z') });
    assert.deepEqual(r.exceptions, []);
    assert.equal(r.emailed, false);
    assert.equal(sent.length, 0, 'silence when everything matches');
    assert.equal(fake.rows('vendor_audit_runs').length, 1);
    assert.equal(fake.rows('vendor_audit_runs')[0].month, '2027-01');
  } finally { delete process.env.PORKBUN_API_KEY; delete process.env.PORKBUN_SECRET_API_KEY; }
});

test('audit: names every leak by client in one email', async () => {
  fdProfile().plan_status = 'inactive';                            // Bay Air left; its line is still live
  liveNumbers = [{ phone_number: '+18135550101' }, { phone_number: '+17275550123', nickname: 'old test line' }, { phone_number: '+18135559999', nickname: 'Sunstead demo line [house]' }];
  liveAgents = [{ agent_id: 'agent_bayair', agent_name: 'Bay Air HVAC' }];
  process.env.PORKBUN_API_KEY = 'pk'; process.env.PORKBUN_SECRET_API_KEY = 'sk';
  porkbun = [{ domain: 'gulfroofing.com', autoRenew: '1' }, { domain: 'faderoom.com', autoRenew: 1 }, { domain: 'sunsteadstudio.com', autoRenew: 1 }];
  try {
    const r = await vendors.runAudit({ now: new Date('2027-01-01T12:17:00Z') });
    const lines = r.exceptions.map((x) => `${x.client} | ${x.item} | ${x.problem}`);
    assert.equal(r.exceptions.length, 4, lines.join('\n'));
    assert.ok(lines.some((l) => /^Bay Air HVAC \| Retell number \(813\) 555-0101 \| still live, but their plan has ended/.test(l)));
    assert.ok(lines.some((l) => /^No client \| Retell number \(727\) 555-0123 \| still live, but it isn’t linked/.test(l)));
    assert.ok(lines.some((l) => /^Bay Air HVAC \| Retell agent/.test(l)));
    assert.ok(lines.some((l) => /^Gulf Roofing \| Domain gulfroofing\.com \| .*transfer back not started; auto-renew is ON/.test(l)));
    assert.ok(!lines.some((l) => /Fade Room|sunsteadstudio|9999/.test(l)), 'active clients and Sunstead’s own items are not flagged');
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /Cost audit, January 2027: 4 things to fix/);
    assert.match(sent[0].text, /Gulf Roofing · Domain gulfroofing\.com/);
    assert.doesNotMatch(sent[0].text, /Netlify.*to fix|Claude.*to fix/);
  } finally { delete process.env.PORKBUN_API_KEY; delete process.env.PORKBUN_SECRET_API_KEY; }
});

test('audit: a failed release stays flagged while the number is live, and clears itself once it is gone', async () => {
  fake.rows('vendor_teardowns').push({ id: 7, created_at: '2026-12-10T10:00:00Z', business_name: 'Bay Air HVAC', vendor: 'retell', kind: 'phone_number', external_id: '+18135550101', ok: false, result: 'HTTP 500', resolved_at: null });
  fdProfile().plan_status = 'inactive';
  liveNumbers = [{ phone_number: '+18135550101' }];
  let r = await vendors.audit({ now: new Date('2027-01-01T12:00:00Z') });
  assert.equal(r.exceptions.filter((x) => /555-0101/.test(x.item)).length, 1, 'one line per number');
  liveNumbers = [];
  liveAgents = [];
  r = await vendors.audit({ now: new Date('2027-02-01T12:00:00Z') });
  assert.equal(r.resolved, 1);
  assert.ok(fake.rows('vendor_teardowns')[0].resolved_at);
});

test('audit: a future per-client vendor recorded in vendor_resources joins the audit with no new code', async () => {
  fake.rows('vendor_resources').push({ id: 'vr9', account_id: GONE, business_name: 'Gulf Roofing', vendor: 'callrail', kind: 'tracking_number', external_id: 'CR-55', status: 'active' });
  liveNumbers = [{ phone_number: '+18135550101' }];
  liveAgents = [{ agent_id: 'agent_bayair' }];
  const r = await vendors.audit({ now: new Date('2027-01-01T12:00:00Z') });
  const mine = r.exceptions.filter((x) => x.vendor === 'callrail');
  assert.equal(mine.length, 1);
  assert.match(mine[0].client, /Gulf Roofing/);
  assert.match(mine[0].item, /callrail tracking_number CR-55/);
  assert.match(mine[0].problem, /their plan has ended/);
});

test('audit: a missing key is named only when there is something to check', async () => {
  delete process.env.RETELL_API_KEY;
  try {
    let r = await vendors.audit({ now: new Date('2027-01-01T12:00:00Z') });
    assert.ok(r.exceptions.some((x) => /RETELL_API_KEY/.test(x.problem)), 'a Front Desk client exists, so Retell must be checked');
    assert.ok(r.exceptions.some((x) => /PORKBUN_API_KEY/.test(x.problem)), 'a cancelled client has a domain');
    fake.rows('profiles').length = 0; fake.rows('vendor_resources').length = 0;
    r = await vendors.audit({ now: new Date('2027-01-01T12:00:00Z') });
    assert.deepEqual(r.exceptions, []);
  } finally { process.env.RETELL_API_KEY = 'retell-key-for-tests'; }
});

test('audit: runs once per calendar month from the daily snapshot run', async () => {
  liveNumbers = [{ phone_number: '+18135550101' }]; liveAgents = [{ agent_id: 'agent_bayair' }];
  assert.ok(await vendors.maybeMonthlyAudit(new Date('2027-03-01T12:17:00Z')));
  assert.equal(await vendors.maybeMonthlyAudit(new Date('2027-03-02T12:17:00Z')), null);
  assert.ok(await vendors.maybeMonthlyAudit(new Date('2027-04-01T12:17:00Z')));
  assert.equal(fake.rows('vendor_audit_runs').length, 2);
});
