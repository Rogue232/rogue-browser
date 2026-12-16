// Plan rules (portal/lib/plan-core.js), the single map the portal page, the portal-data function and
// the owner view all use. The catalog is the source of truth: Lead Catch $150 and
// Front Desk $550 (the Autopilot key is kept dark, not sold); every plan includes up to 2 small updates a month; fixes and quoted work never count.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const P = require(path.join(__dirname, '..', 'portal', 'lib', 'plan-core.js'));

const NOW = new Date('2026-12-07T15:00:00Z');
const active = (plan) => ({ plan, plan_status: 'active' });

test('Front Desk is Lead Catch plus call answering; the dark follow-up features stay on the retired key only', () => {
  const core = P.entitlements(active('core'));
  assert.equal(core.changes, true); assert.equal(core.leads, true); assert.equal(core.reports, true); assert.equal(core.google, true);
  assert.equal(core.followups, false); assert.equal(core.wonLost, false); assert.equal(core.calls, false); assert.equal(core.phoneLeads, false);
  const auto = P.entitlements(active('autopilot'));
  assert.equal(auto.followups, true); assert.equal(auto.wonLost, true); assert.equal(auto.reviewRequests, true); assert.equal(auto.calls, false);
  const fd = P.entitlements(active('front_desk'));
  assert.equal(fd.followups, false); assert.equal(fd.wonLost, false); assert.equal(fd.calls, true); assert.equal(fd.phoneLeads, true);
  for (const e of [core, auto, fd]) assert.equal(e.updatesPerMonth, 2, 'every plan: up to 2 small updates a month');
});

test('an inactive plan keeps its name and unlocks nothing; no plan unlocks nothing', () => {
  const e = P.entitlements({ plan: 'front_desk', plan_status: 'inactive' });
  assert.equal(e.name, 'Front Desk'); assert.equal(e.active, false);
  assert.equal(e.calls, false); assert.equal(e.changes, false); assert.equal(e.updatesPerMonth, 0);
  assert.equal(P.entitlements(null).plan, null);
  assert.equal(P.entitlements({ plan: 'bogus', plan_status: 'active' }).active, false);
});

test('grandfathered plan keys get Lead Catch rules and are shown as Lead Catch', () => {
  for (const k of ['upkeep', 'upkeep_large', 'managed']) {
    const e = P.entitlements(active(k));
    assert.equal(e.plan, 'core'); assert.equal(e.name, 'Lead Catch'); assert.equal(e.legacy, true);
    assert.equal(e.calls, false); assert.equal(e.followups, false); assert.equal(e.updatesPerMonth, 2);
  }
});

test('prices are the published ladder', () => {
  assert.deepEqual(P.PLAN_ORDER, ['core', 'front_desk']);
  assert.equal(P.PLAN_CENTS.core, 15000); assert.equal(P.PLAN_CENTS.front_desk, 55000);
  assert.equal(P.PLAN_NAMES.core, 'Lead Catch');
  assert.equal(P.PHONE_SETUP_CENTS, 35000);
});

test('months run on New York time', () => {
  // 03:30 UTC on Dec 1 is still Nov 30 in New York.
  assert.equal(P.monthOf(new Date('2026-12-01T03:30:00Z')), '2026-11-01');
  assert.equal(P.monthOf(new Date('2026-12-01T06:00:00Z')), '2026-12-01');
  assert.equal(P.addMonths('2026-12-01', 1), '2027-01-01');
  assert.equal(P.lastMonth(NOW), '2026-11-01');
});

test('2 small updates a month: fixes and quoted work never count; a third queues to next month', () => {
  const reqs = [
    { type: 'text_edit', created_at: '2026-12-02T14:00:00Z', status: 'done' },
    { type: 'fix_request', created_at: '2026-12-03T14:00:00Z', status: 'done' },
    { type: 'bigger_change', created_at: '2026-12-03T15:00:00Z', status: 'submitted' },
  ];
  let a = P.allowance({ requests: reqs, now: NOW });
  assert.deepEqual([a.used, a.left, a.limit], [1, 1, 2]);
  assert.equal(P.allowanceLine(a), '1 of 2 changes left this month');

  const second = P.placeRequest({ type: 'pricing_change', requests: reqs, now: NOW });
  assert.deepEqual(second, { counts: true, month: '2026-12-01', queued: false });
  reqs.push({ type: 'pricing_change', created_at: NOW.toISOString(), allowance_month: second.month, status: 'submitted' });
  a = P.allowance({ requests: reqs, now: NOW });
  assert.equal(P.allowanceLine(a), '0 of 2 changes left this month');

  const third = P.placeRequest({ type: 'hours_update', requests: reqs, now: NOW });
  assert.deepEqual(third, { counts: true, month: '2027-01-01', queued: true });
  const q = { type: 'hours_update', created_at: NOW.toISOString(), allowance_month: third.month, status: 'submitted' };
  assert.equal(P.statusWord(q, NOW), 'Queued');
  assert.equal(P.isOverdue({ ...q, created_at: '2026-11-01T00:00:00Z' }, NOW), false, 'a queued request is never overdue');
  reqs.push(q);
  assert.equal(P.allowance({ requests: reqs, now: NOW }).queued.length, 1);

  // A fix still goes straight through when the month is used up.
  assert.deepEqual(P.placeRequest({ type: 'fix_request', requests: reqs, now: NOW }), { counts: false, month: '2026-12-01', queued: false });
});

test('an extra update granted by the owner adds to that month only; a revoked one does not', () => {
  const reqs = [
    { type: 'text_edit', created_at: '2026-12-02T14:00:00Z', status: 'done' },
    { type: 'text_edit', created_at: '2026-12-03T14:00:00Z', status: 'done' },
  ];
  const overrides = [
    { kind: 'extra_update', month: '2026-12-01', amount: 1 },
    { kind: 'extra_update', month: '2026-11-01', amount: 1 },
    { kind: 'extra_update', month: '2026-12-01', amount: 1, revoked_at: '2026-12-04T00:00:00Z' },
  ];
  const a = P.allowance({ requests: reqs, overrides, now: NOW });
  assert.deepEqual([a.limit, a.extra, a.used, a.left], [3, 1, 2, 1]);
  assert.deepEqual(P.placeRequest({ type: 'text_edit', requests: reqs, overrides, now: NOW }), { counts: true, month: '2026-12-01', queued: false });
});

test('status words follow the backend state machine', () => {
  assert.deepEqual(Object.keys(P.STATUS_WORDS), ['submitted', 'in_progress', 'preview_ready', 'approved', 'done']);
  assert.deepEqual(Object.values(P.STATUS_WORDS), ['Received', 'In progress', 'Preview ready', 'Approved', 'Live']);
  assert.equal(P.statusWord({ status: 'submitted', type: 'text_edit', created_at: NOW.toISOString() }, NOW), 'Received');
});

test('overdue: our move for more than 48 hours; never while waiting on the client', () => {
  const old = '2026-12-01T00:00:00Z';
  assert.equal(P.isOverdue({ status: 'submitted', type: 'text_edit', created_at: old }, NOW), true);
  assert.equal(P.isOverdue({ status: 'preview_ready', type: 'text_edit', created_at: old }, NOW), false);
  assert.equal(P.isOverdue({ status: 'done', type: 'text_edit', created_at: old }, NOW), false);
  assert.equal(P.isOverdue({ status: 'in_progress', type: 'text_edit', created_at: old, updated_at: '2026-12-06T15:00:00Z' }, NOW), false);
});

test('setup checklist names each step and never shows a missing grant as done', () => {
  const p = active('front_desk');
  let c = P.setupChecklist({ profile: p, setup: {}, google: {} });
  assert.deepEqual(c.steps.map((s) => s.key), ['plan', 'site', 'domain', 'gbp', 'ga4', 'phone']);
  assert.equal(c.done, 1); assert.equal(c.complete, false);
  assert.equal(c.steps.find((s) => s.key === 'ga4').detail, 'Not granted yet');
  c = P.setupChecklist({ profile: p, setup: { site_live_at: 'x', domain_connected_at: 'x', front_desk_status: 'live' }, google: { ga4_status: 'connected', gbp_status: 'pending' }, lastCheck: { ok: true } });
  assert.equal(c.steps.find((s) => s.key === 'gbp').state, 'waiting');
  assert.equal(c.steps.find((s) => s.key === 'gbp').detail, 'Invite sent, waiting for access');
  assert.equal(c.done, 6); assert.equal(c.total, 7);
  assert.equal(P.setupChecklist({ profile: active('core'), setup: {}, google: {} }).steps.some((s) => s.key === 'phone'), false, 'no phone step off Front Desk');
});
