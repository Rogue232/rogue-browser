/* Plan rules, shared by the browser and the server, so a plan unlocks exactly the same things everywhere.
   The plan on the account (written only by the Stripe webhook) is checked against this one map; the
   portal-data function uses it to decide what to send, the page uses it to decide what to draw.
   Hiding a button is never the security: the server applies the same rules.

   The published offer is netlify/lib/catalog.js. Its browser copy is the generated OFFER block below
   (site-src/offer-sync.mjs writes it; never type a name or a price here):
     Lead Catch (key `core`)   a website plan: hosting, daily site check, SEO basics, Google Business Profile set
                               up, quote requests emailed to the owner, a monthly lead count, up to 2 small updates.
     Front Desk                Lead Catch, plus an AI phone line for missed and after-hours calls and an email
                               summary of each call. Nothing else: no follow-ups, no review requests.
     Revenue Recovery          shown on the site, sold by hand, never an account plan here.
     Autopilot (not sold)      the key still resolves for the dark follow-up engine and its test business.
   "Fixes such as a broken link or a typo are always included and never count. Extra pages, redesigns and
   new features are quoted before any work starts." (FAQ, "What counts as a small update?")

   Runs in the browser (window.SSPlanCore) and in Node (require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SSPlanCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* offer:start (generated from netlify/lib/catalog.js by `npm run build`; never edit by hand) */
  var OFFER = {"planOrder":["core","front_desk"],"offeredPlans":["core","front_desk"],"shownPlans":["core","front_desk","revenue_recovery"],"yearlyPlans":["core"],"plans":{"core":{"key":"core","name":"Lead Catch","cents":15000,"freeMonth":true,"yearly":true,"tagline":"A website that catches the people already trying to reach you.","scope":"A website plan. No phone answering.","perks":["Your website, with hosting included","A daily automatic check that the site is up and its forms work","SEO basics: titles and descriptions for each service and town, schema, sitemap submitted","Google Business Profile set up","Quote requests emailed to you as they come in","A monthly report of the leads your site caught","Up to 2 small updates a month"]},"front_desk":{"key":"front_desk","name":"Front Desk","cents":55000,"freeMonth":false,"yearly":false,"tagline":"Answers the calls you miss.","label":"Pilot","setupCents":35000,"perks":["Everything in Lead Catch","Maya, an AI that answers your missed and after-hours calls","An email summary of every call she answers","You keep your number: calls you don’t answer forward to the line"]},"revenue_recovery":{"key":"revenue_recovery","name":"Revenue Recovery","cents":105000,"freeMonth":false,"yearly":false,"tagline":"Chase the quotes you already gave, bring past customers back, and turn one-time jobs into yearly plans.","label":"Limited pilot","setupCents":75000,"priceNote":"while in pilot","askOnly":true,"perks":["Everything in Front Desk","Follow-up emails on the estimates you already sent","Seasonal and past-customer reminder emails","A maintenance-plan signup page, billed through your own Stripe","A monthly report of jobs you mark as won from those emails","Email only"]},"autopilot":{"key":"autopilot","name":"Autopilot","cents":25000,"freeMonth":true,"yearly":false,"perks":[]}},"legacyTo":{"upkeep":"core","upkeep_large":"core","managed":"core"},"builds":{"one_pager_launch":{"name":"One-pager","cents":95000,"noPlanCents":195000},"website_launch":{"name":"Website","cents":195000,"noPlanCents":335000}},"offeredBuilds":["one_pager_launch","website_launch"],"extraPageCents":20000,"phoneSetupCents":35000,"annualMultiple":10,"filesWindowDays":60,"filesTable":[{"plan":"core","name":"Lead Catch","onePager":7,"website":10},{"plan":"front_desk","name":"Front Desk","onePager":2,"website":3},{"plan":"revenue_recovery","name":"Revenue Recovery","onePager":1,"website":2}],"quotedBuilds":[{"key":"ambitious","name":"Ambitious Build","note":"Custom scope, quoted free"}]};
  /* offer:end */
  // PLAN_ORDER: the plans sold today, cheapest first. TIERS: every key an account may carry.
  var PLAN_ORDER = OFFER.planOrder;
  var TIERS = ['core', 'autopilot', 'front_desk'];
  var PLAN_NAMES = {}, PLAN_CENTS = {};
  TIERS.forEach(function (k) { PLAN_NAMES[k] = OFFER.plans[k].name; PLAN_CENTS[k] = OFFER.plans[k].cents; });
  var PHONE_SETUP_CENTS = OFFER.phoneSetupCents;
  // Keys a grandfathered account may still carry from before the Dec 6 ladder. They get Lead Catch's rules
  // and are shown as Lead Catch at their own locked rate; nothing from those older plans is promised here.
  var LEGACY_TO = OFFER.legacyTo;
  var UPDATES_PER_MONTH = 2;
  var TZ = 'America/New_York';

  /* What each plan unlocks, plan by plan (Dec 16, 2026: Front Desk is Lead Catch plus the phone line,
     nothing more; the follow-up features belong to the unsold Autopilot key only). */
  var EVERY = TIERS, FOLLOW = ['autopilot'], PHONE = ['front_desk'];
  var FEATURES = {
    site_check: EVERY, technical_seo: EVERY, gbp_setup: EVERY, lead_alerts: EVERY, lead_count: EVERY,
    small_updates: EVERY, hosting: EVERY, monthly_report: EVERY, google_numbers: EVERY,
    instant_reply: FOLLOW, followups: FOLLOW, review_requests: FOLLOW, won_lost: FOLLOW,
    calls: PHONE, call_summaries: PHONE, phone_leads: PHONE
  };

  // The plan's rule key: core | autopilot | front_desk, or null when there is no plan.
  function tier(profileOrKey) {
    if (!profileOrKey) return null;
    var k = typeof profileOrKey === 'string' ? profileOrKey : profileOrKey.plan;
    if (TIERS.indexOf(k) !== -1) return k;
    return LEGACY_TO[k] || null;
  }
  // Where a plan sits on the ladder sold today (-1: no plan, or a key that is not sold).
  function rank(profileOrKey) { return PLAN_ORDER.indexOf(tier(profileOrKey) || ''); }
  function isActive(profile) { return !!(profile && profile.plan_status === 'active' && tier(profile)); }
  function hasFeature(profileOrKey, feature) {
    var plans = FEATURES[feature], t = tier(profileOrKey);
    return !!(plans && t && plans.indexOf(t) !== -1);
  }
  function planName(profileOrKey) { var t = tier(profileOrKey); return t ? PLAN_NAMES[t] : null; }

  // Everything one account may see and do, in one object. An inactive plan keeps its name (so the
  // client sees which plan to restart) but unlocks nothing.
  function entitlements(profile) {
    var t = tier(profile), active = isActive(profile);
    var on = function (f) { return active && hasFeature(t, f); };
    return {
      plan: t, name: t ? PLAN_NAMES[t] : null, active: active, legacy: !!(profile && LEGACY_TO[profile.plan]),
      updatesPerMonth: active ? UPDATES_PER_MONTH : 0,
      leads: on('lead_count'), google: on('google_numbers'), reports: on('monthly_report'), changes: on('small_updates'),
      followups: on('followups'), wonLost: on('won_lost'), reviewRequests: on('review_requests'),
      calls: on('calls'), phoneLeads: on('phone_leads')
    };
  }

  /* ---------------- months (America/New_York, where Sunstead runs from) ---------------- */
  function monthOf(when, tz) {
    var d = when instanceof Date ? when : new Date(when == null ? Date.now() : when);
    var parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz || TZ, year: 'numeric', month: '2-digit' }).formatToParts(d);
    var y = parts.filter(function (p) { return p.type === 'year'; })[0].value;
    var m = parts.filter(function (p) { return p.type === 'month'; })[0].value;
    return y + '-' + m + '-01';
  }
  function addMonths(month, n) {
    var y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)) - 1 + n;
    var d = new Date(Date.UTC(y, m, 1));
    return d.toISOString().slice(0, 10);
  }
  function lastMonth(now) { return addMonths(monthOf(now), -1); }
  function monthName(month, opts) {
    var d = new Date(month.slice(0, 7) + '-15T12:00:00Z');
    return d.toLocaleDateString('en-US', Object.assign({ month: 'long', year: 'numeric', timeZone: 'UTC' }, opts || {}));
  }
  function monthShort(month) { return monthName(month, { month: 'long', year: undefined }); }

  /* ---------------- the 2 small updates a month ---------------- */
  // Request types that never use one of the month's updates: fixes are always included, and bigger work
  // (extra pages, redesigns, new features) is quoted before any work starts.
  var NEVER_COUNTS = { fix_request: true, bigger_change: true };
  function counts(type) { return !NEVER_COUNTS[type]; }

  // The month a request counts toward: its allowance_month, else the month it was sent.
  function requestMonth(q) { return q.allowance_month ? String(q.allowance_month).slice(0, 10) : monthOf(q.created_at); }
  function countsTowardAllowance(q) { return q.counts_toward_allowance === false ? false : counts(q.type); }

  // How the month stands: { month, limit, extra, used, left, queued: [requests waiting for a later month] }.
  // overrides: plan_overrides rows (kind extra_update, not revoked) for this business.
  function allowance(input) {
    input = input || {};
    var month = input.month || monthOf(input.now);
    var base = input.limit == null ? UPDATES_PER_MONTH : input.limit;
    var extra = (input.overrides || []).filter(function (o) {
      return o && o.kind === 'extra_update' && !o.revoked_at && String(o.month).slice(0, 10) === month;
    }).reduce(function (s, o) { return s + (Number(o.amount) || 0); }, 0);
    var used = 0, queued = [];
    (input.requests || []).forEach(function (q) {
      if (!q || !countsTowardAllowance(q)) return;
      var m = requestMonth(q);
      if (m === month) used++;
      else if (m > month) queued.push(q);
    });
    var limit = base + extra;
    return { month: month, limit: limit, base: base, extra: extra, used: used, left: Math.max(0, limit - used), queued: queued };
  }

  // Where a new request goes: this month while there is room, otherwise the first later month with room.
  // { counts, month, queued } — queued means it waits for that month and starts then.
  function placeRequest(input) {
    var type = input.type, now = input.now;
    var thisMonth = monthOf(now);
    if (!counts(type)) return { counts: false, month: thisMonth, queued: false };
    for (var i = 0; i < 24; i++) {
      var m = addMonths(thisMonth, i);
      var a = allowance({ month: m, requests: input.requests, overrides: input.overrides, limit: input.limit });
      if (a.left > 0) return { counts: true, month: m, queued: i > 0 };
    }
    return { counts: true, month: addMonths(thisMonth, 24), queued: true };
  }

  // The plain-words line the client reads. a: allowance(...) for this month.
  function allowanceLine(a) {
    if (!a) return '';
    var n = a.left;
    return n + ' of ' + a.limit + ' change' + (a.limit === 1 ? '' : 's') + ' left this month';
  }

  /* ---------------- request status, as the client reads it ---------------- */
  // Same state machine the backend uses (submitted -> in_progress -> preview_ready -> approved -> done);
  // these are the words the client sees. A request waiting for a later month reads "Queued".
  var STATUS_WORDS = { submitted: 'Received', in_progress: 'In progress', preview_ready: 'Preview ready', approved: 'Approved', done: 'Live' };
  function statusWord(q, now) {
    if (q && q.status === 'submitted' && countsTowardAllowance(q) && requestMonth(q) > monthOf(now)) return 'Queued';
    return STATUS_WORDS[q && q.status] || '';
  }
  // Sunstead's move: open and not waiting on the client (preview_ready waits on the client).
  var OPEN = { submitted: true, in_progress: true, approved: true };
  // Overdue for the owner view: our move for more than 48 hours. A queued request isn't due yet.
  function isOverdue(q, now) {
    if (!q || !OPEN[q.status]) return false;
    var t = now instanceof Date ? now.getTime() : (now == null ? Date.now() : new Date(now).getTime());
    if (q.status === 'submitted' && countsTowardAllowance(q) && requestMonth(q) > monthOf(t)) return false;
    var since = new Date(q.updated_at || q.created_at).getTime();
    return t - since > 48 * 3600000;
  }

  /* ---------------- setup checklist (onboarding) ---------------- */
  // Each step: { key, label, state: 'done' | 'waiting' | 'missing', detail }. 'waiting' is a step that
  // is ours or the client's to finish; it is never shown as done until the data says so.
  var GBP_STEP_WORDS = {
    not_started: 'Confirm your details', info_complete: 'Verify with Google', verification_pending: 'Google is verifying',
    manager_invited: 'We are checking the Manager invite', connected: 'Done, we\'re managing it', live_on_site: 'Done, we\'re managing it', access_lost: 'Access stopped working'
  };
  function setupChecklist(input) {
    input = input || {};
    var p = input.profile || {}, s = input.setup || {}, g = input.google || {}, health = input.lastCheck || null;
    var steps = [];
    steps.push({ key: 'plan', label: 'Plan active', state: isActive(p) ? 'done' : 'missing',
      detail: isActive(p) ? planName(p) : (p.plan ? planName(p) + ' is not active' : 'No plan yet') });
    var live = !!s.site_live_at;
    steps.push({ key: 'site', label: 'Website live', state: live ? 'done' : 'waiting',
      detail: live ? (s.site_url || p.domain || '') : 'Being built' });
    steps.push({ key: 'domain', label: 'Domain connected', state: s.domain_connected_at ? 'done' : 'waiting',
      detail: s.domain_connected_at ? (p.domain || s.site_url || '') : 'Not connected yet' });
    var gbp = g.gbp_status || 'not_connected', ga4 = g.ga4_status || 'not_connected';
    // input.gbpStatus is the Google profile card's status (portal/lib/gbp-core.js), when that card exists:
    // the step then says where the client is in its three steps, and is done only once Sunstead has
    // confirmed its Manager access.
    var gs = input.gbpStatus;
    if (gs) steps.push({ key: 'gbp', label: 'Google Business Profile', state: gs === 'connected' || gs === 'live_on_site' ? 'done' : gs === 'access_lost' ? 'missing' : 'waiting', detail: GBP_STEP_WORDS[gs] || GBP_STEP_WORDS.not_started });
    else steps.push({ key: 'gbp', label: 'Google Business Profile access', state: gbp === 'connected' ? 'done' : gbp === 'error' ? 'missing' : 'waiting',
      detail: gbp === 'connected' ? 'Access granted' : gbp === 'error' ? 'Access stopped working' : gbp === 'pending' ? 'Invite sent, waiting for access' : 'Not granted yet' });
    steps.push({ key: 'ga4', label: 'Google Analytics access', state: ga4 === 'connected' ? 'done' : ga4 === 'error' ? 'missing' : 'waiting',
      detail: ga4 === 'connected' ? 'Access granted' : ga4 === 'error' ? 'Access stopped working' : ga4 === 'pending' ? 'Invite sent, waiting for access' : 'Not granted yet' });
    if (tier(p) === 'front_desk') {
      var fd = s.front_desk_status || 'not_started';
      steps.push({ key: 'phone', label: 'Phone line answering', state: fd === 'live' ? 'done' : 'waiting',
        detail: fd === 'live' ? 'Answering missed calls' : fd === 'setting_up' ? 'Being set up' : 'Not started' });
    }
    if (health && live) steps.push({ key: 'check', label: 'Daily site check', state: health.ok ? 'done' : 'missing', detail: health.ok ? 'Site up at last check' : 'Site did not answer at last check' });
    var done = steps.filter(function (x) { return x.state === 'done'; }).length;
    return { steps: steps, done: done, total: steps.length, complete: done === steps.length };
  }

  return {
    OFFER: OFFER, PLAN_ORDER: PLAN_ORDER, TIERS: TIERS, PLAN_NAMES: PLAN_NAMES, PLAN_CENTS: PLAN_CENTS, PHONE_SETUP_CENTS: PHONE_SETUP_CENTS,
    LEGACY_TO: LEGACY_TO, UPDATES_PER_MONTH: UPDATES_PER_MONTH, FEATURES: FEATURES, TZ: TZ,
    tier: tier, rank: rank, isActive: isActive, hasFeature: hasFeature, planName: planName, entitlements: entitlements,
    monthOf: monthOf, addMonths: addMonths, lastMonth: lastMonth, monthName: monthName, monthShort: monthShort,
    counts: counts, requestMonth: requestMonth, countsTowardAllowance: countsTowardAllowance,
    allowance: allowance, placeRequest: placeRequest, allowanceLine: allowanceLine,
    STATUS_WORDS: STATUS_WORDS, statusWord: statusWord, OPEN: OPEN, isOverdue: isOverdue,
    setupChecklist: setupChecklist
  };
});
