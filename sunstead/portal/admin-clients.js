/* Owner view: the client list (#/clients) and one client's page (#/clients/<id>).
   Carries everything the old owner page could do with a client — change plan, status, account type
   and locked rate; turn on analytics, copy the install line, run a health check; send files — plus
   their requests, latest messages, private notes, and adding a complimentary client. */
(function () {
  'use strict';
  var SS = window.SS, A = window.SSAdminCore, R = window.SSRequestCore, U = window.SSA, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var filter = 'all', query = '';
  var GROUPS = [['all', 'All'], ['active', 'Active'], ['comp', 'Complimentary'], ['free', 'Free — no plan'], ['other', 'Inactive or pending']];

  function idFromHash() { var m = (location.hash || '').match(/^#\/clients\/([0-9a-f-]{36})$/i); return m ? m[1].toLowerCase() : null; }
  function people() { return U.state.clients.filter(function (c) { return !c.is_admin; }); }

  /* ---------------- list ---------------- */
  function renderList() {
    window.SSShell.setSub(null);
    var all = people(), q = query.toLowerCase();
    var counts = {}; GROUPS.forEach(function (g) { counts[g[0]] = g[0] === 'all' ? all.length : all.filter(function (c) { return A.groupOf(c) === g[0]; }).length; });
    var rows = all.filter(function (c) {
      return (filter === 'all' || A.groupOf(c) === filter) && (!q || [c.business_name, c.email, c.domain, c.owner_first_name].join(' ').toLowerCase().indexOf(q) !== -1);
    });
    var m = A.mrr(U.state.clients);
    $('clientsRoot').innerHTML =
      U.head('Clients', 'Clients', 'Every account, with its plan, website traffic and status. Open one for the full picture.', '<button type="button" class="btn btn-sm" data-comp-open>Add a complimentary client</button>', 'clTitle') +
      '<section class="tiles adm-tiles" aria-label="Client numbers">' +
        U.tile('All accounts', String(all.length), { text: counts.free + ' without a plan', dir: 'flat' }) +
        U.tile('Paying', String(m.paying), { text: A.money(m.plans) + '/mo in plans', dir: 'up' }) +
        U.tile('Complimentary', String(counts.comp), { text: 'Never counted as revenue', dir: 'flat' }) +
        U.tile('Inactive or pending', String(counts.other), { text: 'Ended or unfinished checkout', dir: counts.other ? 'down' : 'flat' }) +
      '</section>' +
      '<section class="card" aria-labelledby="clListTitle">' + U.cardHead('Accounts', GROUPS.filter(function (g) { return g[0] === filter; })[0][1] === 'All' ? 'All clients' : GROUPS.filter(function (g) { return g[0] === filter; })[0][1], null, null, 'clListTitle') +
        '<div class="adm-tools"><div class="seg" role="tablist" aria-label="Filter clients">' + GROUPS.map(function (g) {
          return '<button type="button" role="tab" class="seg-btn" aria-selected="' + (filter === g[0]) + '" data-cl-filter="' + g[0] + '">' + esc(g[1]) + ' <span class="muted">' + counts[g[0]] + '</span></button>';
        }).join('') + '</div><label class="files-search"><span class="sr-only">Search clients</span><input type="search" id="clSearch" placeholder="Search name, email or domain" value="' + esc(query) + '" autocomplete="off"></label></div>' +
        U.list(rows.map(function (c) {
          var series = U.visitorSeries(c.id);
          var right = (series && series.some(function (v) { return v; }) ? '<span class="row-spark" title="Website visitors, last 30 days">' + U.spark(series, 'Visitors, last 30 days') + '</span>' : '') + U.statusPill(c);
          return U.row({ href: '#/clients/' + c.id, name: c.business_name || '(no business name)', meta: c.email + ' · ' + U.planLine(c) + (c.domain ? ' · ' + c.domain : ''), right: right });
        }), ['No clients here', query ? 'Nothing matches that search.' : 'No accounts in this group yet.']) +
      '</section>';
  }

  /* ---------------- one client ---------------- */
  function renderDetail(id) {
    var st = U.state, c = st.names[id];
    if (!c || c.is_admin) {
      $('clientsRoot').innerHTML = '<a class="link small back-link" href="#/clients">← All clients</a>' + U.emptyState('Client not found', 'They may have deleted their account.');
      window.SSShell.setSub('Not found'); return;
    }
    window.SSShell.setSub(c.business_name || c.email);
    var reqs = st.requests.filter(function (r) { return r.account_id === id; });
    var open = reqs.filter(function (r) { return r.status !== 'done'; }).length;
    var series = U.visitorSeries(id), visitors = series ? series.reduce(function (a, b) { return a + b; }, 0) : null;
    var opt = function (list, val) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); };
    var unread = st.unread[id] || 0;
    $('clientsRoot').innerHTML =
      '<a class="link small back-link" href="#/clients">← All clients</a>' +
      '<section class="card" aria-labelledby="cdTitle"><div class="detail-head">' + U.avatar(c.business_name || c.email, 'lg') +
        '<div class="detail-text"><span class="eyebrow">Client</span><h1 id="cdTitle">' + esc(c.business_name || '(no business name)') + '</h1>' +
        '<p class="adm-desc">' + esc([c.owner_first_name, c.email, c.phone].filter(Boolean).join(' · ')) + '</p>' +
        '<p class="adm-desc small">Joined ' + esc(SS.fmtDate(c.created_at)) + (c.domain ? ' · ' + esc(c.domain) : '') + (c.build ? ' · Build: ' + esc(SS.BUILDS[c.build] ? SS.BUILDS[c.build].name : c.build) : '') + '</p></div>' +
        '<div class="detail-right">' + U.statusPill(c) + (c.portal_addon_status && c.portal_addon_status !== 'none' ? ' ' + U.pill('Portal add-on: ' + c.portal_addon_status, c.portal_addon_status === 'active' ? 'active' : 'pending') : '') + '</div></div></section>' +
      '<section class="tiles adm-tiles" aria-label="Client numbers">' +
        U.tile('Pays each month', A.money(A.revenueOf(c)), { text: A.isPaying(c) ? U.planLine(c) : A.groupOf(c) === 'comp' ? 'Complimentary' : 'Not paying', dir: 'flat' }) +
        U.tile('Website visitors', visitors == null ? '—' : visitors.toLocaleString('en-US'), { text: visitors == null ? 'Analytics not on yet' : 'Last 30 days', dir: 'flat' }, { spark: series }) +
        U.tile('Open requests', String(open), { text: reqs.length + ' sent in total', dir: 'flat' }) +
        U.tile('Unread messages', String(unread), unread ? { text: 'Reply in Messages', dir: 'down' } : { text: 'All caught up', dir: 'up' }) +
      '</section>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="acTitle">' + U.cardHead('Account', 'Plan and billing', 'Normally set by Stripe. Change by hand only to fix something.', null, 'acTitle') +
          '<form class="form" id="acctForm" novalidate>' +
          '<div class="row two"><div class="field"><label for="ep">Plan</label><select id="ep"><option value="">No plan</option>' + opt(SS.PLAN_ORDER.map(function (k) { return [k, SS.PLANS[k].name]; }), c.plan) + '</select></div>' +
          '<div class="field"><label for="es">Plan status</label><select id="es">' + opt([['none', 'No plan'], ['pending', 'Payment pending'], ['active', 'Active'], ['inactive', 'Inactive']], c.plan_status) + '</select></div></div>' +
          '<div class="row two"><div class="field"><label for="ea">Account type</label><select id="ea">' + opt([['free', 'Free'], ['paid', 'Paid'], ['comp', 'Complimentary']], c.account_type) + '</select></div>' +
          '<div class="field"><label for="er">Locked rate ($/mo)</label><input id="er" inputmode="decimal" value="' + (c.locked_rate_cents ? c.locked_rate_cents / 100 : '') + '"></div></div>' +
          '<div class="notice" id="acctMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Save changes</button></div></form></section>' +
        '<section class="card" aria-labelledby="anTitle2">' + U.cardHead('Website', 'Analytics and health', null, null, 'anTitle2') + '<div id="trackBody"><div class="skeleton" style="width:60%"></div></div></section>' +
      '</div>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="crTitle">' + U.cardHead('Requests', 'Their requests', null, null, 'crTitle') +
          U.list(reqs.slice(0, 8).map(function (r) {
            return U.row({ href: '#/requests/' + r.id, name: r.title, avatar: r.title, tone: 'soft', meta: 'Sent ' + SS.fmtDate(r.created_at), right: U.pill(R.statusLabel(r.status), r.status) });
          }), ['No requests yet', 'Requests they send show here.']) + '</section>' +
        '<section class="card" aria-labelledby="cmTitle">' + U.cardHead('Messages', 'Latest messages', null, '<a class="btn btn-ghost btn-sm" href="#/messages/' + esc(id) + '">Open conversation</a>', 'cmTitle') + '<div id="cmBody"><div class="skeleton" style="width:70%"></div></div></section>' +
      '</div>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="cfTitle">' + U.cardHead('Files', 'Files', 'Their uploads and what you\'ve sent them.', null, 'cfTitle') + '<div id="cfBody"><div class="skeleton" style="width:70%"></div></div>' +
          '<form class="form deliver-form" id="deliverForm" novalidate><div class="field"><span class="label">Send files <span class="muted">(up to 10, 8 MB each)</span></span>' +
          '<label class="file-drop" for="dlFiles"><span id="dlPicked">Choose files to send — reports, backups, photos.</span><input id="dlFiles" type="file" multiple style="font-size:.9rem"></label></div>' +
          '<div class="field"><label for="dlNote">Note <span class="muted">(optional)</span></label><input id="dlNote" maxlength="300" placeholder="e.g. Full site backup, November"></div>' +
          '<div class="notice" id="dlMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Upload and notify client</button></div></form></section>' +
        '<section class="card" aria-labelledby="cnTitle">' + U.cardHead('Private', 'Notes', 'Only you can see these.', null, 'cnTitle') + '<div id="cnBody"><div class="skeleton" style="width:70%"></div></div>' +
          '<form class="form" id="noteForm" novalidate><label for="noteBody" class="sr-only">New note</label><textarea id="noteBody" rows="3" maxlength="4000" placeholder="e.g. Prefers texts over calls"></textarea>' +
          '<div class="notice" id="noteMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Add note</button></div></form></section>' +
      '</div>';
    loadTracking(id); loadMessages(id); loadFiles(id); loadNotes(id);
  }

  /* ---------------- panels ---------------- */
  async function loadTracking(id) {
    var body = $('trackBody'); if (!body) return;
    var r = await SS.api('analytics-site', { action: 'get', business_id: id });
    if (idFromHash() !== id) return;
    if (!r.ok) { body.innerHTML = '<div class="notice warn">' + esc(r.data.error || 'Analytics settings didn\'t load.') + '</div>'; return; }
    var s = r.data.site, line = s ? '<script async src="' + location.origin + '/ss.js" data-site="' + s.site_key + '"></script>' : '';
    body.innerHTML = (s
      ? '<ul class="rlist"><li><div class="rrow"><span class="avatar soft" aria-hidden="true">K</span><span class="rrow-main"><b class="rrow-name">Site key</b><span class="rrow-meta">' + esc(s.site_key) + '</span></span></div></li>' +
        '<li><div class="rrow"><span class="avatar soft" aria-hidden="true">W</span><span class="rrow-main"><b class="rrow-name">Allowed websites</b><span class="rrow-meta">' + esc((s.allowed_origins || []).join(', ') || 'none') + '</span></span></div></li>' +
        '<li><div class="rrow"><span class="avatar soft" aria-hidden="true">T</span><span class="rrow-main"><b class="rrow-name">Timezone</b><span class="rrow-meta">' + esc(s.timezone) + '</span></span></div></li></ul>' +
        '<p class="small muted" style="margin-top:12px">Install on their site, just before &lt;/head&gt;:</p><div class="code-row"><code id="snippet">' + esc(line) + '</code><button class="btn btn-ghost btn-sm" type="button" data-copy-snippet>Copy</button></div>'
      : U.emptyState('Analytics isn\'t on yet', 'Turning it on creates their site key from the domain on their profile.')) +
      '<div class="actions" style="margin-top:16px">' + (s ? '' : '<button class="btn btn-sm" type="button" data-track-create>Turn on analytics</button>') +
      '<button class="btn btn-ghost btn-sm" type="button" data-track-health>Run a health check</button></div><div class="notice" id="trackMsg" hidden></div>';
  }
  async function loadMessages(id) {
    var res = await SS.client.from('messages').select('body,author_name,from_sunstead,created_at').eq('business_id', id).order('created_at', { ascending: false }).limit(3);
    var el = $('cmBody'); if (!el || idFromHash() !== id) return;
    el.innerHTML = res.data && res.data.length ? '<ul class="rlist">' + res.data.map(function (m) {
      return U.row({ href: '#/messages/' + id, name: m.from_sunstead ? 'Sunstead' : (m.author_name || 'Client'), avatar: m.from_sunstead ? 'Sunstead' : (m.author_name || 'C'), tone: m.from_sunstead ? 'dark' : '', meta: (m.body.length > 90 ? m.body.slice(0, 88) + '…' : m.body), right: '<span class="small muted">' + esc(SS.fmtDate(m.created_at)) + '</span>' });
    }).join('') + '</ul>' : U.emptyState('No messages yet', 'Start a conversation from Messages.');
  }
  async function loadFiles(id) {
    var res = await SS.client.from('client_files').select('path,name,folder,size_bytes,from_sunstead,created_at').eq('business_id', id).order('created_at', { ascending: false }).limit(30);
    var el = $('cfBody'); if (!el || idFromHash() !== id) return;
    if (res.error) { el.innerHTML = '<div class="notice warn">Files didn\'t load.</div>'; return; }
    el.innerHTML = U.list(res.data.map(function (f) {
      return '<li><div class="rrow"><span class="avatar soft" aria-hidden="true">' + esc((f.name.split('.').pop() || 'F').slice(0, 3).toUpperCase()) + '</span><span class="rrow-main"><b class="rrow-name">' + esc(f.name) + '</b><span class="rrow-meta">' + esc(R.FOLDERS[f.folder] + ' · ' + SS.fmtDate(f.created_at)) + '</span></span>' +
        '<span class="rrow-right"><button type="button" class="btn btn-ghost btn-sm" data-admin-dl="' + esc(f.path) + '" data-name="' + esc(f.name) + '">Download</button></span></div></li>';
    }), ['No files yet', 'Uploads and deliverables show here.']);
  }
  async function loadNotes(id) {
    var res = await SS.client.from('admin_notes').select('id,body,created_at').eq('business_id', id).order('created_at', { ascending: false }).limit(50);
    var el = $('cnBody'); if (!el || idFromHash() !== id) return;
    el.innerHTML = res.data && res.data.length ? '<ul class="rlist">' + res.data.map(function (n) {
      return '<li><div class="rrow"><span class="avatar soft" aria-hidden="true">N</span><span class="rrow-main"><b class="rrow-name note-body">' + esc(n.body) + '</b><span class="rrow-meta">' + esc(SS.fmtDate(n.created_at)) + '</span></span><span class="rrow-right"><button type="button" class="btn btn-ghost btn-sm" data-note-del="' + esc(String(n.id)) + '">Remove</button></span></div></li>';
    }).join('') + '</ul>' : U.emptyState('No notes yet', 'Add anything worth remembering about this client.');
  }

  /* ---------------- actions ---------------- */
  async function saveAccount(form) {
    var id = idFromHash(), btn = form.querySelector('button'), rate = $('er').value.trim();
    U.busy(btn, true, 'Saving…');
    var r = await SS.api('admin-account', { action: 'set', account_id: id, plan: $('ep').value || null, plan_status: $('es').value, account_type: $('ea').value, locked_rate_dollars: rate === '' ? null : rate });
    U.busy(btn, false);
    if (!r.ok) { U.showMsg($('acctMsg'), r.data.error || 'That didn\'t save. Please try again.', 'warn'); return; }
    U.toast('Saved.', 'ok'); await U.refresh();
  }
  async function trackCreate(btn) {
    var id = idFromHash();
    U.busy(btn, true, 'Turning on…');
    var r = await SS.api('analytics-site', { action: 'create', business_id: id });
    U.busy(btn, false);
    if (!r.ok) { U.showMsg($('trackMsg'), r.data.error || 'That didn\'t work.', 'warn'); return; }
    await loadTracking(id);
    U.showMsg($('trackMsg'), 'Analytics is on. Copy the install line onto their site.', 'ok');
  }
  async function healthCheck(btn) {
    U.busy(btn, true, 'Checking…');
    var r = await SS.api('health-check', { business_id: idFromHash() });
    U.busy(btn, false);
    if (!r.ok) { U.showMsg($('trackMsg'), r.data.error || 'The check didn\'t run.', 'warn'); return; }
    var c = r.data.check, days = function (iso) { return iso ? Math.floor((new Date(iso).getTime() - Date.now()) / 86400000) + ' days' : 'unknown'; };
    U.showMsg($('trackMsg'), (c.ok ? 'Up' : 'Down') + (c.status_code ? ' (HTTP ' + c.status_code + ')' : '') + (c.response_ms != null ? ' · ' + c.response_ms + ' ms' : '') + (c.error ? ' · ' + c.error : '') +
      ' · certificate ' + days(c.ssl_expires_at) + ' · domain ' + days(c.domain_expires_at) + (r.data.cached ? ' (from a check in the last 5 minutes)' : ''), c.ok ? 'ok' : 'warn');
  }
  async function deliver(form) {
    var id = idFromHash(), files = Array.prototype.slice.call($('dlFiles').files || []), note = $('dlNote').value.trim(), btn = form.querySelector('button');
    if (!files.length) { U.showMsg($('dlMsg'), 'Choose a file first.', 'warn'); return; }
    if (files.length > 10 || files.some(function (f) { return f.size > 8 * 1024 * 1024; })) { U.showMsg($('dlMsg'), 'Up to 10 files, each 8 MB or smaller.', 'warn'); return; }
    U.busy(btn, true, 'Uploading…');
    try {
      var items = [];
      for (var i = 0; i < files.length; i++) {
        var safe = files[i].name.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80);
        var path = id + '/sunstead/' + Date.now() + '-' + i + '-' + safe;
        var up = await SS.client.storage.from('request-files').upload(path, files[i], { upsert: false, contentType: files[i].type || undefined });
        if (up.error) throw new Error('One of the files didn\'t upload.');
        items.push({ path: path, name: files[i].name, size: files[i].size, mime: files[i].type || null, note: note || null });
      }
      var r = await SS.api('files', { action: 'deliver', business_id: id, items: items });
      if (!r.ok) throw new Error(r.data.error || 'The files didn\'t save.');
      form.reset(); $('dlPicked').textContent = 'Choose files to send — reports, backups, photos.'; U.busy(btn, false);
      U.showMsg($('dlMsg'), 'Sent. The client has an email and the files are in their Files.', 'ok');
      loadFiles(id);
    } catch (e) { U.busy(btn, false); U.showMsg($('dlMsg'), e.message, 'warn'); }
  }
  async function addNote(form) {
    var id = idFromHash(), ta = $('noteBody'), v = ta.value.trim(), btn = form.querySelector('button');
    if (!v) { ta.focus(); return; }
    U.busy(btn, true, 'Saving…');
    var r = await SS.api('admin-notes', { action: 'add', business_id: id, body: v });
    U.busy(btn, false);
    if (!r.ok) { U.showMsg($('noteMsg'), r.data.error || 'That didn\'t save.', 'warn'); return; }
    ta.value = ''; loadNotes(id);
  }
  async function delNote(btn) {
    U.busy(btn, true, 'Removing…');
    var r = await SS.api('admin-notes', { action: 'delete', id: btn.getAttribute('data-note-del') });
    if (!r.ok) { U.busy(btn, false); U.toast(r.data.error || 'That didn\'t remove.', 'warn'); return; }
    loadNotes(idFromHash());
  }
  function compDialog() {
    var html = '<span class="eyebrow">Clients</span><h2 style="margin-top:8px">Add a complimentary client</h2>' +
      '<p class="muted small" style="margin-top:8px">For friends and family. No payment is taken; they get an email to set their password.</p>' +
      '<form class="form" id="compForm" novalidate style="margin-top:14px">' +
      '<div class="row two"><div class="field"><label for="cEmail">Email</label><input id="cEmail" type="email" autocomplete="off"></div><div class="field"><label for="cFirst">First name</label><input id="cFirst"></div></div>' +
      '<div class="row two"><div class="field"><label for="cBizName">Business name</label><input id="cBizName"></div><div class="field"><label for="cPlan">Plan</label><select id="cPlan"><option value="core">Core — $150/mo</option><option value="autopilot">Autopilot — $250/mo</option><option value="front_desk">Front Desk — $500/mo</option><option value="upkeep">Upkeep (legacy) — $75/mo</option><option value="upkeep_large">Priority (legacy) — $150/mo</option><option value="managed">Managed (legacy) — $399/mo</option></select></div></div>' +
      '<div class="field"><label for="cRate">Locked rate in dollars per month <span class="muted">(optional)</span></label><input id="cRate" inputmode="decimal" placeholder="Leave blank to use the plan\'s price"></div>' +
      '<div class="notice" id="compMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Send invite and activate</button></div></form>';
    SS.openDialog(html, function (dialog) {
      dialog.querySelector('#compForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        var email = $('cEmail').value.trim(), first = $('cFirst').value.trim(), biz = $('cBizName').value.trim(), btn = e.target.querySelector('button');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !first || !biz) { U.showMsg($('compMsg'), 'Add an email, first name, and business name to continue.', 'warn'); return; }
        U.busy(btn, true, 'Sending…');
        var r = await SS.api('admin-account', { action: 'comp', email: email, first: first, business: biz, plan: $('cPlan').value, rate_dollars: $('cRate').value.trim() || null });
        U.busy(btn, false);
        if (!r.ok) { U.showMsg($('compMsg'), r.data.error || 'That didn\'t go through.', 'warn'); return; }
        U.showMsg($('compMsg'), 'Done — ' + email + ' has been invited and is active.', 'ok');
        e.target.reset();
        U.refresh();
      });
    });
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('[data-comp-open]')) { compDialog(); return; }
    if (!t.closest('#clientsRoot')) return;
    var f = t.closest('[data-cl-filter]'); if (f) { filter = f.getAttribute('data-cl-filter'); renderList(); return; }
    var tc = t.closest('[data-track-create]'); if (tc) { trackCreate(tc); return; }
    var th = t.closest('[data-track-health]'); if (th) { healthCheck(th); return; }
    if (t.closest('[data-copy-snippet]')) {
      var code = $('snippet').textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(code).then(function () { U.showMsg($('trackMsg'), 'Copied.', 'ok'); }).catch(function () { U.showMsg($('trackMsg'), 'Select the line and copy it by hand.', 'warn'); });
      else U.showMsg($('trackMsg'), 'Select the line and copy it by hand.', 'warn');
      return;
    }
    var nd = t.closest('[data-note-del]'); if (nd) { delNote(nd); return; }
    var dl = t.closest('[data-admin-dl]');
    if (dl) {
      dl.disabled = true;
      SS.client.storage.from('request-files').createSignedUrl(dl.getAttribute('data-admin-dl'), 300, { download: dl.getAttribute('data-name') }).then(function (r) { dl.disabled = false; if (r.data) location.assign(r.data.signedUrl); });
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id !== 'dlFiles') return;
    var n = e.target.files.length;
    $('dlPicked').textContent = n ? (n === 1 ? e.target.files[0].name : n + ' files chosen') : 'Choose files to send — reports, backups, photos.';
  });
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'clSearch') return;
    query = e.target.value.trim();
    var pos = e.target.selectionStart; renderList();
    var s = $('clSearch'); s.focus(); s.setSelectionRange(pos, pos);
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id === 'acctForm') { e.preventDefault(); saveAccount(e.target); }
    if (e.target.id === 'deliverForm') { e.preventDefault(); deliver(e.target); }
    if (e.target.id === 'noteForm') { e.preventDefault(); addNote(e.target); }
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.clients = { show: function () { var id = idFromHash(); if (id) renderDetail(id); else renderList(); } };
})();
