/* Website changes: the 2 small updates a month, as the site publishes them.
     #/changes        how many are left this month, what needs the client, and every request with its status
     #/changes/new    the request form (plain forms and the guided editors)
     #/changes/<id>   one request: its status steps, the preview to approve, the details and the notes
   The status words are the backend's state machine (portal/lib/plan-core.js): Received, In progress,
   Preview ready, Approved, Live; a request waiting for a later month reads Queued. A third small update
   in a month is still accepted: it waits for the first month with room, and the client is told so. */
(function () {
  'use strict';
  var SS = window.SS, C = window.SSC, P = window.SSPlanCore, R = window.SSRequestCore, esc = SS.esc;

  // The request types offered today. Fields match netlify/lib/validate.js word for word.
  var TYPES = {
    text_edit: { label: 'Change words on a page', sub: 'A heading, a sentence, a service description', fields: [
      { k: 'page', label: 'Which page or section?', req: true, max: 200 },
      { k: 'change', label: 'What should it say?', req: true, max: 3000, area: true }] },
    pricing_change: { label: 'Change a price', sub: 'One price that should be different', fields: [
      { k: 'item', label: 'Which item or service?', req: true, max: 200 },
      { k: 'old_price', label: 'What the price is now', max: 60 },
      { k: 'new_price', label: 'What it should be', req: true, max: 60 }] },
    hours_update: { label: 'Update my hours', sub: 'Your week and any holidays', editor: true },
    price_list: { label: 'Price list or menu', sub: 'Several items at once, one row each', editor: true },
    special: { label: 'Post a special', sub: 'A deal or an event, with its dates', editor: true },
    photo_drop: { label: 'Add new photos', sub: 'Photos with a caption and where each goes', editor: true },
    other: { label: 'Something else', sub: 'Any other small update', fields: [
      { k: 'description', label: 'Describe what you need', req: true, max: 3000, area: true }] },
    fix_request: { label: 'Fix something broken', sub: 'A broken link, a typo, a page that won\'t load', free: true, fields: [
      { k: 'page', label: 'Which page or part of the site?', req: true, max: 200 },
      { k: 'broken', label: 'What\'s broken?', req: true, max: 2000, area: true },
      { k: 'expected', label: 'What should happen instead?', max: 1000, area: true }] },
    bigger_change: { label: 'Something bigger', sub: 'A new page, a redesign or a new feature', free: true, quote: true, fields: [
      { k: 'what', label: 'What would you like? A new page, a redesign or a new feature', req: true, max: 3000, area: true }] }
  };
  var COUNTING = ['text_edit', 'pricing_change', 'hours_update', 'price_list', 'special', 'photo_drop', 'other'];
  var NOT_COUNTING = ['fix_request', 'bigger_change'];
  var OLD = { menu_update: 'Menu update', product_change: 'Product change', blog_post: 'Blog post', portal_service: 'Portal help' };
  var ICONS = {
    text_edit: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
    pricing_change: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    hours_update: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    price_list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r=".6"/><circle cx="3.5" cy="12" r=".6"/><circle cx="3.5" cy="18" r=".6"/>',
    special: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6L12 16.7 6.6 19.6l1.1-6L3.2 9.4l6.1-.8z"/>',
    photo_drop: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/>',
    other: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    fix_request: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    bigger_change: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>'
  };
  var MAX_FILES = 3, MAX_BYTES = 8 * 1024 * 1024;
  var st = { filter: 'open', type: null, reviewing: null, token: null, done: null, current: null, poll: null };

  function typeLabel(t) { return TYPES[t] ? TYPES[t].label : OLD[t] || 'Request'; }
  function history() { return C.state.history || []; }
  function ro() { return C.state.readOnly; }
  function ic(k) { return '<span class="tc-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[k] || ICONS.other) + '</svg></span>'; }
  function route() {
    var m = (location.hash || '').match(/^#\/changes\/([^/?]+)/);
    return m ? m[1] : null;
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : null; }
  function todayLocal() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // This month's allowance: the server's (it reads Sunstead's goodwill extras too), else counted here.
  async function allowance() {
    try { var d = await C.data('home'); if (d.allowance) return d.allowance; } catch (e) { /* count below */ }
    var a = P.allowance({ requests: history() });
    a.line = P.allowanceLine(a);
    a.queued = a.queued.map(function (q) { return { id: q.id, title: q.title, month: P.requestMonth(q) }; });
    return a;
  }

  function meter(a, big) {
    var segs = '';
    for (var i = 0; i < a.limit; i++) segs += '<i class="' + (i < a.used ? 'on' : '') + '"></i>';
    return '<div class="allow' + (big ? ' is-big' : '') + '"><div class="allow-line"><b>' + esc(a.line) + '</b><span class="allow-segs" aria-hidden="true">' + segs + '</span></div>' +
      '<p class="allow-help">' + (a.left ? 'Send one whenever you need it.' : 'Anything new waits for ' + esc(C.monthName(P.addMonths(a.month, 1), true)) + ' and starts then.') +
      ' Fixes never count, and bigger work is quoted before anything starts.' + (a.extra ? ' This month includes ' + a.extra + ' extra from Sunstead.' : '') + '</p>' +
      (a.queued && a.queued.length ? '<p class="allow-queue">' + a.queued.length + ' ' + C.plural(a.queued.length, 'change') + ' waiting for ' + esc(C.monthName(a.queued[0].month, true)) + ': ' + a.queued.map(function (q) { return '<a href="#/changes/' + esc(q.id) + '">' + esc(q.title) + '</a>'; }).join(', ') + '.</p>' : '') + '</div>';
  }

  // Five quiet steps under each request in the list.
  function miniTrack(q) {
    var idx = R.STATUSES.indexOf(q.status);
    return '<span class="mtrack" aria-hidden="true">' + R.STATUSES.map(function (s, i) { return '<i class="' + (i < idx ? 'done' : i === idx ? 'now' : '') + '"></i>'; }).join('') + '</span>';
  }

  /* ---------------- list ---------------- */
  async function showList(el) {
    stopPoll(); window.SSShell.setSub(null);
    var actions = ro() ? '' : '<a class="btn" href="#/changes/new">' + C.icon('plus') + 'Request a change</a>';
    var top = C.head({ title: 'Website changes', sub: 'Your plan includes up to 2 small updates a month: hours, a price, a photo, a service, a special, words on a page.', actions: actions });
    el.innerHTML = top + C.skeleton(4);
    var a = await allowance();
    var list = history();
    var needs = list.filter(function (q) { return q.status === 'preview_ready'; });
    var counts = { open: list.filter(function (q) { return q.status !== 'done'; }).length, live: list.filter(function (q) { return q.status === 'done'; }).length, all: list.length };
    var shown = list.filter(function (q) { return st.filter === 'all' ? true : st.filter === 'live' ? q.status === 'done' : q.status !== 'done'; });
    var rows = shown.length ? '<ul class="items req-list">' + shown.map(function (q) {
      return '<li class="item"><a class="item-main" href="#/changes/' + esc(q.id) + '"><b>' + esc(q.title) + '</b><span class="item-meta">' + esc(typeLabel(q.type)) + ' · sent ' + esc(C.day(q.created_at)) +
        (q.counts_toward_allowance === false || !P.counts(q.type) ? ' · doesn\'t count' : '') + '</span></a><span class="item-side">' + C.statusPill(q) + miniTrack(q) + '</span></li>';
    }).join('') + '</ul>' : C.empty(st.filter === 'live' ? 'Nothing live yet' : st.filter === 'open' ? 'Nothing open right now' : 'No changes yet',
      st.filter === 'open' && !ro() ? 'Need something on your site changed? It takes about a minute.' : '', st.filter === 'open' && !ro() ? '<a class="btn btn-ghost btn-sm" href="#/changes/new">Request a change</a>' : '');
    el.innerHTML = top +
      C.panel({ id: 'chAllow', cls: 'allow-panel', body: meter(a, true) }) +
      (needs.length ? '<section class="panel needs" aria-label="Waiting for you">' + needs.map(function (q) {
        return '<a class="needs-row" href="#/changes/' + esc(q.id) + '"><span class="pill s-preview_ready">Preview ready</span><b>' + esc(q.title) + '</b><span class="needs-go">Look it over' + C.icon('arrow') + '</span></a>';
      }).join('') + '</section>' : '') +
      C.panel({ id: 'chList', title: 'Your requests', action: '<div class="seg-filter" role="group" aria-label="Show">' +
        [['open', 'Open'], ['live', 'Live'], ['all', 'All']].map(function (f) { return '<button type="button" data-chfilter="' + f[0] + '" aria-pressed="' + (st.filter === f[0]) + '">' + f[1] + ' <span class="count">' + counts[f[0]] + '</span></button>'; }).join('') + '</div>',
        body: rows });
  }

  /* ---------------- new request ---------------- */
  function typeCard(k) {
    var t = TYPES[k], on = st.type === k;
    return '<button type="button" class="type-card" role="radio" aria-checked="' + on + '" data-type="' + k + '">' + ic(k) + '<b>' + esc(t.label) + '</b><span>' + esc(t.sub) + '</span></button>';
  }
  function countLine(a) {
    var t = TYPES[st.type];
    if (!t) return '';
    if (t.quote) return '<p class="form-count free">This doesn\'t use one of your 2 changes. Sunstead replies with a quote before any work starts.</p>';
    if (t.free) return '<p class="form-count free">Fixes never count toward your 2 changes.</p>';
    if (a.left > 0) return '<p class="form-count">This will be change ' + (a.used + 1) + ' of ' + a.limit + ' for ' + esc(C.monthName(a.month, true)) + '.</p>';
    return '<p class="form-count full">You\'ve used both changes for ' + esc(C.monthName(a.month, true)) + '. You can still send this: it waits for ' + esc(C.monthName(P.addMonths(a.month, 1), true)) + ' and starts then.</p>';
  }
  function plainForm(t) {
    return t.fields.map(function (f) {
      var id = 'f_' + f.k;
      var input = f.area ? '<textarea id="' + id + '" name="' + f.k + '" maxlength="' + f.max + '"' + (f.req ? ' required' : '') + '></textarea>'
        : '<input id="' + id + '" name="' + f.k + '" maxlength="' + f.max + '"' + (f.req ? ' required' : '') + ' autocomplete="off">';
      return '<div class="field" data-field="' + f.k + '"><label for="' + id + '">' + esc(f.label) + (f.req ? '' : ' <span class="muted">(optional)</span>') + '</label>' + input + '<span class="err" id="err_' + f.k + '"></span></div>';
    }).join('') +
      '<div class="field"><span class="label">Files <span class="muted">(optional, up to 3)</span></span><label class="file-drop" for="reqFiles"><span>Photos or documents, 8 MB each.</span><input id="reqFiles" type="file" multiple accept="image/*,.pdf,.doc,.docx,.txt"></label><div class="file-list" id="reqFileList"></div></div>';
  }
  async function showNew(el) {
    stopPoll();
    if (ro() || !C.state.ent.changes) { location.hash = '#/changes'; return; }
    window.SSShell.setSub('New request');
    var a = await allowance();
    if (st.done) {
      var d = st.done; st.done = null;
      el.innerHTML = '<a class="back-link" href="#/changes">' + C.icon('back') + 'Website changes</a>' +
        '<section class="panel sent" aria-labelledby="sentTitle"><span class="sent-mark" aria-hidden="true">' + C.icon('check') + '</span><h1 id="sentTitle">Got it. Your request is in.</h1>' +
        '<p class="sent-title">' + esc(d.title) + '</p>' +
        '<p>' + (d.queued ? 'You\'d used both changes for ' + esc(C.monthName(P.monthOf(), true)) + ', so this one is <b>queued for ' + esc(d.queued_for) + '</b> and starts then. You\'ll get an email when it moves.'
          : d.counts === false ? 'It doesn\'t count toward your 2 changes. You\'ll get an email when it moves.' : 'It\'s marked <b>Received</b>. You\'ll get an email each time it moves, and a preview to approve when there is one.') + '</p>' +
        '<div class="actions"><a class="btn" href="#/changes/' + esc(d.id) + '">Follow this request</a><a class="btn btn-ghost" href="#/changes/new" data-another>Send another</a></div></section>';
      return;
    }
    el.innerHTML = '<a class="back-link" href="#/changes">' + C.icon('back') + 'Website changes</a>' +
      C.head({ title: 'Request a change', sub: 'Pick what you need. It takes about a minute, and you\'ll get an email each time it moves.' }) +
      '<div class="new-grid"><div class="new-main">' +
        '<fieldset class="types"><legend>Small updates <span class="muted">· count toward your 2 a month</span></legend><div class="type-grid" role="radiogroup" aria-label="Small updates">' + COUNTING.map(typeCard).join('') + '</div></fieldset>' +
        '<fieldset class="types"><legend>Never counts</legend><div class="type-grid" role="radiogroup" aria-label="Fixes and bigger work">' + NOT_COUNTING.map(typeCard).join('') + '</div></fieldset>' +
        '<form class="form panel req-form" id="reqForm" novalidate hidden></form>' +
      '</div><aside class="new-side">' + C.panel({ id: 'newAllow', title: 'This month', body: meter(a) }) + '</aside></div>';
    if (st.type) drawForm(a);
  }
  async function drawForm(a) {
    var form = document.getElementById('reqForm'), t = TYPES[st.type];
    if (!form || !t) return;
    a = a || await allowance();
    st.reviewing = null;
    document.querySelectorAll('.type-card').forEach(function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-type') === st.type)); });
    form.hidden = false;
    form.innerHTML = '<div class="rf-head"><h2>' + esc(t.label) + '</h2><p class="muted">' + esc((t.editor && window.SSEditors.HINTS[st.type]) || t.sub) + '</p>' + countLine(a) + '</div>' +
      '<div id="formErr" class="notice warn" role="alert" hidden></div>' +
      (t.editor ? '<div id="edHolder" class="ed-holder"></div><section id="edSummary" class="ed-summary" aria-labelledby="sumTitle" hidden></section>' : plainForm(t)) +
      '<div class="actions" id="edActions"><button class="btn" type="submit" id="submitBtn">' + (t.editor ? 'Review' : 'Send request') + '</button>' +
      '<span class="small muted">' + (t.editor ? 'You\'ll see a summary before anything is sent.' : 'Sunstead gets it right away.') + '</span></div>';
    if (t.editor) await window.SSEditors.render(st.type, document.getElementById('edHolder'), {});
  }

  function formErr(text) { var e = document.getElementById('formErr'); if (e) { e.textContent = text; e.hidden = !text; } }
  function token() {
    if (!st.token) st.token = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'tok-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    return st.token;
  }
  async function submit(type, details, files, btn) {
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Sending…';
    try {
      var paths = await C.uploadFiles(files);
      if (type === 'photo_drop') details.photos.forEach(function (p, i) { p.path = paths[i]; });
      var r = await SS.api('submit-request', { type: type, details: details, attachments: paths, client_token: token() });
      if (r.status === 422 && r.data.fields) {
        if (TYPES[type].editor) { editAgain(); window.SSEditors.showErrors(document.getElementById('edHolder'), r.data.fields); }
        else Object.keys(r.data.fields).forEach(function (k) { var w = document.querySelector('[data-field="' + k + '"]'); if (w) { w.classList.add('bad'); document.getElementById('err_' + k).textContent = r.data.fields[k]; } });
        formErr(r.data.error || 'Please fix the highlighted parts.'); return;
      }
      if (!r.ok) { if (TYPES[type].editor) editAgain(); formErr(r.data.error || 'That didn\'t go through. Please try again in a moment.'); return; }
      st.done = r.data; st.type = null; st.token = null; st.reviewing = null;
      C.forget('home'); window.SSData.reset('files');
      await C.loadHistory().catch(function () {});
      showNew(C.root('changes'));
      window.scrollTo(0, 0);
    } catch (err) {
      if (TYPES[type].editor) editAgain();
      formErr(err.message === 'upload' ? 'One of your files didn\'t upload. Try a smaller file, or a JPG, PNG or PDF.' : 'That didn\'t go through. Please try again in a moment.');
    } finally { if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = label; } }
  }
  function sendPlain(btn) {
    var t = TYPES[st.type], details = {}, bad = false;
    document.querySelectorAll('#reqForm .field').forEach(function (f) { f.classList.remove('bad'); });
    t.fields.forEach(function (f) {
      var v = (document.getElementById('f_' + f.k).value || '').trim();
      details[f.k] = v;
      document.getElementById('err_' + f.k).textContent = '';
      if (f.req && !v) { bad = true; document.querySelector('[data-field="' + f.k + '"]').classList.add('bad'); document.getElementById('err_' + f.k).textContent = 'Please fill this in so we know what to change.'; }
    });
    var files = Array.prototype.slice.call(document.getElementById('reqFiles').files || []);
    if (bad) { formErr('Almost there: fill in the highlighted boxes.'); var first = document.querySelector('#reqForm .bad input, #reqForm .bad textarea'); if (first) first.focus(); return; }
    if (files.length > MAX_FILES || files.some(function (f) { return f.size > MAX_BYTES; })) { formErr('Check your files: up to 3, each 8 MB or smaller.'); return; }
    formErr('');
    submit(st.type, details, files, btn);
  }
  function review() {
    var holder = document.getElementById('edHolder'), r = window.SSEditors.collect(st.type, holder);
    formErr('');
    if (!r.ok) {
      var first = window.SSEditors.showErrors(holder, r.errors);
      formErr('Almost there: check the highlighted parts.');
      if (first) first.scrollIntoView({ behavior: (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'center' });
      return;
    }
    window.SSEditors.showErrors(holder, {});
    st.reviewing = r;
    var box = document.getElementById('edSummary');
    box.innerHTML = '<h3 id="sumTitle">Here\'s what you\'re sending</h3><p class="small muted">' + esc(r.title || '') + (r.files.length ? ' · ' + r.files.length + ' ' + C.plural(r.files.length, 'file') : '') + '</p>' +
      window.SSEditors.summary(st.type, r.details) +
      '<div class="actions"><button type="button" class="btn" id="confirmSend">Send request</button><button type="button" class="btn btn-ghost" id="editAgain">Change something</button></div>';
    box.hidden = false; holder.hidden = true; document.getElementById('edActions').hidden = true;
    box.scrollIntoView({ behavior: (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'start' });
    document.getElementById('confirmSend').focus({ preventScroll: true });
  }
  function editAgain() {
    st.reviewing = null; st.token = null;
    var box = document.getElementById('edSummary'), holder = document.getElementById('edHolder');
    if (box) box.hidden = true; if (holder) holder.hidden = false;
    var acts = document.getElementById('edActions'); if (acts) acts.hidden = false;
  }

  /* ---------------- one request ---------------- */
  function stopPoll() { if (st.poll) { clearInterval(st.poll); st.poll = null; } }
  async function showOne(el, id) {
    stopPoll();
    var q = history().filter(function (r) { return r.id === id; })[0];
    if (!q) {
      el.innerHTML = C.skeleton(5);
      var r = await SS.client.from('requests').select('id,title,type,status,details,attachments,preview_url,approved_at,created_at,updated_at').eq('id', id).maybeSingle();
      q = r.data;
      if (!q) { el.innerHTML = '<a class="back-link" href="#/changes">' + C.icon('back') + 'Website changes</a>' + C.empty('We couldn\'t find that request', '<a class="link" href="#/changes">See all your requests</a>.'); return; }
    }
    st.current = q;
    window.SSShell.setSub(q.title.length > 42 ? q.title.slice(0, 40) + '…' : q.title);
    var thread = [];
    try { thread = await window.SSData.thread(id); } catch (e) { thread = null; }
    if (st.current !== q) return;
    draw(el, q, thread);
    if (!ro()) st.poll = setInterval(refreshThread, 30000);
  }

  function draw(el, q, thread) {
    var steps = R.timeline(q, thread || []), acts = R.clientActions(q.status), preview = safeUrl(q.preview_url);
    var word = P.statusWord(q), queuedNote = word === 'Queued' ? '<div class="notice"><b>Queued for ' + esc(C.monthName(P.requestMonth(q), true)) + '.</b> You\'d used both changes for the month you sent it, so it starts on the 1st. Nothing for you to do.</div>' : '';
    el.innerHTML = '<a class="back-link" href="#/changes">' + C.icon('back') + 'Website changes</a>' +
      '<section class="panel rd" aria-labelledby="rdTitle"><div class="rd-head"><div><h1 id="rdTitle">' + esc(q.title) + '</h1><p class="ph-meta">' + esc(typeLabel(q.type)) + '</p>' +
        '<p class="ph-sub">Sent ' + esc(C.day(q.created_at)) + ' · reference ' + esc(q.id.slice(0, 8)) + (q.counts_toward_allowance === false || !P.counts(q.type) ? ' · doesn\'t count toward your 2 changes' : '') + '</p></div>' + C.statusPill(q) + '</div>' +
        queuedNote +
        '<ol class="steps" aria-label="Progress">' + steps.map(function (s) {
          return '<li class="step ' + s.state + '"' + (s.state === 'current' ? ' aria-current="step"' : '') + '><span class="step-dot" aria-hidden="true">' + (s.state === 'done' ? C.icon('check') : '') + '</span><b>' + esc(s.label) + '</b>' +
            '<span class="step-note">' + (s.state === 'skipped' ? 'Not needed' : s.at ? esc(C.when(s.at)) : esc(s.note)) + '</span></li>';
        }).join('') + '</ol></section>' +
      (preview && ['preview_ready', 'approved', 'done'].indexOf(q.status) !== -1 ? previewCard(q, preview, acts) : '') +
      '<div class="grid-main">' +
        C.panel({ id: 'rdDet', title: 'What you asked for', body: R.describe(q.type, q.details).map(function (sec) {
          return '<div class="sum-sec"><h4>' + esc(sec.heading) + '</h4><ul>' + sec.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></div>';
        }).join('') + '<div id="rdGallery"></div>' }) +
        C.panel({ id: 'rdNotes', title: 'Notes', sub: 'Questions and updates on this request.', body: '<ol class="thread" id="rdThread" aria-live="polite">' + threadHtml(thread) + '</ol>' +
          (ro() ? '' : '<form class="form thread-form" id="rdComment" novalidate><label class="sr-only" for="rdBody">Write a note</label>' +
          '<textarea id="rdBody" maxlength="4000" rows="3" placeholder="Ask a question or add something Sunstead should know…"></textarea>' +
          '<div class="notice warn" id="rdErr" role="alert" hidden></div>' +
          '<div class="actions"><button class="btn btn-sm" type="submit" id="rdSend">Send note</button><span class="small muted">Sunstead gets an email.</span></div></form>') }) +
      '</div>';
    gallery(q);
  }
  function previewCard(q, url, acts) {
    var waiting = acts.approve && !ro();
    return '<section class="panel preview-card" aria-labelledby="pvTitle"><div class="panel-head"><div><h2 id="pvTitle">' +
      (acts.approve ? 'Your preview is ready to look over' : q.status === 'approved' ? 'You approved this preview' : 'The preview that went live') + '</h2>' +
      (q.approved_at ? '<p class="panel-sub">Approved ' + esc(C.day(q.approved_at)) + '</p>' : acts.approve ? '<p class="panel-sub">Nothing goes live until you approve it.</p>' : '') + '</div>' +
      '<a class="btn btn-ghost btn-sm" href="' + esc(url) + '" target="_blank" rel="noopener">Open in a new tab' + C.icon('ext') + '</a></div>' +
      (waiting ? '<div class="pv-decide"><div class="actions"><button type="button" class="btn" data-approve>Approve and put it live</button><button type="button" class="btn btn-ghost" data-tweaks-open>Ask for changes</button></div>' +
        '<form class="form" id="pvTweaks" hidden novalidate><div class="field"><label for="pvNote">What should change?</label><textarea id="pvNote" maxlength="4000" rows="3"></textarea></div>' +
        '<div class="notice warn" id="pvErr" role="alert" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Send</button><button class="btn btn-ghost btn-sm" type="button" data-tweaks-cancel>Cancel</button></div></form></div>' : '') +
      '<div class="pv-frame"><iframe src="' + esc(url) + '" title="Preview of ' + esc(q.title) + '" loading="lazy" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer"></iframe></div>' +
      '<p class="small muted">If the preview stays blank here, open it in a new tab.</p></section>';
  }
  function threadHtml(thread) {
    if (thread === null) return '<li class="muted small">The notes didn\'t load. Refresh to try again.</li>';
    if (!thread.length) return '<li class="muted small">No notes yet.' + (ro() ? '' : ' Anything you add here goes straight to Sunstead.') + '</li>';
    return thread.map(function (m) {
      var who = m.from_sunstead ? 'Sunstead' : (m.author_name || 'You');
      if (m.kind === 'status') return '<li class="t-status"><span>' + esc(who) + ' moved this to <b>' + esc(R.statusLabel(m.meta && m.meta.to)) + '</b></span><time>' + esc(C.when(m.created_at)) + '</time></li>';
      var tag = m.kind === 'approve' ? '<span class="pill s-approved">Approved</span> ' : m.kind === 'tweaks' ? '<span class="pill s-in_progress">Changes asked for</span> ' : '';
      return '<li class="t-msg' + (m.from_sunstead ? ' theirs' : ' mine') + '"><div class="t-head"><b>' + esc(who) + '</b><time>' + esc(C.when(m.created_at)) + '</time></div>' + (tag || m.body ? '<p>' + tag + esc(m.body) + '</p>' : '') + '</li>';
    }).join('');
  }
  async function refreshThread() {
    if (!st.current || document.hidden) return;
    try { var t = await window.SSData.thread(st.current.id); var el = document.getElementById('rdThread'); if (el) el.innerHTML = threadHtml(t); } catch (e) { /* keep */ }
  }
  async function gallery(q) {
    var holder = document.getElementById('rdGallery'), files = q.attachments || [];
    if (!holder || !files.length) return;
    var urls = await window.SSData.signedUrls(files).catch(function () { return {}; });
    var captions = {};
    ((q.details && q.details.photos) || []).forEach(function (p) { captions[p.path] = (p.caption ? p.caption + ' · ' : '') + p.placement; });
    holder.innerHTML = '<h4 class="gal-title">Attachments (' + files.length + ')</h4><div class="gallery">' + files.map(function (p) {
      var name = R.fileName(p), url = urls[p], img = R.IMAGE_EXT.test(p) && !/\.(heic|heif)$/i.test(p);
      if (!url) return '<span class="gal-item gal-missing" title="' + esc(name) + '">Unavailable</span>';
      return '<a class="gal-item' + (img ? '' : ' gal-file') + '" href="' + esc(url) + '" target="_blank" rel="noopener" title="' + esc(captions[p] || name) + '">' +
        (img ? '<img src="' + esc(url) + '" alt="' + esc(captions[p] || name) + '" loading="lazy">' : '<span class="gal-ext">' + esc((name.split('.').pop() || 'file').toUpperCase().slice(0, 4)) + '</span>') +
        '<span class="gal-name">' + esc(captions[p] || name) + '</span></a>';
    }).join('') + '</div>';
  }
  async function decide(action, note, btn) {
    btn.disabled = true;
    var r = await SS.api('request-thread', { request_id: st.current.id, action: action, body: note || '' });
    btn.disabled = false;
    if (!r.ok) {
      if (r.status === 409) { window.SSShell.toast(r.data.error, 'warn'); await reload(); return; }
      var e = document.getElementById(action === 'tweaks' ? 'pvErr' : 'rdErr'); if (e) { e.textContent = r.data.error || 'That didn\'t go through. Please try again.'; e.hidden = false; }
      return;
    }
    window.SSShell.toast(action === 'approve' ? 'Approved. Sunstead puts it live and emails you.' : 'Sent. Sunstead is back on it.', 'ok');
    await reload();
  }
  async function reload() {
    var id = st.current && st.current.id;
    await C.loadHistory().catch(function () {});
    if (id && route() === id) showOne(C.root('changes'), id);
  }

  /* ---------------- events ---------------- */
  document.addEventListener('click', function (e) {
    if (window.SSShell.current() !== 'changes') return;
    var t = e.target;
    var f = t.closest('[data-chfilter]'); if (f) { st.filter = f.getAttribute('data-chfilter'); showList(C.root('changes')); return; }
    var ty = t.closest('.type-card[data-type]');
    if (ty) { st.type = ty.getAttribute('data-type'); st.token = null; drawForm().then(function () { var form = document.getElementById('reqForm'); form.scrollIntoView({ behavior: (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'start' }); var first = form.querySelector('input:not([type=file]),select,textarea'); if (first) first.focus({ preventScroll: true }); }); return; }
    if (t.closest('[data-another]')) { e.preventDefault(); st.done = null; showNew(C.root('changes')); window.scrollTo(0, 0); return; }
    if (t.closest('#confirmSend')) { var r = st.reviewing; if (r) submit(st.type, JSON.parse(JSON.stringify(r.details)), r.files, t.closest('#confirmSend')); return; }
    if (t.closest('#editAgain')) { editAgain(); return; }
    var ap = t.closest('[data-approve]'); if (ap) { decide('approve', '', ap); return; }
    if (t.closest('[data-tweaks-open]')) { document.getElementById('pvTweaks').hidden = false; document.getElementById('pvNote').focus(); return; }
    if (t.closest('[data-tweaks-cancel]')) { document.getElementById('pvTweaks').hidden = true; }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id !== 'reqFiles') return;
    var files = Array.prototype.slice.call(e.target.files || []), problem = '';
    if (files.length > MAX_FILES) problem = 'Up to 3 files. Remove one to continue.';
    files.forEach(function (f) { if (f.size > MAX_BYTES) problem = '“' + f.name + '” is larger than 8 MB. Try a smaller copy.'; });
    document.getElementById('reqFileList').innerHTML = files.map(function (f) { return '<div><span>' + esc(f.name) + '</span><span class="muted">' + Math.max(1, Math.round(f.size / 1024)) + ' KB</span></div>'; }).join('') + (problem ? '<div class="err">' + esc(problem) + '</div>' : '');
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id === 'reqForm') { e.preventDefault(); if (ro()) return; var btn = document.getElementById('submitBtn'); if (TYPES[st.type].editor) review(); else sendPlain(btn); }
    if (e.target.id === 'rdComment') {
      e.preventDefault();
      var ta = document.getElementById('rdBody'), err = document.getElementById('rdErr'), b = document.getElementById('rdSend'), v = ta.value.trim();
      err.hidden = true;
      if (!v) { err.textContent = 'Write a note first.'; err.hidden = false; ta.focus(); return; }
      b.disabled = true; b.textContent = 'Sending…';
      SS.api('request-thread', { request_id: st.current.id, action: 'post', body: v }).then(function (r) {
        b.disabled = false; b.textContent = 'Send note';
        if (!r.ok) { err.textContent = r.data.error || 'That didn\'t send. Please try again.'; err.hidden = false; return; }
        ta.value = ''; window.SSShell.toast('Note sent to Sunstead', 'ok'); refreshThread();
      });
    }
    if (e.target.id === 'pvTweaks') {
      e.preventDefault();
      var note = document.getElementById('pvNote').value.trim(), pe = document.getElementById('pvErr');
      if (!note) { pe.textContent = 'Say what should change so Sunstead gets it right.'; pe.hidden = false; return; }
      decide('tweaks', note, e.target.querySelector('button[type="submit"]'));
    }
  });
  document.addEventListener('ss:view', function (e) { if (e.detail.view !== 'changes') stopPoll(); });
  document.addEventListener('ss:history', function () { if (window.SSShell.current() === 'changes' && !route()) showList(C.root('changes')); });

  window.SSViews.changes = {
    show: function () {
      var el = C.root('changes'), r = route();
      if (r === 'new') return showNew(el);
      if (r) return showOne(el, r);
      return showList(el);
    }
  };
})();
