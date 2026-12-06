/* Plan entitlements and timing, shared by the browser and the server, so a feature unlocks
   in exactly the same way everywhere: the plan on the account (written only by the Stripe
   webhook) is checked against this one map. The client uses it to show or lock features;
   the server functions use it to enforce them — hiding a button is never the security.
   Runs in the browser (window.SSPlanCore) and in Node (require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SSPlanCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Mirrors netlify/lib/catalog.js PLAN_ORDER. Core, Autopilot and Front Desk are sold today; each includes
  // everything in the one before it. Upkeep, Priority (upkeep_large) and Managed are legacy.
  var PLAN_ORDER = ['upkeep', 'core', 'upkeep_large', 'autopilot', 'managed', 'front_desk'];
  var PLAN_NAMES = { upkeep: 'Upkeep', core: 'Core', upkeep_large: 'Priority', autopilot: 'Autopilot', managed: 'Managed', front_desk: 'Front Desk' };

  /* What each plan unlocks. Everything not listed here is on every plan:
     the guided editors, analytics,
     site health checks and the monthly health summary. */
  var FEATURES = {
    content_changes: ['core', 'upkeep_large', 'autopilot', 'managed', 'front_desk'],
    lead_replies: ['autopilot', 'front_desk'],   // reply email + day 2 / day 7 follow-ups + review request + chat assistant
    phone_line: ['front_desk'],                  // AI phone line for missed calls, email summary per call
    urgent_fixes: ['upkeep_large', 'managed'],   // same-day urgent fixes
    monthly_report: ['managed'],                 // visits + form submissions + fixes, monthly
    quarterly_refresh: ['managed'],              // a section refresh we plan and do each quarter
    gbp_sync: ['managed']                        // Google Business Profile kept in sync
  };

  function planKey(profileOrKey) {
    if (!profileOrKey) return null;
    var k = typeof profileOrKey === 'string' ? profileOrKey : profileOrKey.plan;
    return PLAN_ORDER.indexOf(k) !== -1 ? k : null;
  }
  function planRank(profileOrKey) { return PLAN_ORDER.indexOf(planKey(profileOrKey) || ''); }
  function hasFeature(profileOrKey, feature) {
    var k = planKey(profileOrKey), list = FEATURES[feature];
    return !!k && !!list && list.indexOf(k) !== -1;
  }

  /* ---------------- turnaround / SLA ---------------- */
  // Business days we aim to ship a normal request in, per plan (the published promise).
  var TURNAROUND_BDAYS = { upkeep: 5, upkeep_large: 3, managed: 2 };
  var OPEN = { submitted: true, in_progress: true, approved: true }; // our move; preview_ready waits on the client

  function dayOf(d) { return new Date(d).toISOString().slice(0, 10); }
  function isWeekend(dayStr) {
    var dow = new Date(dayStr + 'T12:00:00Z').getUTCDay();
    return dow === 0 || dow === 6;
  }
  function addBusinessDays(dayStr, n) {
    var d = dayStr, step = n >= 0 ? 1 : -1, left = Math.abs(n);
    while (left > 0) {
      var t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + step);
      d = t.toISOString().slice(0, 10);
      if (!isWeekend(d)) left--;
    }
    return d;
  }
  // The date a request should be live by. Urgent (Priority/Managed) means the same day.
  function expectedLive(createdAt, profileOrKey, urgent) {
    var start = dayOf(createdAt);
    if (urgent && hasFeature(profileOrKey, 'urgent_fixes')) return start;
    var days = TURNAROUND_BDAYS[planKey(profileOrKey)] || 5;
    return addBusinessDays(start, days);
  }
  // Overdue = still on us (not waiting on the client, not done) past the expected-live date.
  function isOverdue(req, profileOrKey, now) {
    if (!req || !OPEN[req.status]) return false;
    return dayOf(now) > expectedLive(req.created_at, profileOrKey, !!(req.details && req.details.urgent));
  }

  /* ---------------- Managed: quarterly refresh ---------------- */
  // Quarters run from the day the account was created (the plan start we have on file).
  function refreshStatus(profile, now) {
    if (!hasFeature(profile, 'quarterly_refresh') || !profile || !profile.created_at) return null;
    var start = dayOf(profile.created_at), today = dayOf(now || new Date());
    var due = addMonths(start, 3), quarters = 0;
    while (due <= today) { quarters++; due = addMonths(start, 3 * (quarters + 1)); }
    return { due: quarters > 0, quartersElapsed: quarters, nextDue: due };
  }
  function addMonths(dayStr, months) {
    var d = new Date(dayStr + 'T12:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
  }

  /* ---------------- monthly report window ---------------- */
  // The last full calendar month before `now` — the window a monthly report covers.
  function lastMonth(now) {
    var d = new Date(now || new Date());
    var y = d.getUTCFullYear(), m = d.getUTCMonth(); // month being reported is m-1
    var start = new Date(Date.UTC(y, m - 1, 1));
    var end = new Date(Date.UTC(y, m, 1));
    return {
      start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10),
      label: start.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    };
  }

  return {
    PLAN_ORDER: PLAN_ORDER, PLAN_NAMES: PLAN_NAMES, FEATURES: FEATURES,
    TURNAROUND_BDAYS: TURNAROUND_BDAYS, OPEN: OPEN,
    planKey: planKey, planRank: planRank, hasFeature: hasFeature,
    isWeekend: isWeekend, addBusinessDays: addBusinessDays, expectedLive: expectedLive, isOverdue: isOverdue,
    refreshStatus: refreshStatus, addMonths: addMonths, lastMonth: lastMonth
  };
});
