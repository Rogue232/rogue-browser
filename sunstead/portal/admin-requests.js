/* Owner view: change requests (#/requests) and one request's page (#/requests/<id>).
   The statuses are the backend's own state machine (submitted -> in_progress -> preview_ready ->
   approved -> done), shown in the words the client reads: Received, In progress, Preview ready,
   Approved, Live. Moving a request goes through admin-update-request, which checks the move, emails the
   client and writes the thread. A request waiting for a later month reads "Queued", as it does for them. */
(function () {
  'use strict';
  var SS = window.SS, A = window.SSAdminCore, R = window.SSRequestCore, P = window.SSPlanCore, U = window.SSA, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var filter = 'open', query = '';
  var FILTERS = [['open', 'Your move'], ['overdue', 'Past 48 hours'], ['preview_ready', 'Waiting on client'], ['queued', 'Queued'], ['done', 'Live'], ['all', 'All']];
  var TYPE_LABELS = {
    text_edit: 'New wording', pricing_change: 'Price change', hours_update: 'Hours', price_list: 'Price list or menu', special: 'Special', photo_drop: 'New photos',
    fix_request: 'Fix', bigger_change: 'Bigger change', other: 'Something else',
    menu_update: 'Menu update', product_change: 'Product change', blog_post: 'Blog post', portal_service: 'Portal help'
  };

  function idFromHash() { var m = (location.hash || '').match(/^#\/requests\/([0-9a-f-]{36})$/i); return m ? m[1].toLowerCase() : null; }
  function queued(r) { return P.statusWord(r) === 'Queued'; }
  function matches(r, f, now) {
    if (f === 'open') return P.OPEN[r.status] && !queued(r);
    if (f === 'overdue') return A.isOverdue(r, now);
    if (f === 'queued') return queued(r);
    if (f === 'all') return true;
    return r.status === f;
  }
  function statusPill(r) { var w = P.statusWord(r); return '<span class="pill s-' + esc(w === 'Queued' ? 'queued' : r.status) + '">' + esc(w || r.status) + '</span>'; }

  /* ---------------- the queue ---------------- */
  function renderList() {
    var st = U.state, now = new Date(), rs = A.requestStats(st.requests, now);
    window.SSShell.setSub(null);
    var counts = {}; FILTERS.forEach(function (f) { counts[f[0]] = st.requests.filter(function (r) { return matches(r, f[0], now); }).length; });
    var q = query.toLowerCase();
    var rows = st.requests.filter(function (r) { return matches(r, filter, now) && (!q || r.title.toLowerCase().indexOf(q) !== -1 || U.name(r.account_id).toLowerCase().indexOf(q) !== -1); })
      .sort(function (a, b) { return filter === 'done' || filter === 'all' ? Date.parse(b.created_at) - Date.parse(a.created_at) : Date.parse(a.created_at) - Date.parse(b.created_at); });
    $('requestsRoot').innerHTML =
      U.head(null, 'Change requests', 'What clients have asked for, oldest first. The status here is the one the client sees.', null, 'rqTitle') +
      '<div class="ledger" style="--cells:4">' +
        cell('Your move', rs.open - counts.queued, 'Received, in progress or approved') +
        cell('Past 48 hours', rs.overdue, rs.overdue ? 'Oldest first below' : 'Nothing late', rs.overdue ? 'is-bad' : '') +
        cell('Waiting on client', rs.waiting, 'Previews to approve') +
        cell('Live this week', rs.doneWeek, rs.donePrevWeek + ' the week before') +
      '</div>' +
      '<section class="panel" aria-labelledby="rqListH"><div class="panel-head"><div><h2 id="rqListH">' + esc(FILTERS.filter(function (f) { return f[0] === filter; })[0][1]) + '</h2></div></div>' +
        '<div class="list-tools"><div class="seg-filter" role="group" aria-label="Show requests">' + FILTERS.map(function (f) {
          return '<button type="button" aria-pressed="' + (filter === f[0]) + '" data-rq-filter="' + f[0] + '">' + esc(f[1]) + ' <span class="count">' + counts[f[0]] + '</span></button>';
        }).join('') + '</div><label class="search"><span class="sr-only">Search requests</span>' + U.ic('search') + '<input type="search" id="rqSearch" placeholder="Search requests or clients…" value="' + esc(query) + '" autocomplete="off"></label></div>' +
        (rows.length ? '<ul class="items">' + rows.map(function (r) {
          var late = A.isOverdue(r, now);
          return '<li class="item"><a class="item-main" href="#/requests/' + esc(r.id) + '"><b>' + esc(r.title) + '</b><span class="item-meta">' + esc(U.name(r.account_id) + ' · ' + (TYPE_LABELS[r.type] || 'Request') + ' · ' +
            (r.status === 'done' ? 'live ' + U.day(r.updated_at) : queued(r) ? 'starts ' + P.monthName(P.requestMonth(r)) : 'open ' + A.ageLabel(A.requestAge(r, now)))) + '</span></a>' +
            '<span class="item-side">' + (late ? U.pill('Late', 'bad') : '') + statusPill(r) + '</span></li>';
        }).join('') + '</ul>' : U.emptyState(filter === 'open' ? 'Nothing is waiting on you' : 'Nothing here', filter === 'open' ? 'New requests show up here the moment a client sends one.' : 'No requests match this filter.')) +
      '</section>';
  }
  function cell(label, value, foot, cls) {
    return '<div class="ledger-cell ' + (cls || '') + '"><span class="ledger-label">' + esc(label) + '</span><b class="ledger-value">' + esc(String(value)) + '</b><span class="cmp">' + esc(foot) + '</span></div>';
  }

  /* ---------------- one request ---------------- */
  async function renderDetail(id) {
    var st = U.state, r = st.requests.filter(function (x) { return x.id === id; })[0], now = new Date();
    if (!r) {
      $('requestsRoot').innerHTML = '<a class="back-link" href="#/requests">' + U.ic('back') + 'Change requests</a>' + U.emptyState('Request not found', 'It may have been removed.');
      window.SSShell.setSub('Not found'); return;
    }
    window.SSShell.setSub(r.title.length > 42 ? r.title.slice(0, 40) + '…' : r.title);
    var mv = function (to, label, ghost) { return '<button class="btn btn-sm' + (ghost ? ' btn-ghost' : '') + '" type="button" data-move="' + to + '">' + esc(label) + '</button>'; };
    var next = {
      submitted: mv('in_progress', 'Start work'),
      in_progress: mv('preview_ready', 'Send the preview') + mv('done', 'Mark live without a preview', true),
      preview_ready: mv('approved', 'Mark approved', true) + mv('in_progress', 'Back to in progress', true),
      approved: mv('done', 'Mark live'),
      done: mv('in_progress', 'Reopen', true)
    }[r.status] || '';
    var counts = r.counts_toward_allowance === false ? 'Doesn\'t count toward their 2 a month' : queued(r) ? 'Queued: starts ' + P.monthName(P.requestMonth(r)) : 'Counts toward ' + P.monthName(P.requestMonth(r));
    $('requestsRoot').innerHTML =
      '<a class="back-link" href="#/requests">' + U.ic('back') + 'Change requests</a>' +
      '<header class="ph"><div class="ph-text"><h1 id="rdTitle">' + esc(r.title) + '</h1>' +
        '<p class="ph-meta">' + esc(TYPE_LABELS[r.type] || 'Request') + ' for <a class="link" href="#/clients/' + esc(r.account_id) + '">' + esc(U.name(r.account_id)) + '</a></p><p class="ph-sub">' + esc('Sent ' + U.day(r.created_at) + (r.status === 'done' ? '' : ' · open ' + A.ageLabel(A.requestAge(r, now))) + ' · ' + counts) + '</p></div>' +
        '<div class="ph-actions">' + (A.isOverdue(r, now) ? U.pill('Late', 'bad') : '') + statusPill(r) + '</div></header>' +
      U.panel({ id: 'mvPanel', title: 'Where it stands', sub: r.status === 'preview_ready' ? 'Waiting for the client to approve or ask for tweaks.' : 'The client sees the same steps and gets an email each time it moves.',
        body: '<ol class="steps" aria-label="Progress" id="rdSteps"></ol>' +
          '<form class="inline-form" id="pvForm" novalidate><div class="field"><label for="pvUrl">Preview link</label><input id="pvUrl" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://deploy-preview-12--site.netlify.app/" value="' + esc(r.preview_url || '') + '" aria-describedby="pvHint"></div>' +
          '<button class="btn btn-ghost btn-sm" type="submit">Save link</button></form><p class="hint" id="pvHint">Needed before "Send the preview". The client opens it inside their portal.</p>' +
          '<div class="actions" style="margin-top:0.875rem">' + next + '</div><div class="notice" id="rdMsg" hidden></div>' }) +
      '<div class="grid-main">' +
        U.panel({ id: 'dtPanel', title: 'What they asked for', body: R.describe(r.type, r.details).map(function (sec) { return '<div class="sum-sec"><h4>' + esc(sec.heading) + '</h4><ul>' + sec.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></div>'; }).join('') + '<div id="rdFiles"></div>' }) +
        U.panel({ id: 'thPanel', title: 'Notes on this request', sub: 'The client gets an email when you reply.',
          body: '<ol class="thread" id="rdThread"><li><div class="skeleton" style="width:60%"></div></li></ol>' +
            '<form class="form thread-form" id="rdReply" novalidate><label for="rdBody">Reply to the client</label><textarea id="rdBody" rows="3" maxlength="4000"></textarea>' +
            '<div class="actions"><button class="btn btn-sm" type="submit">Send reply</button></div></form>' }) +
      '</div>';
    var thread = await loadThread(id);
    if (idFromHash() !== id) return;
    $('rdSteps').innerHTML = R.timeline(r, thread || []).map(function (s) {
      return '<li class="step ' + s.state + '"' + (s.state === 'current' ? ' aria-current="step"' : '') + '><span class="step-dot" aria-hidden="true">' + (s.state === 'done' ? U.ic('check') : '') + '</span><b>' + esc(s.label) + '</b>' +
        '<span class="step-note">' + (s.state === 'skipped' ? 'Not needed' : s.at ? esc(U.when(s.at)) : '') + '</span></li>';
    }).join('');
    files(r);
  }
  async function loadThread(id) {
    var res = await SS.client.from('request_messages').select('id,kind,body,meta,author_name,from_sunstead,created_at').eq('request_id', id).order('created_at', { ascending: true }).limit(500);
    var el = $('rdThread'); if (!el) return null;
    if (res.error) { el.innerHTML = '<li class="notice warn">The conversation didn\'t load.</li>'; return null; }
    el.innerHTML = res.data.length ? res.data.map(function (m) {
      var who = m.from_sunstead ? 'Sunstead' : m.author_name;
      if (m.kind === 'status') return '<li class="t-status"><span>' + esc(who) + ' moved this to <b>' + esc(R.statusLabel(m.meta && m.meta.to)) + '</b></span><time>' + esc(U.when(m.created_at)) + '</time></li>';
      var tag = m.kind === 'approve' ? '<span class="pill s-approved">Approved</span> ' : m.kind === 'tweaks' ? '<span class="pill s-in_progress">Tweaks asked for</span> ' : '';
      return '<li class="t-msg ' + (m.from_sunstead ? 'theirs' : 'mine') + '"><div class="t-head"><b>' + esc(who) + '</b><time>' + esc(U.when(m.created_at)) + '</time></div>' + (tag || m.body ? '<p>' + tag + esc(m.body) + '</p>' : '') + '</li>';
    }).join('') : '<li class="muted small">No notes yet. Questions and replies about this request show here.</li>';
    return res.data;
  }
  async function files(r) {
    var holder = $('rdFiles'), list = r.attachments || [];
    if (!holder || !list.length) return;
    var res = await SS.client.storage.from('request-files').createSignedUrls(list, 3600);
    var urls = {}; ((res && res.data) || []).forEach(function (x) { if (x && x.signedUrl && !x.error) urls[x.path] = x.signedUrl; });
    var captions = {}; ((r.details && r.details.photos) || []).forEach(function (p) { captions[p.path] = (p.caption ? p.caption + ' · ' : '') + p.placement; });
    holder.innerHTML = '<h3 class="group-head">Attachments<span>' + list.length + '</span></h3><div class="gallery">' + list.map(function (p) {
      var nm = R.fileName(p), url = urls[p], img = R.IMAGE_EXT.test(p) && !/\.(heic|heif)$/i.test(p);
      if (!url) return '<span class="gal-item gal-missing" title="' + esc(nm) + '">Unavailable</span>';
      return '<a class="gal-item' + (img ? '' : ' gal-file') + '" href="' + esc(url) + '" target="_blank" rel="noopener" title="' + esc(captions[p] || nm) + '">' + (img ? '<img src="' + esc(url) + '" alt="' + esc(captions[p] || nm) + '" loading="lazy">' : '<span>' + esc(nm) + '</span>') + '</a>';
    }).join('') + '</div>';
  }

  /* ---------------- actions ---------------- */
  async function move(to, btn) {
    var id = idFromHash(), body = { id: id, status: to }, link = $('pvUrl');
    if (to === 'preview_ready' && link && link.value.trim()) body.preview_url = link.value.trim();
    U.busy(btn, true, 'Saving…');
    var r = await SS.api('admin-update-request', body);
    U.busy(btn, false);
    if (!r.ok) { U.showMsg($('rdMsg'), r.data.error || 'That didn\'t update. Please try again.', 'warn'); if (r.data.fields && r.data.fields.preview_url) link.focus(); return; }
    U.toast('Moved to ' + R.statusLabel(to) + '. The client has an email.', 'ok');
    await U.refresh();
  }
  async function saveLink(form) {
    var btn = form.querySelector('button'), id = idFromHash();
    U.busy(btn, true, 'Saving…');
    var r = await SS.api('admin-update-request', { id: id, preview_url: $('pvUrl').value.trim() });
    U.busy(btn, false);
    if (!r.ok) { U.showMsg($('rdMsg'), r.data.error || 'That link didn\'t save.', 'warn'); return; }
    var q = U.state.requests.filter(function (x) { return x.id === id; })[0]; if (q) q.preview_url = r.data.preview_url;
    U.showMsg($('rdMsg'), 'Preview link saved.', 'ok');
  }
  async function reply(form) {
    var ta = $('rdBody'), v = ta.value.trim(), btn = form.querySelector('button'), id = idFromHash();
    if (!v) { ta.focus(); return; }
    U.busy(btn, true, 'Sending…');
    var r = await SS.api('request-thread', { request_id: id, action: 'post', body: v });
    U.busy(btn, false);
    if (!r.ok) { U.showMsg($('rdMsg'), r.data.error || 'That didn\'t send.', 'warn'); return; }
    ta.value = ''; U.toast('Reply sent. The client has an email.', 'ok');
    await loadThread(id);
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest('#requestsRoot')) return;
    var f = t.closest('[data-rq-filter]'); if (f) { filter = f.getAttribute('data-rq-filter'); renderList(); var nb = document.querySelector('[data-rq-filter="' + filter + '"]'); if (nb) nb.focus(); return; }
    var m = t.closest('[data-move]'); if (m) move(m.getAttribute('data-move'), m);
  });
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'rqSearch') return;
    query = e.target.value.trim();
    var pos = e.target.selectionStart; renderList();
    var s = $('rqSearch'); s.focus(); s.setSelectionRange(pos, pos);
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id === 'pvForm') { e.preventDefault(); saveLink(e.target); }
    if (e.target.id === 'rdReply') { e.preventDefault(); reply(e.target); }
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.requests = { show: function () { var id = idFromHash(); if (id) renderDetail(id); else renderList(); } };
})();
