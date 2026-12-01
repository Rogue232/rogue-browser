/* Analytics view: the client's own website statistics, from analytics_daily through Row Level
   Security. Loaded on first open (see shell.js). Exposes window.SSViews.analytics. */
(function () {
  'use strict';
  var SS = window.SS, D = window.SSDash, C = window.SSCharts, $ = function (id) { return document.getElementById(id); };
  var esc = SS.esc, fmt = C.fmt;
  var RANGES = [7, 30, 90];
  var range = 30;
  try { var saved = Number(localStorage.getItem('ss.range')); if (RANGES.indexOf(saved) !== -1) range = saved; } catch (e) {}
  var site = null, rows = [], settingsOpen = false, renderToken = 0;

  var US_ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'];

  // The signed-in user owns the business they're looking at (staff logins arrive with team access). The server enforces roles regardless.
  function isOwner() { return window.SSData.businessId() === profile().id; }
  // Friendly names for the built-in events; custom data-ss-event names are shown as "Name clicks".
  var EVENT_NAMES = { call: 'Phone taps', email: 'Email taps', text: 'Text taps', quote: 'Quote clicks', booking: 'Booking clicks' };
  function eventLabel(name) {
    if (EVENT_NAMES[name]) return EVENT_NAMES[name];
    var words = String(name).replace(/[_-]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1) + ' clicks';
  }
  function profile() { return window.SSApp.state.profile; }

  function kpi(label, value, d, suffix) {
    var cls = d.dir === 'flat' ? 'flat' : d.dir;
    return '<div class="kpi"><span class="tile-label">' + esc(label) + '</span><b>' + esc(value) + (suffix || '') + '</b><span class="chip ' + cls + '">' + esc(d.label) + '</span></div>';
  }

  /* ---------------- not set up yet ---------------- */
  function renderSetup() {
    var p = profile(), active = window.SSApp.isActive(p), hasDomain = !!window.SSApp.siteHref(p.domain);
    var action;
    if (!active) action = '<button class="btn" type="button" data-open-picker="free">Activate your plan</button><span class="small muted">Website analytics is included with every plan.</span>';
    else if (!hasDomain) action = '<a class="btn" href="#/settings" data-route="settings">Add your website address</a><span class="small muted">We need your domain to set up tracking.</span>';
    else action = '<button class="btn" type="button" id="anEnable">Turn on website analytics</button>';
    $('analyticsRoot').innerHTML = '<section class="card an-setup">' +
      '<span class="eyebrow">Website analytics</span><h1 style="margin-top:8px">See how your website is doing</h1>' +
      '<p class="muted" style="margin-top:10px;max-width:60ch">Visitors, your most popular pages, where people find you, and how many tap to call or ask for a quote — all in one place, updated every hour.</p>' +
      '<ul class="an-points"><li><b>Private by design.</b> No cookies, no tracking across other websites, and nothing that identifies a person is ever stored.</li>' +
      '<li><b>Nothing to install on sites we manage.</b> We add one line to your site for you.</li>' +
      '<li><b>Light.</b> About 2&nbsp;KB, loaded after your page, so it never slows your site down.</li></ul>' +
      '<div class="actions" style="margin-top:18px">' + action + '</div><div class="notice warn" id="anErr" role="alert" hidden></div></section>';
  }
  async function enable(btn) {
    btn.disabled = true; btn.textContent = 'Turning it on…';
    var r = await SS.api('analytics-site', { action: 'create' });
    if (!r.ok) {
      btn.disabled = false; btn.textContent = 'Turn on website analytics';
      if (r.data && r.data.code === 'plan_required') { SS.planPicker(profile(), r.data.error); return; }
      var e = $('anErr'); e.textContent = (r.data && r.data.error) || 'That didn’t work just now. Please try again in a moment.'; e.hidden = false;
      return;
    }
    window.SSData.reset();
    settingsOpen = true;
    window.SSShell.toast('Website analytics is on. Numbers appear within an hour of your first visit.', 'ok');
    show();
  }

  /* ---------------- tracking settings ---------------- */
  function settingsCard(s, forceOpen) {
    var owner = isOwner();
    var zones = US_ZONES.indexOf(s.timezone) === -1 ? [s.timezone].concat(US_ZONES) : US_ZONES;
    var snippet = '<script async src="' + location.origin + '/ss.js" data-site="' + s.site_key + '"></script>';
    return '<details class="card an-settings"' + (settingsOpen || forceOpen ? ' open' : '') + ' id="anSettings"><summary><span class="eyebrow">Tracking setup</span><b>Install code and settings</b></summary>' +
      '<div class="an-settings-body">' +
      '<p class="small muted">On sites Sunstead manages, this is already installed for you. If you manage your own site, paste this line just before <code>&lt;/head&gt;</code> on every page:</p>' +
      '<div class="code-row"><code id="anSnippet">' + esc(snippet) + '</code><button type="button" class="btn btn-ghost btn-sm" data-copy-snippet>Copy</button></div>' +
      '<p class="small muted" style="margin-top:12px">Taps on phone numbers and email links count automatically. To count a quote or booking button, add <code>data-ss-event="quote"</code> (or <code>"booking"</code>) to it.</p>' +
      '<form class="form" id="anForm" novalidate style="margin-top:16px">' +
      '<div class="row two"><div class="field"><label for="anOrigins">Websites allowed to send data <span class="muted">(one per line)</span></label><textarea id="anOrigins" rows="3"' + (owner ? '' : ' disabled') + '>' + esc((s.allowed_origins || []).join('\n')) + '</textarea><span class="hint">Like https://yourbusiness.com. Data from any other address is refused.</span></div>' +
      '<div class="field"><label for="anPatterns">Service pages <span class="muted">(one per line)</span></label><textarea id="anPatterns" rows="3"' + (owner ? '' : ' disabled') + '>' + esc((s.service_patterns || []).join('\n')) + '</textarea><span class="hint">Used for the “viewed a service page” step, like /services or /menu.</span></div></div>' +
      '<div class="field" style="max-width:360px"><label for="anTz">Your timezone</label><select id="anTz"' + (owner ? '' : ' disabled') + '>' + zones.map(function (z) { return '<option' + (z === s.timezone ? ' selected' : '') + '>' + esc(z) + '</option>'; }).join('') + '</select><span class="hint">Days and busiest hours are counted in this timezone.</span></div>' +
      '<div class="notice" id="anMsg" role="status" hidden></div>' +
      (owner ? '<div class="actions"><button class="btn btn-sm" type="submit" id="anSave">Save settings</button></div>' : '') +
      '</form></div></details>';
  }
  async function saveSettings(e) {
    e.preventDefault();
    var msg = $('anMsg'), btn = $('anSave');
    var lines = function (id) { return $(id).value.split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean); };
    btn.disabled = true;
    var r = await SS.api('analytics-site', { action: 'update', allowed_origins: lines('anOrigins'), service_patterns: lines('anPatterns'), timezone: $('anTz').value });
    btn.disabled = false;
    msg.hidden = false;
    if (!r.ok) { msg.className = 'notice warn'; msg.textContent = (r.data && r.data.error) || 'That didn’t save. Please try again.'; return; }
    msg.className = 'notice ok'; msg.textContent = 'Saved. Changes to service pages and timezone apply from the next hourly update.';
    window.SSData.reset('site');
    site = await window.SSData.site();
  }

  /* ---------------- dashboard ---------------- */
  function rangeSwitch() {
    return '<div class="seg" role="radiogroup" aria-label="Date range">' + RANGES.map(function (r) {
      return '<button type="button" role="radio" aria-checked="' + (r === range) + '" data-range="' + r + '">' + r + ' days</button>';
    }).join('') + '</div>';
  }

  function renderDash() {
    var today = window.SSData.today(site);
    var c = D.compare(rows, range, today), cur = c.cur;
    var hasAny = rows.some(function (r) { return r.pageviews > 0; });
    window.SSShell.setSub('Last ' + range + ' days');
    var head = '<section class="card an-head"><div><span class="eyebrow">Website analytics</span><h1 style="margin-top:6px">' + esc(site.domain || 'Your website') + '</h1>' +
      '<p class="small muted" style="margin-top:6px">Compared with the ' + range + ' days before. Updated every hour.</p></div>' + rangeSwitch() + '</section>';
    if (!hasAny) {
      $('analyticsRoot').innerHTML = head + '<section class="card"><div class="empty"><b>Waiting for your first visit.</b><br>Analytics is on. Numbers show up here within about an hour of the first visit to ' + esc(site.domain || 'your site') + '. If your site is new to us, we’re adding the tracking line for you.</div></section>' + settingsCard(site, true);
      return;
    }
    var conv = Math.round(cur.conversion * 1000) / 10;
    var kpis = '<section class="kpis" aria-label="Key numbers">' +
      kpi('Visitors', fmt(cur.visitors), c.deltas.visitors) +
      kpi('Page views', fmt(cur.pageviews), c.deltas.pageviews) +
      kpi('Visits', fmt(cur.sessions), c.deltas.sessions) +
      kpi('Call & quote clicks', fmt(cur.cta_clicks), c.deltas.cta_clicks) +
      kpi('Visitors who called or asked', conv, c.deltas.conversion, '%') + '</section>';
    var visitors = C.area({ values: D.series(rows, c.days, 'visitors'), previous: D.series(rows, c.prevDays, 'visitors'), days: c.days, label: 'Visitors per day', unit: 'visitors' });
    var pages = D.topN(cur.paths, 10);
    var pagesTable = pages.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">Page</th><th scope="col" class="num">Views</th><th scope="col" class="num">Calls &amp; quotes</th></tr></thead><tbody>' +
      pages.map(function (p) { return '<tr><td class="path">' + esc(p[0]) + '</td><td class="num">' + fmt(p[1]) + '</td><td class="num">' + fmt(cur.path_ctas[p[0]] || 0) + '</td></tr>'; }).join('') + '</tbody></table></div>'
      : '<div class="empty">No page views in this range.</div>';
    var refs = D.topN(cur.referrers, 8).filter(function (r) { return r[0] !== '(direct)'; });
    var refList = refs.length ? '<ol class="rank">' + refs.map(function (r) { return '<li><span>' + esc(r[0]) + '</span><b>' + fmt(r[1]) + '</b></li>'; }).join('') + '</ol>'
      : '<div class="empty">No other websites sent visitors in this range — people typed your address or used a bookmark.</div>';
    var evs = D.topN(cur.events, 6);
    var evList = evs.length ? '<ol class="rank">' + evs.map(function (r) { return '<li><span>' + esc(eventLabel(r[0])) + '</span><b>' + fmt(r[1]) + '</b></li>'; }).join('') + '</ol>'
      : '<div class="empty">No call or quote clicks in this range.</div>';

    $('analyticsRoot').innerHTML = head + kpis +
      '<section class="card"><div class="card-head"><div><h2>Visitors</h2><p class="small muted">Dashed line: the previous ' + range + ' days.</p></div></div>' + visitors.html + '</section>' +
      '<div class="grid-2 even">' +
        '<section class="card"><h2>Page views per day</h2>' + C.bars({ values: D.series(rows, c.days, 'pageviews'), days: c.days, label: 'Page views per day', unit: 'page views' }) + '</section>' +
        '<section class="card"><h2>Where visitors come from</h2>' + C.donut(D.sourceSplit(cur.referrers), 'Traffic sources') + '</section>' +
      '</div>' +
      '<section class="card"><div class="card-head"><div><h2>Top pages</h2><p class="small muted">Views and the call or quote clicks made on each page.</p></div></div>' + pagesTable + '</section>' +
      '<div class="grid-2 even">' +
        '<section class="card"><h2>Websites sending visitors</h2>' + refList + '</section>' +
        '<section class="card"><h2>Devices</h2>' + C.stack(D.deviceSplit(cur.devices), 'Devices visitors used') + '<h3 style="margin-top:20px">Clicks by type</h3>' + evList + '</section>' +
      '</div>' +
      '<div class="grid-2 even">' +
        '<section class="card"><h2>From visit to customer</h2><p class="small muted" style="margin-bottom:12px">Out of everyone who visited in this range.</p>' + C.funnel(D.funnel(cur)) + '</section>' +
        '<section class="card"><h2>Busiest days and times</h2><p class="small muted" style="margin-bottom:12px">Page views by hour, in ' + esc(site.timezone) + '.</p>' + C.heat(cur.grid) + '</section>' +
      '</div>' + settingsCard(site);
    visitors.attach($('analyticsRoot'));
  }

  async function show() {
    var token = ++renderToken;
    try {
      site = await window.SSData.site();
      rows = await window.SSData.daily();
    } catch (e) {
      if (token !== renderToken) return;
      $('analyticsRoot').innerHTML = '<section class="card"><div class="notice warn">Your analytics didn’t load. Refresh the page to try again.</div></section>';
      return;
    }
    if (token !== renderToken) return;
    if (!site) renderSetup(); else renderDash();
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest('#analyticsRoot')) return;
    var r = t.closest('[data-range]');
    if (r) { range = Number(r.getAttribute('data-range')); try { localStorage.setItem('ss.range', String(range)); } catch (x) {} renderDash(); var b = document.querySelector('[data-range="' + range + '"]'); if (b) b.focus(); return; }
    if (t.closest('#anEnable')) { enable(t.closest('#anEnable')); return; }
    if (t.closest('[data-copy-snippet]')) {
      var text = $('anSnippet').textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { window.SSShell.toast('Install code copied.', 'ok'); }).catch(function () { window.SSShell.toast('Couldn’t copy — select the code and copy it by hand.', 'warn'); });
      else window.SSShell.toast('Select the code and copy it by hand.', 'warn');
    }
  });
  document.addEventListener('keydown', function (e) {
    var r = e.target.closest && e.target.closest('[data-range]');
    if (!r || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    var i = RANGES.indexOf(range) + (e.key === 'ArrowRight' ? 1 : -1);
    range = RANGES[(i + RANGES.length) % RANGES.length];
    renderDash();
    var b = document.querySelector('[data-range="' + range + '"]'); if (b) b.focus();
  });
  document.addEventListener('submit', function (e) { if (e.target.id === 'anForm') saveSettings(e); });
  document.addEventListener('toggle', function (e) { if (e.target.id === 'anSettings') settingsOpen = e.target.open; }, true);

  window.SSViews = window.SSViews || {};
  window.SSViews.analytics = { show: show };
})();
