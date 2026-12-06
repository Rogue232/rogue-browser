// Plan entitlements + timing (portal/lib/plan-core.js) and the plan-aware admin overdue rule.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const P = require(path.join(__dirname, '..', 'portal', 'lib', 'plan-core.js'));
const A = require(path.join(__dirname, '..', 'portal', 'lib', 'admin-core.js'));

test('feature unlocks follow the plan', () => {
  assert.equal(P.hasFeature('upkeep', 'urgent_fixes'), false);
  assert.equal(P.hasFeature('upkeep_large', 'urgent_fixes'), true);
  assert.equal(P.hasFeature('managed', 'urgent_fixes'), true);
  assert.equal(P.hasFeature('managed', 'monthly_report'), true);
  assert.equal(P.hasFeature('upkeep_large', 'monthly_report'), false);
  assert.equal(P.hasFeature('managed', 'quarterly_refresh'), true);
  assert.equal(P.hasFeature('upkeep', 'quarterly_refresh'), false);
  assert.equal(P.hasFeature({ plan: 'managed' }, 'gbp_sync'), true);
  assert.equal(P.hasFeature(null, 'urgent_fixes'), false);
  assert.equal(P.hasFeature('bogus', 'urgent_fixes'), false);
});

test('expected-live dates use business days per plan', () => {
  // Friday 2026-11-20: Upkeep +5bd = Fri Nov 27, Priority +3bd = Wed Nov 25, Managed +2bd = Tue Nov 24.
  assert.equal(P.expectedLive('2026-11-20T15:00:00Z', 'upkeep', false), '2026-11-27');
  assert.equal(P.expectedLive('2026-11-20T15:00:00Z', 'upkeep_large', false), '2026-11-25');
  assert.equal(P.expectedLive('2026-11-20T15:00:00Z', 'managed', false), '2026-11-24');
  assert.equal(P.expectedLive('2026-11-20T15:00:00Z', 'upkeep_large', true), '2026-11-20');
  // Urgent is ignored on a plan that does not include it.
  assert.equal(P.expectedLive('2026-11-20T15:00:00Z', 'upkeep', true), '2026-11-27');
});

test('overdue waits for the plan promise, and never counts waiting-on-client', () => {
  const req = { status: 'submitted', created_at: '2026-11-20T15:00:00Z', details: {} };
  assert.equal(P.isOverdue(req, 'upkeep', '2026-11-27T23:59:00Z'), false);
  assert.equal(P.isOverdue(req, 'upkeep', '2026-11-28T00:01:00Z'), true);
  assert.equal(P.isOverdue(req, 'managed', '2026-11-25T00:01:00Z'), true);
  assert.equal(P.isOverdue({ status: 'preview_ready', created_at: '2026-11-01', details: {} }, 'upkeep', '2026-12-01'), false);
  assert.equal(P.isOverdue({ status: 'done', created_at: '2026-11-01', details: {} }, 'upkeep', '2026-12-01'), false);
  const urg = { status: 'submitted', created_at: '2026-11-20T09:00:00Z', details: { urgent: true } };
  assert.equal(P.isOverdue(urg, 'managed', '2026-11-20T23:00:00Z'), false);
  assert.equal(P.isOverdue(urg, 'managed', '2026-11-21T00:01:00Z'), true);
});

test('admin overdue uses the client plan when a lookup is given, flat 48h without one', () => {
  const req = { account_id: 'a1', status: 'submitted', created_at: '2026-11-20T15:00:00Z', details: {} };
  const now = '2026-11-24T15:00:00Z'; // 4 days later: past flat 48h, inside Upkeep's 5 business days
  assert.equal(A.isOverdue(req, now), true, 'legacy fallback still flags at 48h');
  assert.equal(A.isOverdue(req, now, { a1: 'upkeep' }), false, 'Upkeep promise is 5 business days');
  assert.equal(A.isOverdue(req, now, { a1: 'managed' }), false, 'the due day itself is not overdue yet');
  assert.equal(A.isOverdue(req, '2026-11-25T00:01:00Z', { a1: 'managed' }), true, 'Managed promise is 2 business days');
  const stats = A.requestStats([req], now, { a1: 'upkeep' });
  assert.equal(stats.open, 1); assert.equal(stats.overdue, 0);
});

test('quarterly refresh comes due three months after plan start (Managed only)', () => {
  const prof = { plan: 'managed', created_at: '2026-08-10T00:00:00Z' };
  assert.equal(P.refreshStatus(prof, '2026-11-09T00:00:00Z').due, false);
  const s = P.refreshStatus(prof, '2026-11-20T00:00:00Z');
  assert.equal(s.due, true); assert.equal(s.quartersElapsed, 1); assert.equal(s.nextDue, '2027-02-10');
  assert.equal(P.refreshStatus({ plan: 'upkeep', created_at: '2026-08-10' }, '2026-11-20'), null);
});

test('monthly report window is the last full calendar month', () => {
  const w = P.lastMonth('2026-11-20T12:00:00Z');
  assert.equal(w.start, '2026-10-01'); assert.equal(w.end, '2026-11-01'); assert.equal(w.label, 'October 2026');
  const jan = P.lastMonth('2027-01-05T12:00:00Z');
  assert.equal(jan.start, '2026-12-01'); assert.equal(jan.label, 'December 2026');
});
