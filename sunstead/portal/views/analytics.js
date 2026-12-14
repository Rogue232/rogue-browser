/* Analytics: this month so far next to last month, and six months of leads. Every number comes from
   stored rows (leads, Front Desk calls) or the stored Google pulls (GA4 visitors, Business Profile
   calls, directions, searches and reviews). Zero shows as zero. A Google number whose access isn't
   connected says "Google access not connected yet"; nothing is estimated. */
(function () {
  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2.6l2.9 5.9 6.5.95-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.05 1.1-6.5-4.7-4.6 6.5-.95z"/></svg>';
  var STARS = STAR + STAR + STAR + STAR + STAR;
  'use strict';
  var SS = window.SS, C = window.SSC, P = window.SSPlanCore, esc = SS.esc;
  var NOT_CONNECTED = 'Google access not connected yet';

  function row(label, help, v, opts) {
    opts = opts || {};
    var lab = '<th scope="row"><span class="m-label">' + esc(label) + '</span>' + (help ? '<span class="m-help">' + esc(help) + '</span>' : '') + '</th>';
    if (opts.missing) return '<tr class="is-missing">' + lab + '<td class="num" colspan="2">' + esc(opts.missing) + '</td></tr>';
    var fmt = function (x) { return x == null ? '–' : C.num(x); };
    return '<tr' + (opts.lead ? ' class="is-lead"' : '') + '>' + lab + '<td class="num now">' + fmt(v.now) + '</td><td class="num">' + fmt(v.prev) + '</td></tr>';
  }
  var STOPPED = 'Google access stopped working';
  function why(g, which) { return g.status && g.status[which] === 'error' ? STOPPED : NOT_CONNECTED; }
  function grow(g, label, help, key, which) {
    if (!g.connected || !g.connected[which]) return row(label, help, null, { missing: why(g, which) });
    var v = g[key] || {};
    if (v.now == null && v.prev == null) return row(label, help, null, { missing: 'Not available yet' });
    return row(label, help, v);
  }

  function table(n, ent) {
    var g = n.google || { connected: {} }, rows = [];
    rows.push(row('Leads', 'Real requests from your website form', n.leads, { lead: true }));
    if (ent.phoneLeads && n.phoneLeads) rows.push(row('Phone leads', 'Answered calls tagged New lead, counted on their own', n.phoneLeads, { lead: true }));
    if (ent.calls && n.calls) rows.push(row('Calls answered', 'By your Front Desk line', n.calls));
    rows.push(grow(g, 'Visitors', 'People who opened your website', 'visitors', 'ga4'));
    rows.push(grow(g, 'Calls from Google', 'Taps on Call in your Business Profile', 'gbpCalls', 'gbp'));
    rows.push(grow(g, 'Direction requests', 'From your Business Profile', 'directions', 'gbp'));
    rows.push(grow(g, 'Profile views', 'Times your profile showed on Google Search and Maps', 'searches', 'gbp'));
    rows.push(grow(g, 'New reviews', 'On your Business Profile', 'newReviews', 'gbp'));
    var thisM = C.monthName(n.month, true), prevM = C.monthName(n.prev, true);
    return '<div class="table-wrap"><table class="compare"><caption class="sr-only">' + esc(thisM) + ' so far compared with ' + esc(prevM) + '</caption>' +
      '<thead><tr><th scope="col">What</th><th scope="col" class="num">' + esc(thisM) + ' so far</th><th scope="col" class="num">All of ' + esc(prevM) + '</th></tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody></table></div>';
  }

  function reviews(g) {
    if (!g.connected || !g.connected.gbp) return '<p class="rev-missing">' + why(g, 'gbp') + '</p>';
    if (g.reviewsTotal == null) return '<p class="rev-missing">Not available yet</p>';
    var r = g.rating != null ? Number(g.rating) : null;
    return '<div class="rev"><b class="rev-n">' + C.num(g.reviewsTotal) + '</b><span>' + C.plural(g.reviewsTotal, 'review') + ' on Google</span>' +
      (r != null ? '<span class="rev-rating" aria-label="Average rating ' + r.toFixed(1) + ' out of 5"><b>' + r.toFixed(1) + '</b><span class="stars" style="--r:' + (r / 5 * 100).toFixed(0) + '%" aria-hidden="true"><span class="stars-row">' + STARS + '</span><span class="stars-row stars-fill">' + STARS + '</span></span></span>' : '') + '</div>';
  }

  // Six months of leads: form leads and, on Front Desk, phone leads side by side (never stacked into one number).
  function trend(t, ent) {
    var phone = ent.phoneLeads && t.some(function (m) { return m.phoneLeads != null; });
    var max = Math.max(1, Math.max.apply(null, t.map(function (m) { return Math.max(m.leads || 0, phone ? (m.phoneLeads || 0) : 0); })));
    var bars = t.map(function (m, i) {
      var cur = i === t.length - 1;
      var bar = function (v, cls) { return '<span class="tbar ' + cls + '" style="--h:' + ((v || 0) / max * 100).toFixed(1) + '%"><b>' + (v || 0) + '</b></span>'; };
      return '<div class="trend-col' + (cur ? ' is-now' : '') + '"><div class="trend-bars">' + bar(m.leads, 'form') + (phone ? bar(m.phoneLeads, 'phone') : '') + '</div><span class="trend-m">' + esc(new Date(m.month + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })) + (cur ? '<span class="sr-only"> (so far)</span>' : '') + '</span></div>';
    }).join('');
    var tableRows = t.map(function (m) { return '<tr><th scope="row">' + esc(C.monthName(m.month)) + '</th><td>' + (m.leads || 0) + '</td>' + (phone ? '<td>' + (m.phoneLeads || 0) + '</td>' : '') + '</tr>'; }).join('');
    return '<div class="trend" aria-hidden="true">' + bars + '</div>' +
      (phone ? '<p class="trend-key" aria-hidden="true"><span class="k-form"><i></i>Form leads</span><span class="k-phone"><i></i>Phone leads</span></p>' : '') +
      '<table class="sr-only"><caption>Leads by month</caption><thead><tr><th scope="col">Month</th><th scope="col">Form leads</th>' + (phone ? '<th scope="col">Phone leads</th>' : '') + '</tr></thead><tbody>' + tableRows + '</tbody></table>';
  }

  function googleState(n, setup) {
    var g = (setup && setup.google) || {}, conn = (n.google && n.google.connected) || {};
    var line = function (label, status, on) {
      var word = on ? 'Connected' : status === 'pending' ? 'Invite sent, waiting for access' : status === 'error' ? 'Access stopped working. Sunstead has been told' : 'Not connected yet';
      return '<li class="' + (on ? 'ok' : 'off') + '"><span class="dot ' + (on ? 'up' : '') + '"></span><span><b>' + esc(label) + '</b><span class="ck-detail">' + esc(word) + '</span></span></li>';
    };
    return '<ul class="conn">' + line('Google Analytics', g.ga4, conn.ga4) + line('Google Business Profile', g.gbp, conn.gbp) + '</ul>' +
      (n.google && n.google.pulledAt ? '<p class="small muted">Google numbers last updated ' + esc(C.when(n.google.pulledAt)) + '. They refresh every day.</p>' : '<p class="small muted">Once access is granted, Google numbers refresh every day.</p>');
  }

  async function show() {
    var el = C.root('analytics'), ent = C.state.ent;
    var top = C.head({ title: 'Analytics', sub: 'This month so far, next to last month. Zero shows as zero, and anything Google hasn\'t shared says so.' });
    if (!el.dataset.ready) el.innerHTML = top + C.skeleton(6);
    var d, setup = null;
    try {
      var both = await Promise.all([C.data('analytics'), C.data('home').catch(function () { return null; })]);
      d = both[0]; setup = both[1] && both[1].setup;
    } catch (e) { el.innerHTML = top + C.failed(e, 'analytics'); return; }
    el.dataset.ready = '1';
    var n = d.numbers;
    el.innerHTML = top +
      C.panel({ id: 'anCompare', title: C.monthName(n.month, true) + ' compared with ' + C.monthName(n.prev, true), body: table(n, ent) }) +
      '<div class="grid-main">' +
        C.panel({ id: 'anTrend', title: 'Leads by month', sub: ent.phoneLeads ? 'Form leads and phone leads, side by side.' : 'Real requests from your website form.', body: trend(d.trend || [], ent) }) +
        '<div class="col">' + C.panel({ id: 'anReviews', title: 'Reviews', body: reviews(n.google || {}) }) +
        C.panel({ id: 'anGoogle', title: 'Google connection', body: googleState(n, setup) }) + '</div>' +
      '</div>';
  }

  window.SSViews.analytics = { show: show };
})();
