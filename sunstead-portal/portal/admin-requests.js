/* Owner view: the request queue (#/requests) and one request's page (#/requests/<id>).
   Everything the old owner page could do with a request is here: move it through the statuses,
   set the preview link, read the details and files, and reply on its thread. */
(function () {
  'use strict';
  var SS = window.SS, A = window.SSAdminCore, R = window.SSRequestCore, U = window.SSA, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var filter = 'open', query = '';
  var FILTERS = [['open', 'Open'], ['overdue', 'Overdue'], ['preview_ready', 'Waiting on client'], ['approved', 'Approved'], ['done', 'Done'], ['all', 'All']];
  var TYPE_LABELS = { menu_update: 'Menu update', pricing_change: 'Pricing change', product_change: 'Product change', fix_request: 'Fix request', blog_post: 'Blog post', portal_service: 'Portal help', other: 'Something else', hours_update: 'Hours update', price_list: 'Price list', special: 'Special', photo_drop: 'Photo drop' };

  function idFromHash() { var m = (location.hash || '').match(/^#\/requests\/([0-9a-f-]{36})$/i); return m ? m[1].toLowerCase() : null; }
  function when(iso) { return iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; }
  function planLookup() { var m = {}; ((U.state && U.state.clients) || []).forEach(function (c) { m[c.id] = c.plan; }); return m; }
  function matches(r, now) {
    if (filter === 'open') return r.status === 'submitted' || r.status === 'in_progress' || r.status === 'approved';
    if (filter === 'overdue') return A.isOverdue(r, now, planLookup());
    if (filter === 'all') return true;
    return r.status === filter;
  }
  function statusRight(r, now) {
    return (r.details && r.details.urgent ? U.pill('URGENT', 'urgent') + ' ' : '') + (A.isOverdue(r, now, planLookup()) ? U.pill('Overdue', 'inactive') + ' ' : '') + U.pill(R.statusLabel(r.status), r.status);
  }

  /* ---------------- the queue ---------------- */
  function renderList() {
    var st = U.state, now = new Date(), rs = A.requestStats(st.requests, now, planLookup());
    window.SSShell.setSub(null);
    var counts = {}; FILTERS.forEach(function (f) { counts[f[0]] = st.requests.filter(function (r) { var o = filter; filter = f[0]; var ok = matches(r, now); filter = o; return ok; }).length; });
    var q = query.toLowerCase();
    var rows = st.requests.filter(function (r) { return matches(r, now) && (!q || r.title.toLowerCase().indexOf(q) !== -1 || U.name(r.account_id).toLowerCase().indexOf(q) !== -1); })
      .sort(function (a, b) { return filter === 'done' || filter === 'all' ? Date.parse(b.created_at) - Date.parse(a.created_at) : Date.parse(a.created_at) - Date.parse(b.created_at); });
    $('requestsRoot').innerHTML =
      U.head('Requests', 'Request queue', 'Everything clients have asked for, oldest open work first. Anything open past its plan\'s turnaround is flagged.', null, 'rqTitle') +
      '<section class="tiles adm-tiles" aria-label="Request numbers">' +
        U.tile('Open requests', String(rs.open), { text: 'Sunstead\'s move', dir: 'flat' }) +
        U.tile('Open past turnaround', String(rs.overdue), rs.overdue ? { text: 'Needs attention', dir: 'down' } : { text: 'None — nicely done', dir: 'up' }) +
        U.tile('Waiting on clients', String(rs.waiting), { text: 'Previews to approve', dir: 'flat' }) +
        U.tile('Done this week', String(rs.doneWeek), A.change(rs.doneWeek, rs.donePrevWeek, null, 'last week')) +
      '</section>' +
      '<section class="card" aria-labelledby="rqListTitle">' + U.cardHead('Queue', FILTERS.filter(function (f) { return f[0] === filter; })[0][1] + ' requests', null, null, 'rqListTitle') +
        '<div class="adm-tools"><div class="seg" role="tablist" aria-label="Filter requests">' + FILTERS.map(function (f) {
          return '<button type="button" role="tab" class="seg-btn" aria-selected="' + (filter === f[0]) + '" data-rq-filter="' + f[0] + '">' + esc(f[1]) + ' <span class="muted">' + counts[f[0]] + '</span></button>';
        }).join('') + '</div><label class="files-search"><span class="sr-only">Search requests</span><input type="search" id="rqSearch" placeholder="Search requests or clients" value="' + esc(query) + '" autocomplete="off"></label></div>' +
        U.list(rows.map(function (r) {
          return U.row({ href: '#/requests/' + r.id, name: r.title, avatar: U.name(r.account_id), meta: U.name(r.account_id) + ' · ' + (TYPE_LABELS[r.type] || 'Request') + ' · ' + (r.status === 'done' ? 'done ' + SS.fmtDate(r.updated_at) : 'open ' + A.ageLabel(A.requestAge(r, now))), right: statusRight(r, now) });
        }), filter === 'open' ? ['Queue is clear', 'Nothing is waiting on Sunstead right now.'] : ['Nothing here', 'No requests match this filter.']) +
      '</section>';
  }

  /* ---------------- one request ---------------- */
  async function renderDetail(id) {
    var st = U.state, r = st.requests.filter(function (x) { return x.id === id; })[0], now = new Date();
    if (!r) {
      $('requestsRoot').innerHTML = '<a class="link small back-link" href="#/requests">← Request queue</a>' + U.emptyState('Request not found', 'It may have been removed. Go back to the queue.');
      window.SSShell.setSub('Not found'); return;
    }
    window.SSShell.setSub(r.title.length > 42 ? r.title.slice(0, 40) + '…' : r.title);
    var client = st.names[r.account_id] || {};
    var mv = function (to, label, ghost) { return '<button class="btn btn-sm' + (ghost ? ' btn-ghost' : '') + '" type="button" data-move="' + to + '">' + esc(label) + '</button>'; };
    var next = {
      submitted: mv('in_progress', 'Mark In progress'),
      in_progress: mv('preview_ready', 'Send preview to client') + mv('done', 'Mark Done', true),
      preview_ready: mv('approved', 'Mark Approved', true) + mv('in_progress', 'Back to In progress', true),
      approved: mv('done', 'Mark Done'),
      done: mv('in_progress', 'Reopen', true)
    }[r.status] || '';
    $('requestsRoot').innerHTML =
      '<a class="link small back-link" href="#/requests">← Request queue</a>' +
      '<section class="card" aria-labelledby="rdTitle"><div class="detail-head">' + U.avatar(client.business_name || client.email, 'lg') +
        '<div class="detail-text"><span class="eyebrow">' + esc(TYPE_LABELS[r.type] || 'Request') + '</span><h1 id="rdTitle">' + esc(r.title) + '</h1>' +
        '<p class="adm-desc"><a class="link" href="#/clients/' + esc(r.account_id) + '">' + esc(U.name(r.account_id)) + '</a> · sent ' + esc(SS.fmtDate(r.created_at)) + (r.status === 'done' ? '' : ' · open ' + esc(A.ageLabel(A.requestAge(r, now)))) + '</p></div>' +
        '<div class="detail-right">' + statusRight(r, now) + '</div></div>' +
        '<ol class="steps" aria-label="Progress" id="rdSteps"></ol></section>' +
      '<section class="card" aria-labelledby="mvTitle">' + U.cardHead('Next step', 'Move it along', r.status === 'preview_ready' ? 'Waiting for the client to approve or ask for tweaks.' : 'The client gets an email each time it moves.', null, 'mvTitle') +
        '<form class="form adm-preview" id="pvForm" novalidate><div class="field"><label for="pvUrl">Preview link</label><input id="pvUrl" type="url" inputmode="url" placeholder="https://deploy-preview-…netlify.app/" value="' + esc(r.preview_url || '') + '" aria-describedby="pvHint"></div>' +
        '<button class="btn btn-ghost btn-sm" type="submit">Save link</button><span class="hint" id="pvHint">Needed before "Send preview to client". The client sees it inside their portal.</span></form>' +
        '<div class="actions" style="margin-top:16px">' + next + '</div><div class="notice" id="rdMsg" hidden></div></section>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="dtTitle">' + U.cardHead('Brief', 'What they asked for', null, null, 'dtTitle') +
          R.describe(r.type, r.details).map(function (sec) { return '<div class="sum-sec"><h4>' + esc(sec.heading) + '</h4><ul>' + sec.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></div>'; }).join('') +
          '<div id="rdFiles"></div></section>' +
        '<section class="card thread-card" aria-labelledby="thTitle">' + U.cardHead('Conversation', 'Notes on this request', 'The client gets an email when you reply.', null, 'thTitle') +
          '<ol class="thread" id="rdThread"><li><div class="skeleton" style="width:60%"></div></li></ol>' +
          '<form class="form thread-form" id="rdReply" novalidate><label for="rdBody">Reply to the client</label><textarea id="rdBody" rows="3" maxlength="4000"></textarea>' +
          '<div class="actions"><button class="btn btn-sm" type="submit">Send reply</button></div></form></section>' +
      '</div>';
    var thread = await loadThread(id);
    if (idFromHash() !== id) return;
    $('rdSteps').innerHTML = R.timeline(r, thread || []).map(function (s) {
      return '<li class="step ' + s.state + '"' + (s.state === 'current' ? ' aria-current="step"' : '') + '><span class="step-dot" aria-hidden="true"></span><b>' + esc(s.label) + '</b><span class="small muted">' + (s.state === 'skipped' ? 'Not needed' : s.at ? esc(when(s.at)) : esc(s.note)) + '</span></li>';
    }).join('');
    files(r);
  }
  async function loadThread(id) {
    var res = await SS.client.from('request_messages').select('id,kind,body,meta,author_name,from_sunstead,created_at').eq('request_id', id).order('created_at', { ascending: true }).limit(500);
    var el = $('rdThread'); if (!el) return null;
    if (res.error) { el.innerHTML = '<li class="notice warn">The conversation didn\'t load.</li>'; return null; }
    el.innerHTML = res.data.length ? res.data.map(function (m) {
      var who = m.from_sunstead ? 'Sunstead' : m.author_name;
      if (m.kind === 'status') return '<li class="t-status"><span>' + esc(who) + ' moved this to <b>' + esc(R.statusLabel(m.meta && m.meta.to)) + '</b></span><time>' + esc(when(m.created_at)) + '</time></li>';
      var tag = m.kind === 'approve' ? '<span class="pill approved">Approved</span> ' : m.kind === 'tweaks' ? '<span class="pill in_progress">Tweaks requested</span> ' : '';
      return '<li class="t-msg ' + (m.from_sunstead ? 'theirs' : 'mine') + '"><div class="t-head"><b>' + esc(who) + '</b><time>' + esc(when(m.created_at)) + '</time></div>' + (tag || m.body ? '<p>' + tag + esc(m.body) + '</p>' : '') + '</li>';
    }).join('') : '<li class="adm-empty small"><b>No notes yet</b><p class="small muted">Questions and replies about this request show here.</p></li>';
    return res.data;
  }
  async function files(r) {
    var holder = $('rdFiles'), list = r.attachments || [];
    if (!holder || !list.length) return;
    var res = await SS.client.storage.from('request-files').createSignedUrls(list, 3600);
    var urls = {}; ((res && res.data) || []).forEach(function (x) { if (x && x.signedUrl && !x.error) urls[x.path] = x.signedUrl; });
    var captions = {}; ((r.details && r.details.photos) || []).forEach(function (p) { captions[p.path] = (p.caption ? p.caption + ' · ' : '') + p.placement; });
    holder.innerHTML = '<h4 class="gal-title">Attachments <span class="muted small">(' + list.length + ')</span></h4><div class="gallery">' + list.map(function (p) {
      var nm = R.fileName(p), url = urls[p], img = R.IMAGE_EXT.test(p) && !/\.(heic|heif)$/i.test(p);
      if (!url) return '<span class="gal-item gal-missing" title="' + esc(nm) + '">Unavailable</span>';
      return '<a class="gal-item' + (img ? '' : ' gal-file') + '" href="' + esc(url) + '" target="_blank" rel="noopener" title="' + esc(captions[p] || nm) + '">' + (img ? '<img src="' + esc(url) + '" alt="' + esc(captions[p] || nm) + '" loading="lazy">' : '<span class="gal-ext">' + esc((nm.split('.').pop() || 'file').toUpperCase().slice(0, 4)) + '</span>') + '<span class="gal-name">' + esc(captions[p] || nm) + '</span></a>';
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
    var f = t.closest('[data-rq-filter]'); if (f) { filter = f.getAttribute('data-rq-filter'); renderList(); return; }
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
