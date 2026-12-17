/* Owner-view numbers, computed one way everywhere: the admin page, the "email me this snapshot"
   function, the daily snapshot job and the tests all use this file. Only Stripe-synced profile
   fields count as money (locked rates and add-on rates); complimentary accounts are never revenue.
   Runs in the browser (window.SSAdminCore) and in Node (require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SSAdminCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PlanCore = null;
  try { PlanCore = (typeof module === 'object' && module.exports) ? require('./plan-core.js') : (typeof self !== 'undefined' ? self.SSPlanCore : null); } catch (e) { PlanCore = null; }

  var DAY = 86400000;
  /* offer:start (generated from netlify/lib/catalog.js by `npm run build`; never edit by hand) */
  var OFFER = {"planOrder":["core","front_desk"],"offeredPlans":["core","front_desk"],"shownPlans":["core","front_desk","revenue_recovery"],"yearlyPlans":["core"],"plans":{"core":{"key":"core","name":"Lead Catch","cents":15000,"freeMonth":true,"yearly":true,"tagline":"A website that catches the people already trying to reach you.","scope":"A website plan. No phone answering.","perks":["Your website, with hosting included","A daily automatic check that the site is up and its forms work","SEO basics: titles and descriptions for each service and town, schema, sitemap submitted","Google Business Profile set up","Quote requests emailed to you as they come in","A monthly report of the leads your site caught","Up to 2 small updates a month"]},"front_desk":{"key":"front_desk","name":"Front Desk","cents":55000,"freeMonth":false,"yearly":false,"tagline":"Answers the calls you miss.","label":"Pilot","setupCents":35000,"perks":["Everything in Lead Catch","Maya, an AI that answers your missed and after-hours calls","An email summary of every call she answers","You keep your number: calls you don’t answer forward to the line"]},"revenue_recovery":{"key":"revenue_recovery","name":"Revenue Recovery","cents":105000,"freeMonth":false,"yearly":false,"tagline":"Chase the quotes you already gave, bring past customers back, and turn one-time jobs into yearly plans.","label":"Limited pilot","setupCents":75000,"priceNote":"while in pilot","askOnly":true,"perks":["Everything in Front Desk","Follow-up emails on the estimates you already sent","Seasonal and past-customer reminder emails","A maintenance-plan signup page, billed through your own Stripe","A monthly report of jobs you mark as won from those emails","Email only"]},"autopilot":{"key":"autopilot","name":"Autopilot","cents":25000,"freeMonth":true,"yearly":false,"perks":[]}},"legacyTo":{"upkeep":"core","upkeep_large":"core","managed":"core"},"builds":{"one_pager_launch":{"name":"One-pager","cents":95000,"noPlanCents":195000},"website_launch":{"name":"Website","cents":195000,"noPlanCents":335000}},"offeredBuilds":["one_pager_launch","website_launch"],"extraPageCents":20000,"phoneSetupCents":35000,"annualMultiple":10,"filesWindowDays":60,"filesTable":[{"plan":"core","name":"Lead Catch","onePager":7,"website":10},{"plan":"front_desk","name":"Front Desk","onePager":2,"website":3},{"plan":"revenue_recovery","name":"Revenue Recovery","onePager":1,"website":2}],"quotedBuilds":[{"key":"ambitious","name":"Ambitious Build","note":"Custom scope, quoted free"}]};
  /* offer:end */
  // Every key an account may carry (the unsold Autopilot key included), with the catalog's names and rates.
  var PLAN_CENTS = {}, PLAN_NAMES = {};
  ['core', 'autopilot', 'front_desk'].forEach(function (k) { PLAN_CENTS[k] = OFFER.plans[k].cents; PLAN_NAMES[k] = OFFER.plans[k].name; });
  // Plan keys from before the Dec 6 ladder count as Lead Catch (at the account's own locked rate).
  var LEGACY_TO = OFFER.legacyTo;
  function planKey(k) { return PLAN_CENTS[k] ? k : LEGACY_TO[k] || null; }
  var OPEN = { submitted: true, in_progress: true, approved: true }; // Sunstead's move (preview_ready waits on the client)
  var OVERDUE_HOURS = 48;

  function money(cents) {
    var d = Math.round(Number(cents || 0)) / 100, neg = d < 0;
    var s = Math.abs(d).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(d) ? 0 : 2, maximumFractionDigits: 2 });
    return (neg ? '−$' : '$') + s;
  }
  function dayOf(d) { return new Date(d).toISOString().slice(0, 10); }
  function initials(name) {
    var parts = String(name || '').replace(/[^\p{L}\p{N}\s&]/gu, ' ').split(/\s+/).filter(function (w) { return w && w !== '&'; });
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  /* ---------------- accounts + money ---------------- */
  function groupOf(c) {
    if (c.account_type === 'comp' && c.plan_status === 'active') return 'comp';
    if (c.account_type === 'free' && !c.plan) return 'free';
    if (c.plan_status === 'active') return 'active';
    return 'other';
  }
  function isPaying(c) { return c.account_type === 'paid' && c.plan_status === 'active' && !!c.plan; }
  function planRate(c) { return c.locked_rate_cents != null ? c.locked_rate_cents : (PLAN_CENTS[planKey(c.plan)] || 0); }
  function addonRate(c) { return c.portal_addon_status === 'active' ? (c.portal_addon_rate_cents || 0) : 0; }
  // Monthly revenue from one account: its plan at the locked rate, plus an active add-on.
  function revenueOf(c) { return (isPaying(c) ? planRate(c) : 0) + addonRate(c); }
  function mrr(clients) {
    var out = { total: 0, plans: 0, addons: 0, paying: 0, comp: 0, compValue: 0, addonCount: 0, byPlan: {} };
    Object.keys(PLAN_CENTS).forEach(function (k) { out.byPlan[k] = { count: 0, cents: 0 }; });
    (clients || []).forEach(function (c) {
      if (c.is_admin) return;
      if (isPaying(c)) {
        var r = planRate(c); out.plans += r; out.paying++;
        var k = planKey(c.plan);
        if (out.byPlan[k]) { out.byPlan[k].count++; out.byPlan[k].cents += r; }
      } else if (groupOf(c) === 'comp') { out.comp++; out.compValue += PLAN_CENTS[planKey(c.plan)] || 0; }
      var a = addonRate(c); if (a) { out.addons += a; out.addonCount++; }
    });
    out.total = out.plans + out.addons;
    return out;
  }

  /* ---------------- signups + trials ---------------- */
  // Weeks start on Monday (UTC). Returns { starts: ['YYYY-MM-DD'…], counts: [n…] }, oldest first.
  function weekStart(d) {
    var t = new Date(dayOf(d) + 'T00:00:00Z'), wd = (t.getUTCDay() + 6) % 7;
    return new Date(t.getTime() - wd * DAY).toISOString().slice(0, 10);
  }
  function signupsPerWeek(clients, now, weeks) {
    var last = weekStart(now), starts = [];
    for (var i = weeks - 1; i >= 0; i--) starts.push(new Date(Date.parse(last + 'T00:00:00Z') - i * 7 * DAY).toISOString().slice(0, 10));
    var counts = starts.map(function () { return 0; });
    (clients || []).forEach(function (c) {
      if (c.is_admin || !c.created_at) return;
      var idx = starts.indexOf(weekStart(c.created_at));
      if (idx !== -1) counts[idx]++;
    });
    return { starts: starts, counts: counts };
  }
  function countSince(list, field, from, to) {
    return (list || []).filter(function (x) { var t = Date.parse(x[field]); return t >= from && t < to; }).length;
  }
  function trials(clients, now) {
    var t = new Date(now).getTime();
    // Front Desk has no free month: its trial_ends_at is only the build-fee refund deadline.
    return (clients || []).filter(function (c) { return !c.is_admin && c.plan !== 'front_desk' && c.trial_ends_at && Date.parse(c.trial_ends_at) > t; })
      .map(function (c) { return { client: c, daysLeft: Math.ceil((Date.parse(c.trial_ends_at) - t) / DAY) }; })
      .sort(function (a, b) { return a.daysLeft - b.daysLeft; });
  }
  // Of the accounts that signed up in the window, how many have an active plan now.
  function activation(clients, now, days) {
    var t = new Date(now).getTime(), from = t - days * DAY;
    var recent = (clients || []).filter(function (c) { return !c.is_admin && Date.parse(c.created_at) >= from; });
    var active = recent.filter(function (c) { return c.plan_status === 'active'; }).length;
    return { signups: recent.length, active: active, pct: recent.length ? Math.round((active / recent.length) * 100) : null };
  }

  /* ---------------- requests ---------------- */
  function requestAge(r, now) { return (new Date(now).getTime() - Date.parse(r.created_at)) / 3600000; }
  // Overdue: Sunstead's move for more than 48 hours (plan-core.js holds the one rule: a request queued
  // for a later month isn't due yet). The third argument is accepted for older callers and ignored:
  // every plan has the same turnaround.
  function isOverdue(r, now) {
    if (PlanCore) return PlanCore.isOverdue(r, now);
    return !!OPEN[r.status] && requestAge(r, now) > OVERDUE_HOURS;
  }
  function ageLabel(hours) {
    if (hours < 1) return 'just now';
    if (hours < 24) return Math.floor(hours) + ' hour' + (Math.floor(hours) === 1 ? '' : 's');
    var d = Math.floor(hours / 24); return d + ' day' + (d === 1 ? '' : 's');
  }
  function requestStats(requests, now, planLookup) {
    var t = new Date(now).getTime(), out = { open: 0, overdue: 0, waiting: 0, doneWeek: 0, donePrevWeek: 0, total: (requests || []).length };
    (requests || []).forEach(function (r) {
      if (OPEN[r.status]) out.open++;
      if (isOverdue(r, now, planLookup)) out.overdue++;
      if (r.status === 'preview_ready') out.waiting++;
      if (r.status === 'done') {
        var u = Date.parse(r.updated_at || r.created_at);
        if (u >= t - 7 * DAY) out.doneWeek++; else if (u >= t - 14 * DAY) out.donePrevWeek++;
      }
    });
    return out;
  }

  /* ---------------- needs attention ---------------- */
  // Only things Sunstead can act on. Each item: { kind, title, detail, route, tone }.
  function attention(input, now) {
    var items = [], names = {};
    (input.clients || []).forEach(function (c) { names[c.id] = c.business_name || c.email || 'A client'; });
    (input.requests || []).filter(function (r) { return isOverdue(r, now, input.planLookup); })
      .sort(function (a, b) { return Date.parse(a.created_at) - Date.parse(b.created_at); })
      .forEach(function (r) { items.push({ kind: 'request', title: r.title, detail: (names[r.account_id] || 'A client') + ' · open ' + ageLabel(requestAge(r, now)), route: 'requests/' + r.id, tone: requestAge(r, now) > 96 ? 'high' : 'mid' }); });
    trials(input.clients, now).filter(function (x) { return x.daysLeft <= 7; }).forEach(function (x) {
      items.push({ kind: 'trial', title: (x.client.business_name || x.client.email) + '’s free month ends in ' + x.daysLeft + ' day' + (x.daysLeft === 1 ? '' : 's'), detail: (PLAN_NAMES[planKey(x.client.plan)] || 'Plan') + ' · a good moment to check in', route: 'clients/' + x.client.id, tone: x.daysLeft <= 2 ? 'high' : 'mid' });
    });
    (input.payments || []).forEach(function (p) {
      items.push({ kind: 'payment', title: money(p.amount_cents) + ' payment didn’t match an account', detail: (p.email || 'Unknown email') + ' · ' + (p.mode === 'subscription' ? 'monthly' : 'one-time'), route: 'payments', tone: 'high' });
    });
    (input.vendor || []).forEach(function (v) { items.push(v); });
    Object.keys(input.unread || {}).forEach(function (id) {
      var n = input.unread[id]; if (!n) return;
      items.push({ kind: 'message', title: n + ' unread message' + (n === 1 ? '' : 's') + ' from ' + (names[id] || 'a client'), detail: 'Messages', route: 'messages/' + id, tone: 'mid' });
    });
    return items;
  }
  // Unread = client messages newer than when Sunstead last read that conversation.
  function unreadByBusiness(conversations, messages) {
    var readAt = {}, out = {};
    (conversations || []).forEach(function (c) { readAt[c.business_id] = c.sunstead_read_at || ''; });
    (messages || []).forEach(function (m) {
      if (m.from_sunstead || !(m.business_id in readAt)) return;
      if (!readAt[m.business_id] || m.created_at > readAt[m.business_id]) out[m.business_id] = (out[m.business_id] || 0) + 1;
    });
    return out;
  }

  /* ---------------- per-client vendor costs ---------------- */
  // "Needs attention" items from the latest monthly cost audit (netlify/lib/vendors.js), plus any failed
  // phone-line release newer than that audit (older ones are already in its exceptions).
  function vendorItems(latestRun, openTeardowns) {
    var items = [], runAt = latestRun ? Date.parse(latestRun.ran_at) : 0;
    (openTeardowns || []).forEach(function (t) {
      if (t.ok || t.resolved_at || (runAt && Date.parse(t.created_at) <= runAt)) return;
      items.push({ kind: 'vendor', title: 'Orphan number risk: ' + (t.business_name || 'a client'), detail: (t.external_id ? phoneLabel(t.external_id) : 'Retell line') + ' · release failed ' + dayOf(t.created_at), route: 'costs', tone: 'high' });
    });
    ((latestRun && latestRun.exceptions) || []).forEach(function (x) {
      items.push({ kind: 'vendor', title: (x.client ? x.client + ': ' : '') + x.item, detail: x.problem, route: 'costs', tone: 'high' });
    });
    return items;
  }
  function phoneLabel(id) {
    var d = String(id || '').replace(/\D/g, ''), n = d.length === 11 && d.charAt(0) === '1' ? d.slice(1) : d;
    return n.length === 10 && /^\+?\d+$/.test(String(id)) ? '(' + n.slice(0, 3) + ') ' + n.slice(3, 6) + '-' + n.slice(6) : String(id || '');
  }

  /* ---------------- daily snapshot (MRR history) ---------------- */
  function snapshot(clients, requests, now) {
    var m = mrr(clients), t = new Date(now).getTime();
    return {
      day: dayOf(now), mrr_cents: m.total, paying: m.paying, comp: m.comp, addons: m.addonCount,
      open_requests: requestStats(requests, now).open,
      clients: (clients || []).filter(function (c) { return !c.is_admin; }).length,
      signups_7d: countSince((clients || []).filter(function (c) { return !c.is_admin; }), 'created_at', t - 7 * DAY, t + 1)
    };
  }
  // The snapshot closest to `days` ago (within a 3-day window), or null when history doesn't reach back.
  function snapshotAgo(snaps, now, days) {
    var target = Date.parse(dayOf(new Date(new Date(now).getTime() - days * DAY)) + 'T00:00:00Z'), best = null;
    (snaps || []).forEach(function (s) {
      var gap = Math.abs(Date.parse(s.day + 'T00:00:00Z') - target);
      if (gap <= 3 * DAY && (!best || gap < best.gap)) best = { gap: gap, s: s };
    });
    return best ? best.s : null;
  }
  // { text, dir } for the pill under a KPI. prev null → no comparison yet.
  function change(cur, prev, fmt, period) {
    if (prev == null) return { text: 'No earlier figure yet', dir: 'flat' };
    var d = cur - prev;
    if (!d) return { text: 'Same as ' + period, dir: 'flat' };
    return { text: (d > 0 ? '+' : '−') + (fmt ? fmt(Math.abs(d)) : Math.abs(d)) + ' vs ' + period, dir: d > 0 ? 'up' : 'down' };
  }

  /* ---------------- costs + margins ---------------- */
  var CATEGORIES = { hosting: 'Hosting', software: 'Software', domain: 'Domains', contractor: 'Contractors', advertising: 'Advertising', fees: 'Fees', other: 'Other' };
  var CADENCES = { monthly: 'Monthly', yearly: 'Yearly', one_time: 'One-time' };
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function validateCost(input) {
    input = input && typeof input === 'object' ? input : {};
    var errors = {};
    var name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name) errors.name = 'Name the cost.'; else if (name.length > 120) errors.name = 'Keep the name under 120 characters.';
    var category = CATEGORIES[input.category] ? input.category : '';
    if (!category) errors.category = 'Pick a category.';
    var cadence = CADENCES[input.cadence] ? input.cadence : '';
    if (!cadence) errors.cadence = 'Pick how often it’s paid.';
    var raw = String(input.amount == null ? '' : input.amount).replace(/[$,\s]/g, '');
    var cents = /^\d{1,7}(\.\d{1,2})?$/.test(raw) ? Math.round(Number(raw) * 100) : NaN;
    if (!(cents > 0)) errors.amount = 'Enter an amount in dollars, like 25 or 12.50.';
    else if (cents > 10000000) errors.amount = 'That’s more than $100,000 — check the amount.';
    var starts = typeof input.starts_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.starts_on) && !isNaN(Date.parse(input.starts_on)) ? input.starts_on : '';
    if (!starts) errors.starts_on = 'Pick when it started.';
    var ends = typeof input.ends_on === 'string' && input.ends_on ? input.ends_on : null;
    if (ends && (!/^\d{4}-\d{2}-\d{2}$/.test(ends) || isNaN(Date.parse(ends)))) errors.ends_on = 'Pick a valid end date, or leave it blank.';
    else if (ends && starts && ends < starts) errors.ends_on = 'The end date is before the start.';
    var biz = input.business_id ? String(input.business_id) : null;
    if (biz && !UUID.test(biz)) errors.business_id = 'Pick a client, or leave it as shared.';
    var note = typeof input.note === 'string' ? input.note.trim() : '';
    if (note.length > 300) errors.note = 'Keep the note under 300 characters.';
    return { ok: !Object.keys(errors).length, errors: errors, clean: { name: name, category: category, cadence: cadence, amount_cents: cents, starts_on: starts, ends_on: ends, business_id: biz, note: note || null } };
  }
  function costActive(c, now) {
    var d = dayOf(now);
    return c.starts_on <= d && (!c.ends_on || c.ends_on >= d);
  }
  // What a cost adds to each month: monthly as is, yearly spread over 12, one-time not at all.
  function monthlyOf(c) { return c.cadence === 'monthly' ? c.amount_cents : c.cadence === 'yearly' ? Math.round(c.amount_cents / 12) : 0; }
  function margins(clients, costs, now) {
    var m = mrr(clients), active = (costs || []).filter(function (c) { return costActive(c, now); });
    var monthly = active.reduce(function (s, c) { return s + monthlyOf(c); }, 0);
    var byClient = {};
    active.forEach(function (c) { if (c.business_id) byClient[c.business_id] = (byClient[c.business_id] || 0) + monthlyOf(c); });
    var perClient = (clients || []).filter(function (c) { return !c.is_admin && (revenueOf(c) || byClient[c.id]); }).map(function (c) {
      var rev = revenueOf(c), cost = byClient[c.id] || 0;
      return { client: c, revenue: rev, costs: cost, margin: rev - cost };
    }).sort(function (a, b) { return a.margin - b.margin; });
    var shared = active.filter(function (c) { return !c.business_id; }).reduce(function (s, c) { return s + monthlyOf(c); }, 0);
    var oneTime = (costs || []).filter(function (c) { return c.cadence === 'one_time' && c.starts_on.slice(0, 7) === dayOf(now).slice(0, 7); }).reduce(function (s, c) { return s + c.amount_cents; }, 0);
    return { revenue: m.total, costs: monthly, shared: shared, margin: m.total - monthly, pct: m.total ? Math.round(((m.total - monthly) / m.total) * 100) : null, perClient: perClient, oneTimeThisMonth: oneTime };
  }

  return {
    PLAN_CENTS: PLAN_CENTS, PLAN_NAMES: PLAN_NAMES, planKey: planKey, OVERDUE_HOURS: OVERDUE_HOURS, CATEGORIES: CATEGORIES, CADENCES: CADENCES,
    money: money, initials: initials, groupOf: groupOf, isPaying: isPaying, planRate: planRate, revenueOf: revenueOf, mrr: mrr,
    weekStart: weekStart, signupsPerWeek: signupsPerWeek, countSince: countSince, trials: trials, activation: activation,
    requestAge: requestAge, isOverdue: isOverdue, ageLabel: ageLabel, requestStats: requestStats,
    attention: attention, vendorItems: vendorItems, phoneLabel: phoneLabel, unreadByBusiness: unreadByBusiness, snapshot: snapshot, snapshotAgo: snapshotAgo, change: change,
    validateCost: validateCost, costActive: costActive, monthlyOf: monthlyOf, margins: margins
  };
});
