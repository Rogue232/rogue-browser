/* App shell: config + theming, sidebar / bottom bar, hash routing with breadcrumbs,
   lazy-loaded views, the Ctrl/Cmd+K command palette, and toasts.
   Loaded after config.js, lib/config-core.js and app.js; exposes window.SSShell. */
(function () {
  'use strict';
  var esc = window.SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var cfg = window.SSConfigCore.resolveConfig(window.SUNSTEAD_CONFIG || {});

  /* ---------------- theme + brand ---------------- */
  function applyBrand() {
    var vars = window.SSConfigCore.themeVars(cfg), root = document.documentElement;
    Object.keys(vars).forEach(function (k) { root.style.setProperty(k, vars[k]); });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', cfg.brand.colors.surface);
    if ($('brandName')) $('brandName').textContent = cfg.brand.shortName;
    if (cfg.brand.logoUrl && $('brandMark')) $('brandMark').innerHTML = '<img src="' + esc(cfg.brand.logoUrl) + '" alt="">';
    if ($('poweredBy')) $('poweredBy').hidden = !cfg.poweredBy;
    document.querySelectorAll('[data-support-email]').forEach(function (a) {
      a.setAttribute('href', 'mailto:' + cfg.supportEmail);
      if (/@/.test(a.textContent)) a.textContent = cfg.supportEmail;
    });
  }

  /* ---------------- views ---------------- */
  var ICONS = {
    home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
    leads: '<path d="M4 5h16v14H4z"/><path d="M4 7l8 6 8-6"/>',
    calls: '<path d="M6.6 3.5h2.6l1.5 4.2-2 1.3a11 11 0 0 0 6.3 6.3l1.3-2 4.2 1.5v2.6a2 2 0 0 1-2.2 2A17 17 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>',
    changes: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    reports: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9.5 17v-3M12.5 17v-6M15.5 17v-4"/>',
    plan: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
    account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    exceptions: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.1"/>',
    previews: '<rect x="3" y="4.5" width="18" height="13" rx="2"/><path d="M3 8.5h18M8 20.5h8M12 17.5v3"/>',
    overview: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
    analytics: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    requests: '<path d="M5 4h14v16l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 9h6M9 13h4"/>',
    messages: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    files: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    money: '<path d="M12 3v18"/><path d="M16.5 7.5c0-1.9-2-3-4.5-3s-4.5 1.2-4.5 3.2c0 4.6 9 2.4 9 7 0 2-2 3.3-4.5 3.3s-4.5-1.2-4.5-3"/>',
    signups: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M18 8v6M15 11h6"/>',
    clients: '<circle cx="8" cy="9" r="3"/><circle cx="16.5" cy="9.5" r="2.5"/><path d="M2.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6M14 14.6c2.6-.4 5.1.9 6 4.4"/>',
    payments: '<rect x="2.5" y="6" width="19" height="13" rx="2"/><path d="M2.5 10.5h19M6.5 15.5h3"/><path d="M15 15.5h3"/>',
    costs: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="M7 15l4-4 3 3 5-6"/>',
    fleet: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/>',
    billing: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
    settings: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    security: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9.5 12l1.8 1.8 3.4-3.6"/>'
  };
  // A page can bring its own sections (the owner view does) by setting window.SS_SHELL before this file:
  // { views: [{ key, label }], bottom: [keys for the phone tab bar], legacy: { oldKey: newKey } }.
  var PAGE = window.SS_SHELL || null;
  var VIEWS = PAGE ? PAGE.views : [
    { key: 'overview', label: 'Overview' },
    { key: 'analytics', label: 'Analytics', script: ['/portal/views/charts.js', '/portal/views/analytics.js'] },
    { key: 'requests', label: 'Requests' },
    { key: 'messages', label: 'Messages' },
    { key: 'files', label: 'Files' },
    { key: 'billing', label: 'Billing' },
    { key: 'settings', label: 'Settings' }
  ].filter(function (v) { return window.SSConfigCore.moduleOn(cfg, v.key); });
  var LEGACY = PAGE ? (PAGE.legacy || {}) : { overview: 'overview', requests: 'requests', plans: 'billing', details: 'settings' };
  // The first section (the one the brand link and an unknown address open). PAGE.home overrides it.
  var HOME = (PAGE && PAGE.home) || 'overview';
  // PAGE.palette === false: no search box and no Ctrl/Cmd+K (the client portal has too few pages to need one).
  var PALETTE = !(PAGE && PAGE.palette === false);
  var current = null, loaded = {}, sub = null, started = false;

  function icon(key) {
    return '<svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[key] || '') + '</svg>';
  }
  function renderNav() {
    var items = VIEWS.map(function (v) {
      return '<a class="nav-item" href="#/' + v.key + '" data-route="' + v.key + '">' + icon(v.key) + '<span class="nav-label">' + esc(v.label) + '</span><span class="nav-badge" data-badge="' + v.key + '" hidden></span></a>';
    }).join('');
    $('sideNav').innerHTML = items;
    // Phones: up to five tabs. With more sections than that, the fifth tab is "More", which opens the menu.
    var tabs = PAGE && PAGE.bottom ? PAGE.bottom.map(viewFor).filter(Boolean) : VIEWS.length > 5 ? VIEWS.slice(0, 4) : VIEWS;
    $('bottomNav').innerHTML = tabs.map(function (v) {
      return '<a class="bottom-item" href="#/' + v.key + '" data-route="' + v.key + '">' + icon(v.key) + '<span>' + esc(v.label) + '</span><span class="nav-badge" data-badge="' + v.key + '" hidden></span></a>';
    }).join('') + (VIEWS.length > 5 ? '<button type="button" class="bottom-item" id="bottomMore" aria-controls="side" aria-expanded="false">' + icon('more') + '<span>More</span><span class="nav-badge" data-badge="more" hidden></span></button>' : '');
    var more = $('bottomMore');
    if (more) more.addEventListener('click', function () { openSide(); more.setAttribute('aria-expanded', 'true'); });
  }
  function inBottomTabs(key) { return !!document.querySelector('#bottomNav [data-route="' + key + '"]'); }
  function viewFor(key) { return VIEWS.filter(function (v) { return v.key === key; })[0] || null; }

  function parseHash() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var key = h.split(/[/?]/)[0];
    if (LEGACY[key] && !viewFor(key)) key = LEGACY[key];
    return viewFor(key) ? key : HOME;
  }

  // An older address (the emails say #/requests/<id>, #/billing and #/files) becomes today's, and
  // keeps what follows it: #/requests/<id> opens that request, not just the list.
  var anchor = null;
  function normalise() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var key = h.split(/[/?]/)[0];
    if (!LEGACY[key] || key === LEGACY[key] || viewFor(key)) return;
    if (key === 'files') anchor = 'filesRoot'; // Files sits at the foot of Account
    history.replaceState(null, '', location.pathname + location.search + '#/' + LEGACY[key] + h.slice(key.length));
  }
  function takeAnchor() { var a = anchor; anchor = null; return a; }

  function loadScripts(list) {
    return list.reduce(function (p, src) {
      return p.then(function () {
        if (loaded[src]) return loaded[src];
        if (window.SS_INLINED && window.SS_INLINED[src]) return Promise.resolve();
        loaded[src] = new Promise(function (resolve, reject) {
          var s = document.createElement('script');
          s.src = src; s.onload = resolve; s.onerror = function () { loaded[src] = null; reject(new Error('load ' + src)); };
          document.body.appendChild(s);
        });
        return loaded[src];
      });
    }, Promise.resolve());
  }

  function renderCrumbs() {
    var v = viewFor(current);
    var homeView = viewFor(HOME), homeLabel = homeView ? homeView.label : 'Overview';
    var parts = PAGE && PAGE.crumbRoot === false ? [] : ['<a href="#/' + HOME + '" data-route="' + HOME + '">' + esc(cfg.brand.shortName) + '</a>'];
    if (v && v.key !== HOME) parts.push(sub ? '<a href="#/' + v.key + '" data-route="' + v.key + '">' + esc(v.label) + '</a>' : '<span aria-current="page">' + esc(v.label) + '</span>');
    else parts.push(sub ? '<a href="#/' + HOME + '" data-route="' + HOME + '">' + esc(homeLabel) + '</a>' : '<span aria-current="page">' + esc(homeLabel) + '</span>');
    if (sub) parts.push('<span aria-current="page">' + esc(sub) + '</span>');
    $('crumbs').innerHTML = parts.join('<span class="crumb-sep" aria-hidden="true">›</span>');
  }

  function show(key, opts) {
    if (!started) return;
    opts = opts || {};
    var changed = key !== current;
    current = key; sub = null;
    document.body.setAttribute('data-section', key);
    document.querySelectorAll('.view').forEach(function (el) { el.hidden = el.getAttribute('data-view') !== key; });
    document.querySelectorAll('#sideNav [data-route], #bottomNav [data-route]').forEach(function (a) {
      if (a.getAttribute('data-route') === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var more = $('bottomMore');
    if (more) { if (inBottomTabs(key)) more.removeAttribute('aria-current'); else more.setAttribute('aria-current', 'page'); }
    var v = viewFor(key);
    document.title = (v ? v.label : 'Overview') + ' · ' + ((PAGE && PAGE.title) || cfg.brand.name);
    renderCrumbs();
    closeSide();
    if (changed && !opts.keepScroll) window.scrollTo(0, 0);
    if (changed && opts.focus !== false) { var m = $('main'); if (m) m.focus({ preventScroll: true }); }
    var run = function () { var mod = window.SSViews && window.SSViews[key]; if (mod && mod.show) mod.show(); };
    if (v && v.script) {
      loadScripts(v.script).then(run).catch(function () {
        var root = document.querySelector('[data-view="' + key + '"]');
        if (root) root.innerHTML = '<section class="card"><div class="notice warn">This section didn\'t load. Check your connection and <a class="link" href="#/' + key + '">try again</a>.</div></section>';
      });
    } else run();
    document.dispatchEvent(new CustomEvent('ss:view', { detail: { view: key } }));
  }

  // A route may carry a sub-path ("fleet/money"): the first part names the view, the rest is the view's own.
  function go(key, opts) {
    var base = String(key || '').split(/[/?]/)[0];
    if (!viewFor(base)) { base = LEGACY[base] && viewFor(LEGACY[base]) ? LEGACY[base] : HOME; key = base; }
    if (location.hash === '#/' + key) { show(base, opts); return; }
    location.hash = '#/' + key;
  }

  /* ---------------- sidebar (collapse on desktop, slide-over on phones) ---------------- */
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function setCollapsed(on) {
    $('shell').classList.toggle('side-collapsed', on);
    $('sideCollapse').setAttribute('aria-expanded', String(!on));
    $('sideCollapse').setAttribute('aria-label', on ? 'Expand the menu' : 'Collapse the menu');
    store('ss.side', on ? 'collapsed' : null);
  }
  function openSide() {
    $('shell').classList.add('side-open'); $('sideScrim').hidden = false;
    $('openSide').setAttribute('aria-expanded', 'true');
    var first = $('sideNav').querySelector('a'); if (first) first.focus();
  }
  function closeSide() {
    if (!$('shell').classList.contains('side-open')) return;
    $('shell').classList.remove('side-open'); $('sideScrim').hidden = true;
    $('openSide').setAttribute('aria-expanded', 'false');
    if ($('bottomMore')) $('bottomMore').setAttribute('aria-expanded', 'false');
    // focus never stays on a link inside the closed drawer
    if ($('sideNav').contains(document.activeElement) && $('openSide').offsetParent) $('openSide').focus();
  }

  /* ---------------- toasts ---------------- */
  function toast(text, kind) {
    var el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = text;
    el.title = 'Tap to dismiss';
    $('toasts').appendChild(el);
    var gone = false;
    function dismiss() { if (gone) return; gone = true; el.classList.add('out'); setTimeout(function () { el.remove(); }, 300); }
    el.addEventListener('click', dismiss);
    setTimeout(dismiss, kind === 'warn' ? 7000 : 3600); // problems stay up long enough to read
  }

  /* ---------------- badges ---------------- */
  var badgeCounts = {};
  function setBadge(key, count) {
    document.querySelectorAll('[data-badge="' + key + '"]').forEach(function (b) {
      b.hidden = !count; b.textContent = count > 99 ? '99+' : String(count || '');
      b.setAttribute('aria-label', count + ' new');
    });
  }
  function badge(key, count) {
    badgeCounts[key] = count || 0;
    setBadge(key, count);
    // Sections that sit under "More" on phones add their counts to the More tab.
    if ($('bottomMore')) {
      var hidden = 0;
      Object.keys(badgeCounts).forEach(function (k) { if (!inBottomTabs(k)) hidden += badgeCounts[k]; });
      setBadge('more', hidden);
    }
  }

  /* ---------------- command palette ---------------- */
  var providers = [], results = [], active = 0, lastFocus = null;
  function addProvider(fn) { providers.push(fn); }
  addProvider(function () {
    return VIEWS.map(function (v) { return { group: 'Pages', label: v.label, hint: 'Go to', run: function () { go(v.key); } }; });
  });
  function matches(item, q) {
    if (!q) return true;
    var hay = (item.label + ' ' + (item.keywords || '') + ' ' + item.group).toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
  }
  function renderPalette() {
    var q = $('paletteInput').value.trim();
    var all = [];
    providers.forEach(function (p) { try { all = all.concat(p() || []); } catch (e) {} });
    results = all.filter(function (i) { return matches(i, q); }).slice(0, 40);
    if (active >= results.length) active = 0;
    var group = null;
    $('paletteList').innerHTML = results.length ? results.map(function (r, i) {
      var head = r.group !== group ? '<li class="palette-group" role="presentation">' + esc(r.group) + '</li>' : '';
      group = r.group;
      return head + '<li class="palette-item' + (i === active ? ' on' : '') + '" role="option" id="pal-' + i + '" data-pal="' + i + '" aria-selected="' + (i === active) + '"><span>' + esc(r.label) + '</span>' + (r.hint ? '<span class="palette-hint">' + esc(r.hint) + '</span>' : '') + '</li>';
    }).join('') : '<li class="palette-empty" role="presentation">Nothing matches “' + esc(q) + '”. Try a page name, a request title, or “billing”.</li>';
    $('paletteInput').setAttribute('aria-activedescendant', results.length ? 'pal-' + active : '');
    var on = $('pal-' + active); if (on) on.scrollIntoView({ block: 'nearest' });
  }
  function openPalette() {
    lastFocus = document.activeElement;
    $('palette').hidden = false; $('paletteInput').value = ''; active = 0;
    renderPalette(); $('paletteInput').focus();
  }
  function closePalette() {
    if ($('palette').hidden) return;
    $('palette').hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function runResult(i) {
    var r = results[i]; if (!r) return;
    closePalette(); r.run();
  }

  /* ---------------- events ---------------- */
  function wire() {
    window.addEventListener('hashchange', function () { normalise(); show(parseHash()); });
    $('sideCollapse').addEventListener('click', function () { setCollapsed(!$('shell').classList.contains('side-collapsed')); });
    $('openSide').addEventListener('click', openSide);
    $('sideClose').addEventListener('click', closeSide);
    $('sideScrim').addEventListener('click', closeSide);
    if ($('brandLink')) $('brandLink').setAttribute('href', '#/' + HOME);
    if (!PALETTE) {
      if ($('openPalette')) $('openPalette').hidden = true;
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSide(); });
      return;
    }
    $('openPalette').addEventListener('click', openPalette);
    $('paletteClose').addEventListener('click', closePalette);
    $('palette').addEventListener('click', function (e) {
      if (e.target === $('palette')) { closePalette(); return; }
      var it = e.target.closest('[data-pal]'); if (it) runResult(Number(it.getAttribute('data-pal')));
    });
    $('paletteInput').addEventListener('input', function () { active = 0; renderPalette(); });
    $('paletteInput').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(results.length - 1, active + 1); renderPalette(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); renderPalette(); }
      else if (e.key === 'Enter') { e.preventDefault(); runResult(active); }
      else if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); $('paletteClose').focus(); }
    });
    $('paletteClose').addEventListener('keydown', function (e) {
      if (e.key === 'Tab') { e.preventDefault(); $('paletteInput').focus(); }
    });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if ($('palette').hidden) openPalette(); else closePalette(); return; }
      if (e.key === 'Escape') { if (!$('palette').hidden) closePalette(); else closeSide(); }
    });
    var mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
    $('paletteKey').textContent = mac ? '⌘K' : 'Ctrl K';
  }

  function start() {
    if (started) return;
    started = true;
    renderNav();
    if (read('ss.side') === 'collapsed') setCollapsed(true);
    normalise();
    show(parseHash(), { focus: false });
  }

  applyBrand();
  wire();

  window.SSShell = {
    config: cfg, start: start, go: go, toast: toast, badge: badge, addProvider: addProvider,
    setSub: function (text) { sub = text || null; renderCrumbs(); },
    current: function () { return current; }, has: function (key) { return !!viewFor(key); },
    takeAnchor: takeAnchor,
    // Drop sections before start() (the client portal shows only what the plan includes).
    keep: function (fn) { if (started) return; for (var i = VIEWS.length - 1; i >= 0; i--) if (!fn(VIEWS[i])) VIEWS.splice(i, 1); }
  };
})();
