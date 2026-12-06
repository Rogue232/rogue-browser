/* Overview: stat tiles with sparklines and period deltas, rules-based insights,
   the activity timeline, and live website health on the website card.
   All numbers come from Supabase through Row Level Security (see data.js). */
(function () {
  'use strict';
  var SS = window.SS, D = window.SSDash, $ = function (id) { return document.getElementById(id); };
  var esc = SS.esc;
  var ready = false, histReady = false, renderToken = 0;

  var INSIGHT_ICONS = {
    'trend-up': '<path d="M4 17l6-6 4 4 6-7"/><path d="M14 8h6v6"/>',
    'trend-down': '<path d="M4 7l6 6 4-4 6 7"/><path d="M14 16h6v-6"/>',
    calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    page: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    plug: '<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>'
  };
  function svgIcon(name) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (INSIGHT_ICONS[name] || INSIGHT_ICONS.star) + '</svg>';
  }
  function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
  function chip(d, invert) {
    var cls = d.dir === 'flat' ? 'flat' : (d.dir === 'up') !== !!invert ? 'up' : 'down';
    return '<span class="chip ' + cls + '" title="Compared with the previous 30 days">' + esc(d.label) + '</span>';
  }
  function spark(values, label) {
    var path = D.sparkPath(values, 120, 34, 2);
    return '<svg class="spark" viewBox="0 0 120 34" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '"><path d="' + path + '"/></svg>';
  }
  function tile(label, value, delta, values, info) {
    return '<div class="tile"><div class="tile-head"><span class="tile-label">' + esc(label) + (info ? ' <span class="info" tabindex="0" role="note" aria-label="' + esc(info) + '" title="' + esc(info) + '">i</span>' : '') + '</span>' + chip(delta) + '</div>' +
      '<b class="tile-value">' + fmtNum(value) + '</b>' + spark(values, label + ' over the last 30 days') +
      '<span class="tile-sub">Last 30 days</span></div>';
  }
  function skeletonTiles() {
    return Array.from({ length: 4 }, function () { return '<div class="tile"><div class="skeleton" style="width:50%"></div><div class="skeleton" style="height:28px;width:40%"></div><div class="skeleton" style="height:34px"></div></div>'; }).join('');
  }

  /* ---------------- tiles ---------------- */
  function renderTiles(site, rows) {
    var el = $('ovTiles');
    var reqs = (window.SSApp.state.history || []);
    var today = window.SSData.today(site);
    var days = D.dayList(today, 30), prevDays = D.dayList(D.addDays(today, -30), 30);
    var doneSeries = D.completedByDay(reqs, days), donePrev = D.completedByDay(reqs, prevDays);
    var doneNow = doneSeries.reduce(function (a, b) { return a + b; }, 0), doneBefore = donePrev.reduce(function (a, b) { return a + b; }, 0);
    var doneTile = tile('Requests completed', doneNow, D.delta(doneNow, doneBefore), doneSeries);
    if (!site) {
      el.innerHTML = '<div class="tile tile-wide"><div><span class="tile-label">Website analytics</span><b class="tile-cta">See your visitors, top pages and call clicks</b><p class="small muted">Free with your plan, and private by design: no cookies, nothing personal stored.</p></div>' +
        '<a class="btn btn-sm" href="#/analytics" data-route="analytics">Set it up</a></div>' + doneTile;
      el.classList.add('tiles-setup');
      return;
    }
    el.classList.remove('tiles-setup');
    var c = D.compare(rows, 30, today);
    el.innerHTML =
      tile('Visitors', c.cur.visitors, c.deltas.visitors, D.series(rows, c.days, 'visitors'), 'Unique visitors per day, added up. Someone who visits on three different days counts three times — we never keep anything that could follow a person across days.') +
      tile('Page views', c.cur.pageviews, c.deltas.pageviews, D.series(rows, c.days, 'pageviews')) +
      tile('Call & quote clicks', c.cur.cta_clicks, c.deltas.cta_clicks, D.series(rows, c.days, 'cta_clicks'), 'Taps on your phone number and email links, plus any button marked as a quote or booking button.') +
      doneTile;
  }

  /* ---------------- insights ---------------- */
  var lastInsights = [];
  function renderInsights(site, rows) {
    var el = $('ovInsights');
    var list = D.insights({ rows: rows, endDay: window.SSData.today(site), requests: window.SSApp.state.history || [], hasSite: !!site }, 4);
    lastInsights = list;
    el.innerHTML = '<div class="card-head"><div><span class="eyebrow">Insights</span><h2 id="insTitle" style="margin-top:6px">What your numbers say</h2></div></div>' +
      (list.length ? '<ul class="insights">' + list.map(function (i, n) {
        return '<li class="insight ' + esc(i.tone) + '"><span class="insight-ic">' + svgIcon(i.icon) + '</span><div class="insight-body"><b>' + esc(i.title) + '</b><p class="small muted">' + esc(i.detail) + '</p>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-insight="' + n + '">' + esc(i.action.label) + '</button></div>' +
          (i.metric ? '<span class="insight-metric">' + esc(i.metric) + '</span>' : '') + '</li>';
      }).join('') + '</ul>'
        : '<div class="empty">Nothing stands out yet. Insights appear here as your site builds up a few weeks of visits.</div>');
  }

  /* ---------------- activity timeline ---------------- */
  var ACT = {
    request_submitted: ['Request sent', 'requests'], request_status: ['Request updated', 'requests'],
    request_approved: ['Preview approved', 'requests'], comment: ['Note from Sunstead', 'requests'],
    message: ['Message', 'messages'], file_shared: ['New file', 'files'],
    analytics_on: ['Analytics', 'analytics'], account: ['Account', 'settings']
  };
  // Request events link straight to that request's page.
  function hrefFor(it, meta) { return meta[1] === 'requests' && it.ref ? 'requests/' + it.ref : meta[1]; }
  var showAll = false;
  function renderActivity(log) {
    var el = $('ovActivity'), state = window.SSApp.state;
    var logged = {};
    (log || []).forEach(function (a) { if (a.kind === 'request_submitted' && a.ref) logged[a.ref] = true; });
    var items = (log || []).map(function (a) { return { kind: a.kind, title: a.title, at: a.created_at, ref: /^[0-9a-f-]{36}$/i.test(a.ref || '') ? a.ref : null }; });
    (state.history || []).forEach(function (q) { if (!logged[q.id]) items.push({ kind: 'request_submitted', title: q.title, at: q.created_at, ref: q.id }); });
    if (state.profile && state.profile.created_at) items.push({ kind: 'account', title: 'Account created', at: state.profile.created_at });
    items.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
    var shown = showAll ? items.slice(0, 30) : items.slice(0, 6);
    el.innerHTML = '<div class="card-head"><div><span class="eyebrow">Activity</span><h2 id="actTitle" style="margin-top:6px">What’s happened</h2></div></div>' +
      (shown.length ? '<ol class="timeline">' + shown.map(function (it) {
        var meta = ACT[it.kind] || ['Update', 'overview'];
        return '<li><span class="tl-dot ' + esc(it.kind) + '" aria-hidden="true"></span><div><a class="tl-title" href="#/' + esc(hrefFor(it, meta)) + '">' + esc(it.title) + '</a><span class="tl-meta">' + esc(meta[0]) + ' · ' + esc(SS.fmtDate(it.at)) + '</span></div></li>';
      }).join('') + '</ol>' + (items.length > 6 ? '<button type="button" class="link-btn" data-act-toggle>' + (showAll ? 'Show less' : 'Show all activity') + '</button>' : '')
        : '<div class="empty">Your requests and updates will show up here.</div>');
  }

  /* ---------------- monthly report ----------------
     Every plan: last month's health summary + what we fixed. Managed unlocks the numbers
     block (visitors, page views, customer actions). Locked, not hidden, on other plans. */
  function renderReport(daily, checks) {
    var el = $('ovReport'); if (!el || !window.SSPlanCore) { if (el) el.hidden = true; return; }
    var P = window.SSPlanCore, prof = window.SSApp.state.profile;
    if (!prof || !prof.plan) { el.hidden = true; return; }
    el.hidden = false;
    var w = P.lastMonth(new Date());
    var inWin = function (dayStr) { return dayStr >= w.start && dayStr < w.end; };
    var hc = (checks || []).filter(function (c) { return inWin(String(c.checked_at || '').slice(0, 10)); });
    var upPct = hc.length ? Math.round((hc.filter(function (c) { return c.ok; }).length / hc.length) * 1000) / 10 : null;
    var done = ((window.SSApp.state.history || []).filter(function (q) { return q.status === 'done' && inWin(String(q.updated_at || '').slice(0, 10)); }));
    var stat = function (label, value) { return '<div class="hstat"><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>'; };
    var html = '<div class="card-head"><div><span class="eyebrow">Monthly report</span><h2 id="repTitle" style="margin-top:6px">Your ' + esc(w.label) + ' report</h2>' +
      '<p class="muted small" style="margin-top:6px">Your short report for last month — health, and what we fixed.</p></div></div>' +
      '<div class="hstats">' +
      stat('Site uptime', upPct == null ? 'No checks yet' : upPct + '%') +
      stat('Health checks run', String(hc.length)) +
      stat('Changes completed', String(done.length)) +
      '</div>';
    if (P.hasFeature(prof, 'monthly_report')) {
      var vis = 0, views = 0, actions = 0;
      (daily || []).forEach(function (r) {
        if (!inWin(r.day)) return;
        vis += Number(r.visitors || 0); views += Number(r.pageviews || 0);
        var evs = r.events || {}; Object.keys(evs).forEach(function (k) { actions += Number(evs[k] || 0); });
      });
      html += '<div class="hstats" style="margin-top:10px">' +
        stat('Visitors', String(vis)) + stat('Page views', String(views)) + stat('Calls, emails & form actions', String(actions)) +
        '</div>' +
        (done.length ? '<p class="small" style="margin-top:10px"><b>What we fixed:</b> ' + done.slice(0, 5).map(function (q) { return esc(q.title); }).join(' · ') + '</p>' : '');
    } else {
      html += '<p class="small muted" style="margin-top:10px">On <b>Managed</b>, this report also includes your visitors, page views and customer actions — plus a quarterly refresh of a site section, done for you. <button type="button" class="link-btn" data-open-picker="upgrade">See Managed</button></p>';
    }
    el.innerHTML = html;
  }

  /* ---------------- website health (fills #siteHealth on the website card) ---------------- */
  var lastChecks = null;
  function daysLeft(iso) {
    if (!iso) return null;
    return Math.floor((new Date(iso).getTime() - Date.now()) / 86400000);
  }
  function renderHealth(checks) {
    lastChecks = checks;
    var el = $('siteHealth'); if (!el) return;
    if (!checks || !checks.length) {
      el.innerHTML = '<div class="health-row"><span class="dot unknown" aria-hidden="true"></span><span>No health check yet.</span><button type="button" class="btn btn-ghost btn-sm" data-health-check>Check now</button></div>';
      return;
    }
    var last = checks[0];
    var up = checks.filter(function (c) { return c.ok; }).length;
    var uptime = Math.round((up / checks.length) * 1000) / 10;
    var ssl = daysLeft(last.ssl_expires_at), dom = daysLeft(last.domain_expires_at);
    var cell = function (label, value, warn) { return '<div class="hstat' + (warn ? ' warn' : '') + '"><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>'; };
    el.innerHTML = '<div class="health-row"><span class="dot ' + (last.ok ? 'up' : 'down') + '" aria-hidden="true"></span><span><b>' + (last.ok ? 'Your site is up' : 'Your site didn’t respond') + '</b>' +
      (last.ok && last.response_ms != null ? ' · loaded in ' + (last.response_ms / 1000).toFixed(1) + 's' : last.error ? ' · ' + esc(last.error) : '') +
      ' <span class="muted small">(checked ' + esc(SS.fmtDate(last.checked_at)) + ')</span></span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-health-check>Check now</button></div>' +
      '<div class="hstats">' + cell('Uptime, 30 days', uptime + '%', uptime < 99) +
      cell('Security certificate', ssl == null ? 'Unknown' : ssl < 0 ? 'Expired' : ssl + ' days left', ssl != null && ssl < 21) +
      cell('Domain renewal', dom == null ? 'Unknown' : dom < 0 ? 'Expired' : dom + ' days left', dom != null && dom < 45) + '</div>';
  }
  async function runCheck(btn) {
    btn.disabled = true; var old = btn.textContent; btn.textContent = 'Checking…';
    var r = await SS.api('health-check', {});
    btn.disabled = false; btn.textContent = old;
    if (!r.ok) { window.SSShell.toast((r.data && r.data.error) || 'The check didn’t run. Please try again in a few minutes.', 'warn'); return; }
    window.SSData.reset('health');
    renderHealth(await window.SSData.health());
    window.SSShell.toast(r.data.check.ok ? 'Your site is up.' : 'Your site didn’t respond — we’ve recorded it.', r.data.check.ok ? 'ok' : 'warn');
  }

  /* ---------------- load ---------------- */
  async function render() {
    if (!ready) return;
    var token = ++renderToken;
    if (!$('ovTiles').innerHTML) $('ovTiles').innerHTML = skeletonTiles();
    var site = null, rows = [], log = [], checks = [];
    try {
      var res = await Promise.all([window.SSData.site(), window.SSData.daily(), window.SSData.activity(), window.SSData.health()]);
      site = res[0]; rows = res[1]; log = res[2]; checks = res[3];
    } catch (e) {
      if (token !== renderToken) return;
      $('ovTiles').innerHTML = '<div class="notice warn">Your website numbers didn’t load. Refresh the page to try again.</div>';
      return;
    }
    if (token !== renderToken) return;
    renderTiles(site, rows);
    renderReport(rows, checks);
    renderInsights(site, rows);
    renderActivity(log);
    renderHealth(checks);
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    var ins = t.closest('[data-insight]');
    if (ins) {
      var i = lastInsights[Number(ins.getAttribute('data-insight'))];
      if (!i) return;
      if (i.action.route) window.SSShell.go(i.action.route);
      else window.SSApp.openRequest(i.action.type, i.action.prefill);
      return;
    }
    var hc = t.closest('[data-health-check]'); if (hc) { runCheck(hc); return; }
    if (t.closest('[data-act-toggle]')) { showAll = !showAll; window.SSData.activity().then(renderActivity); }
  });
  document.addEventListener('ss:ready', function () { ready = true; render(); });
  document.addEventListener('ss:history', function () { histReady = true; render(); });
  document.addEventListener('ss:site-rendered', function () { if (lastChecks) renderHealth(lastChecks); });

  window.SSViews = window.SSViews || {};
  window.SSViews.overview = { show: function () { if (ready && histReady) render(); } };
})();
