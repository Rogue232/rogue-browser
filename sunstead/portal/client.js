/* Client portal core: sign-in, which business is shown, which sections the plan includes, the
   portal-data reads, and the small UI kit every view uses (window.SSC). Loaded after app.js and
   shell.js, before the views.

   What a client sees is decided by their plan (portal/lib/plan-core.js entitlements), and the server
   applies the same rule: portal-data never sends a locked view's data. Hiding a section here is for a
   clean page, not for security.

   An admin may open dashboard.html?as=<business id> to see exactly what that client sees. That mode is
   read-only: every button that would change something is left out, and a banner says whose view it is. */
(function () {
  'use strict';
  var SS = window.SS, P = window.SSPlanCore, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  var state = { session: null, me: null, profile: null, ent: null, viewAs: null, readOnly: false, history: null, cache: {}, security: null };

  /* ---------------- small helpers ---------------- */
  function isActive(p) { return P.isActive(p); }
  function siteHref(domain) {
    if (!domain || /^none/i.test(domain)) return null;
    return /^https?:\/\//i.test(domain) ? domain : 'https://' + String(domain).replace(/^\/+/, '');
  }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v.toLocaleString('en-US') : null; }
  function monthName(m, short) { return P.monthName(m, short ? { month: 'long', year: undefined } : undefined); }
  function when(iso, opts) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.toLocaleString('en-US', Object.assign({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }, opts || {}));
  }
  function day(iso) { return iso ? new Date(String(iso).length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }
  // "2 hours ago", "Yesterday", "Dec 3"
  function ago(iso) {
    if (!iso) return '';
    var t = new Date(iso).getTime(), s = (Date.now() - t) / 1000;
    if (s < 60) return 'Just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) { var h = Math.floor(s / 3600); return h + ' hour' + (h === 1 ? '' : 's') + ' ago'; }
    if (s < 172800) return 'Yesterday';
    if (s < 6 * 86400) return new Date(t).toLocaleDateString('en-US', { weekday: 'long' });
    return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  function duration(s) {
    s = Math.max(0, Math.round(Number(s) || 0));
    var m = Math.floor(s / 60), r = s % 60;
    return m ? m + ' min ' + (r < 10 ? '0' : '') + r + ' s' : r + ' s';
  }
  function phone(n) {
    var d = String(n || '').replace(/\D/g, '');
    if (d.length === 11 && d[0] === '1') d = d.slice(1);
    return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : String(n || '');
  }
  function plural(n, one, many) { return n === 1 ? one : (many || one + 's'); }

  /* ---------------- reads ---------------- */
  async function token() { var s = await SS.session(); return s ? s.access_token : ''; }
  // One portal-data view, cached for this page load (force: read again).
  function data(view, params, force) {
    var qs = new URLSearchParams(Object.assign({ view: view }, params || {}));
    if (state.viewAs) qs.set('as', state.viewAs);
    var key = qs.toString();
    if (!force && state.cache[key]) return state.cache[key];
    var p = token().then(function (t) {
      return fetch('/.netlify/functions/portal-data?' + key, { headers: { Authorization: 'Bearer ' + t } });
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (d) {
        if (!res.ok) { var e = new Error(d.error || 'We couldn\'t load this just now.'); e.status = res.status; e.data = d; throw e; }
        return d;
      });
    });
    state.cache[key] = p;
    p.catch(function () { if (state.cache[key] === p) delete state.cache[key]; });
    return p;
  }
  function forget(view) {
    Object.keys(state.cache).forEach(function (k) { if (!view || k.indexOf('view=' + view) === 0) delete state.cache[k]; });
  }

  // The client's change requests, newest first. Reads the allowance columns when the database has them.
  var REQ_COLS = 'id,title,type,status,details,attachments,preview_url,approved_at,created_at,updated_at';
  async function loadHistory() {
    var q = function (cols) { return SS.client.from('requests').select(cols).eq('account_id', state.profile.id).order('created_at', { ascending: false }).limit(200); };
    var r = await q(REQ_COLS + ',allowance_month,counts_toward_allowance');
    if (r.error) r = await q(REQ_COLS);
    if (r.error) throw r.error;
    state.history = r.data || [];
    document.dispatchEvent(new CustomEvent('ss:history'));
    return state.history;
  }

  // Uploads files into the client's own folder; returns their storage paths in the same order.
  async function uploadFiles(files) {
    if (state.readOnly) throw new Error('read-only');
    var paths = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i], safe = f.name.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80);
      if (!/\.[a-z0-9]{2,5}$/i.test(safe) && /^image\/(\w+)/.test(f.type || '')) safe += '.' + f.type.split('/')[1].replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
      var path = state.profile.id + '/' + Date.now() + '-' + i + '-' + safe;
      var up = await SS.client.storage.from('request-files').upload(path, f, { upsert: false, contentType: f.type || undefined });
      if (up.error) throw new Error('upload');
      paths.push(path);
    }
    return paths;
  }

  // Downloads a monthly report as a PDF (the same report the portal shows).
  async function downloadReport(id, name, button) {
    if (button) { button.disabled = true; button.dataset.label = button.innerHTML; button.textContent = 'Preparing PDF…'; }
    try {
      var res = await fetch('/.netlify/functions/report-download?id=' + encodeURIComponent(id), { headers: { Authorization: 'Bearer ' + (await token()) } });
      if (!res.ok) throw new Error('download');
      var blob = await res.blob(), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name || 'sunstead-report.pdf';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    } catch (e) {
      window.SSShell.toast('The PDF didn\'t download. Please try again in a moment.', 'warn');
    } finally {
      if (button) { button.disabled = false; button.innerHTML = button.dataset.label; }
    }
  }

  /* ---------------- the UI kit ---------------- */
  var I = {
    check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    down: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
    phone: '<path d="M6.6 3.5h2.6l1.5 4.2-2 1.3a11 11 0 0 0 6.3 6.3l1.3-2 4.2 1.5v2.6a2 2 0 0 1-2.2 2A17 17 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>',
    mail: '<path d="M4 5h16v14H4z"/><path d="M4 7l8 6 8-6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
  };
  function icon(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (I[name] || '') + '</svg>';
  }
  // Page head: title, one plain line under it, and up to two actions on the right.
  function head(o) {
    return '<header class="ph"><div class="ph-text">' +
      '<h1 id="' + (o.id || 'pageTitle') + '">' + esc(o.title) + '</h1>' + (o.meta ? '<p class="ph-meta">' + o.meta + '</p>' : '') + (o.sub ? '<p class="ph-sub">' + o.sub + '</p>' : '') + '</div>' +
      (o.actions ? '<div class="ph-actions">' + o.actions + '</div>' : '') + '</header>';
  }
  function panel(o) {
    var id = o.id ? ' id="' + o.id + '"' : '', hid = o.id ? o.id + 'H' : '';
    return '<section class="panel' + (o.cls ? ' ' + o.cls : '') + '"' + id + (o.title ? ' aria-labelledby="' + hid + '"' : '') + '>' +
      (o.title ? '<div class="panel-head"><div><h2' + (hid ? ' id="' + hid + '"' : '') + '>' + esc(o.title) + '</h2>' + (o.sub ? '<p class="panel-sub">' + o.sub + '</p>' : '') + '</div>' + (o.action || '') + '</div>' : '') +
      (o.body || '') + '</section>';
  }
  // Status of a change request, in the client's words, with a small colour dot.
  function statusPill(q) {
    var word = P.statusWord(q), cls = word === 'Queued' ? 'queued' : q.status;
    return '<span class="pill s-' + esc(cls) + '">' + esc(word || q.status) + '</span>';
  }
  // "vs November: 9" with a quiet up/down mark. No percentages on small numbers: they shout.
  // Last month's figure next to this month's. This month is still running, so it is never shown as a
  // gain or a drop against a whole month: the client reads both numbers and judges the pace.
  function compare(now, prev, prevMonth) {
    var m = monthName(prevMonth, true);
    return '<span class="cmp">' + (prev == null ? esc(m) + ': not available' : whole(prev) + ' in ' + esc(m)) + '</span>';
  }
  function whole(v) { return (Number(v) || 0).toLocaleString('en-US'); }
  // Where a lead was sent from, without the client's own domain: "the home page" or "/water-heaters/".
  function pageName(src) {
    if (!src) return '';
    var p = String(src).replace(/^https?:\/\//, '').replace(/^[^/]*/, '') || '/';
    p = p.split('?')[0].split('#')[0];
    return p === '/' ? 'the home page' : p;
  }
  function empty(title, text, action) {
    return '<div class="empty"><p class="empty-title">' + esc(title) + '</p>' + (text ? '<p>' + text + '</p>' : '') + (action ? '<div class="actions">' + action + '</div>' : '') + '</div>';
  }
  function skeleton(rows) {
    var out = '<div class="skel-block" aria-hidden="true">';
    for (var i = 0; i < (rows || 3); i++) out += '<div class="skeleton" style="width:' + [62, 88, 74, 50][i % 4] + '%"></div>';
    return out + '</div>';
  }
  function failed(e, retryView) {
    if (e && e.status === 403 && e.data && e.data.locked) return empty('Not part of your plan', 'This section comes with a different plan. <a class="link" href="#/plan">See your plan</a>.');
    return '<div class="notice warn" role="alert"><b>This didn\'t load.</b> ' + esc((e && e.message) || 'Please try again in a moment.') +
      (retryView ? ' <button type="button" class="linkbtn" data-retry="' + esc(retryView) + '">Try again</button>' : '') + '</div>';
  }
  function root(view) { return document.querySelector('[data-view="' + view + '"] .view-root'); }
  // The plan line used across the portal ("Lead Catch · $150/mo").
  function planLine(p) {
    var plan = SS.planOf(p.plan);
    if (!plan) return 'No plan yet';
    var cents = p.locked_rate_cents || plan.cents;
    return plan.name + ' · ' + SS.money(cents) + '/mo';
  }

  /* ---------------- boot ---------------- */
  function chooseSections() {
    var e = state.ent, list = {
      home: true, leads: e.leads, calls: e.calls, changes: e.changes, reports: e.reports, analytics: e.leads,
      messages: true, plan: true, account: true
    };
    window.SSShell.keep(function (v) { return !!list[v.key]; });
    // Phones get four tabs and "More": the most-used sections the plan includes.
    var pref = ['home', 'leads', 'calls', 'changes', 'reports', 'analytics', 'messages'];
    window.SS_SHELL.bottom = pref.filter(function (k) { return list[k]; }).slice(0, 4);
  }

  function renderChrome() {
    var p = state.profile;
    if ($('brandName')) $('brandName').textContent = p.business_name || 'Your business';
    if ($('brandSub')) $('brandSub').textContent = isActive(p) ? (SS.planOf(p.plan) || {}).name + ' plan' : 'Sunstead client';
    if ($('adminLink')) $('adminLink').hidden = !(state.me && state.me.is_admin) || !!state.viewAs;
    var top = $('topAction');
    if (top) top.innerHTML = state.ent.changes && !state.readOnly ? '<a class="btn btn-sm" href="#/changes/new" aria-label="Request a change">' + icon('plus') + '<span>Request a change</span></a>' : '';
    if (state.viewAs) {
      var bar = $('viewAsBar');
      bar.innerHTML = icon('eye') + '<span>Viewing as <b>' + esc(p.business_name || 'this client') + '</b>. This is exactly what they see. Nothing here can be changed in this view.</span>' +
        '<a class="btn btn-sm btn-quiet" href="/portal/admin.html#/clients/' + esc(p.id) + '">Back to the owner view</a>';
      bar.hidden = false;
      document.body.classList.add('is-viewas');
    }
  }

  async function boot() {
    if (!SS.setup($('setup'))) { $('loading').hidden = true; return; }
    var session = await SS.requireSession();
    if (!session) return;
    // Password in, code not yet: every table refuses this session, so finish signing in first.
    var T = window.SSTrust;
    if (T && await T.needsCode()) { location.replace('/portal/index.html?next=' + encodeURIComponent(location.pathname + location.search + location.hash)); return; }
    state.session = session;
    // Agreements and the two-step offer, read alongside the profile (not in an admin's "view as").
    var asParam = new URLSearchParams(location.search).get('as');
    var trustRead = T && !asParam ? T.status().catch(function () { return null; }) : Promise.resolve(null);
    try {
      state.me = await SS.loadProfile(session.user.id);
      var as = new URLSearchParams(location.search).get('as');
      if (as && UUID.test(as) && state.me && state.me.is_admin && as !== state.me.id) {
        state.profile = await SS.loadProfile(as);
        state.viewAs = as; state.readOnly = true;
      } else state.profile = state.me;
    } catch (e) { state.profile = null; }
    $('loading').hidden = true;
    if (!state.profile) {
      $('setup').innerHTML = '<div class="notice warn"><b>We couldn\'t load your account.</b> Refresh the page, or email <a class="link" href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>.</div>';
      return;
    }
    var sec = state.viewAs ? null : await trustRead;
    state.security = sec;
    // 30 days after a material change, the updated agreement is all the dashboard shows until accepted.
    if (sec && sec.legal && sec.legal.blocking) {
      T.legalBlock($('setup'), sec, function () { location.reload(); });
      return;
    }
    state.ent = P.entitlements(state.profile);
    chooseSections();
    renderChrome();
    $('app').hidden = false;
    if (sec && !state.readOnly) T.banners($('trustBar'), sec);
    loadHistory().catch(function () { state.history = []; });
    window.SSShell.start();
    document.dispatchEvent(new CustomEvent('ss:ready'));
    if (new URLSearchParams(location.search).get('checkout') === 'return' && !isActive(state.profile)) waitForActivation();
  }

  // After Stripe returns, the webhook activates the account. Check for a minute or two so the client sees it.
  function waitForActivation() {
    var tries = 0;
    window.SSShell.toast('Payment received. Turning your plan on…', 'ok');
    var t = setInterval(async function () {
      tries++;
      try { state.profile = await SS.loadProfile(state.profile.id); } catch (e) { /* next try */ }
      if (isActive(state.profile)) { clearInterval(t); location.replace(location.pathname + '#/home'); location.reload(); }
      else if (tries > 40) { clearInterval(t); window.SSShell.toast('Still turning on. Refresh in a few minutes, or email hello@sunsteadstudio.com.', 'warn'); }
    }, 3000);
  }

  document.addEventListener('click', function (e) {
    var r = e.target.closest('[data-retry]');
    if (r) { forget(r.getAttribute('data-retry')); var mod = window.SSViews[r.getAttribute('data-retry')]; if (mod) mod.show(); return; }
    if (e.target.closest('#signOut')) { SS.client.auth.signOut().then(function () { location.replace('/portal/index.html'); }); }
  });

  window.SSViews = window.SSViews || {};
  window.SSC = {
    state: state, data: data, forget: forget, loadHistory: loadHistory, uploadFiles: uploadFiles, downloadReport: downloadReport,
    isActive: isActive, siteHref: siteHref, num: num, monthName: monthName, when: when, day: day, ago: ago, duration: duration, phone: phone, plural: plural,
    icon: icon, head: head, panel: panel, statusPill: statusPill, compare: compare, pageName: pageName, empty: empty, skeleton: skeleton, failed: failed, root: root, planLine: planLine
  };
  // The shared views (messages, files, editors) read the business from window.SSApp.
  window.SSApp = { state: state, isActive: isActive, siteHref: siteHref, uploadFiles: uploadFiles, loadHistory: loadHistory, readOnly: function () { return state.readOnly; } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
