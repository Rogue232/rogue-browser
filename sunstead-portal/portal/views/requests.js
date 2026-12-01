/* Requests view, Phase 2: the detail page for one request (#/requests/<id>) with its status timeline,
   preview approval, readable details, attachment gallery and comment thread; plus the Favourites and
   Specials calendar cards on the main Requests page. The form and history stay in dashboard.js.
   Every value from the database is escaped. Exposes window.SSViews.requests. */
(function () {
  'use strict';
  var SS = window.SS, R = window.SSRequestCore, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var LIST_CARDS = ['statsCard', 'favCard', 'specialsCard', 'requests', 'history'];
  var current = null, favs = {}, pollTimer = null;

  function app() { return window.SSApp; }
  function history() { return (app() && app().state.history) || []; }
  function idFromHash() {
    var m = (location.hash || '').match(/^#\/requests\/([0-9a-f-]{36})$/i);
    return m ? m[1].toLowerCase() : null;
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : null; }
  function typeLabel(t) { var T = app().TYPES[t]; return T ? T.label : 'Request'; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function when(iso) { return iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; }

  /* ---------------- favourites + specials (main Requests page) ---------------- */
  async function loadFavs() {
    try { var rows = await window.SSData.favorites(); favs = {}; rows.forEach(function (r) { favs[r.request_id] = true; }); } catch (e) { favs = {}; }
  }
  function renderFavCard() {
    var el = $('favCard'); if (!el) return;
    var list = history().filter(function (q) { return favs[q.id]; });
    if (!list.length) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = '<div class="card-head"><div><span class="eyebrow">Favourites</span><h2 id="favTitle" style="margin-top:6px">Send one again</h2><p class="muted small" style="margin-top:6px">Requests you starred. One tap fills in the form with the same details.</p></div></div>' +
      '<ul class="fav-list">' + list.slice(0, 8).map(function (q) {
        var again = R.resendDetails(q.type, q.details) !== null;
        return '<li><a class="req-link" href="#/requests/' + esc(q.id) + '">' + esc(q.title) + '</a><span class="muted small">' + esc(typeLabel(q.type)) + '</span>' +
          (again ? '<button type="button" class="btn btn-ghost btn-sm" data-send-again="' + esc(q.id) + '">Send again</button>' : '') + '</li>';
      }).join('') + '</ul>';
  }
  function renderSpecials() {
    var el = $('specialsCard'); if (!el) return;
    var cal = R.specialsCalendar(history(), today());
    var line = function (item) {
      var d = item.req.details || {}, labels = { live: 'Live now', scheduled: 'Scheduled', waiting: 'Waiting to publish', ended: 'Ended' };
      return '<li class="sp-item sp-' + item.state + '"><div><a class="req-link" href="#/requests/' + esc(item.req.id) + '">' + esc(d.special_title || item.req.title) + '</a>' +
        '<span class="muted small">' + (d.start && d.end ? esc(R.fmtDay(d.start)) + ' – ' + esc(R.fmtDay(d.end)) : 'Dates not set yet') + '</span></div><span class="pill sp-pill ' + item.state + '">' + labels[item.state] + '</span></li>';
    };
    var group = function (title, items, empty) {
      return '<div class="sp-group"><h3>' + title + ' <span class="muted small">(' + items.length + ')</span></h3>' + (items.length ? '<ul class="sp-list">' + items.map(line).join('') + '</ul>' : '<p class="small muted">' + empty + '</p>') + '</div>';
    };
    var total = cal.live.length + cal.upcoming.length + cal.past.length;
    el.innerHTML = '<div class="card-head"><div><span class="eyebrow">Specials</span><h2 id="spTitle" style="margin-top:6px">Your specials calendar</h2><p class="muted small" style="margin-top:6px">A special is live once we\'ve published it and its dates have started.</p></div>' +
      '<button type="button" class="btn btn-sm" data-quicktype="special">Post a special</button></div>' +
      (total ? '<div class="sp-grid">' + group('Live now', cal.live, 'Nothing running today.') + group('Coming up', cal.upcoming, 'Nothing scheduled yet.') + group('Past', cal.past.slice(0, 5), 'None yet.') + '</div>'
        : '<div class="empty">No specials yet. Post a deal, an event or an announcement and it shows here with its dates.</div>');
  }

  /* ---------------- detail page ---------------- */
  function showList() {
    current = null; stopPoll();
    LIST_CARDS.forEach(function (id) { var el = $(id); if (el) el.hidden = id === 'favCard' ? !history().some(function (q) { return favs[q.id]; }) : false; });
    $('reqDetail').hidden = true;
    window.SSShell.setSub(null);
    renderFavCard(); renderSpecials();
  }
  function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  async function showDetail(id) {
    LIST_CARDS.forEach(function (x) { var el = $(x); if (el) el.hidden = true; });
    var box = $('reqDetail'); box.hidden = false;
    var q = history().filter(function (r) { return r.id === id; })[0];
    if (!q) {
      // History may still be loading; fetch this one request directly (Row Level Security decides).
      box.innerHTML = '<section class="card"><div class="skeleton" style="width:50%"></div><div class="skeleton" style="width:80%"></div></section>';
      var r = await SS.client.from('requests').select('id,title,type,status,details,attachments,preview_url,approved_at,created_at,updated_at').eq('id', id).maybeSingle();
      q = r.data;
      if (!q) {
        box.innerHTML = '<section class="card"><div class="empty">We couldn\'t find that request. <a class="link" href="#/requests">See all your requests</a>.</div></section>';
        window.SSShell.setSub('Not found');
        return;
      }
    }
    current = q;
    window.SSShell.setSub(q.title.length > 42 ? q.title.slice(0, 40) + '…' : q.title);
    var thread = [];
    try { thread = await window.SSData.thread(id); } catch (e) { thread = null; }
    if (current !== q) return;
    draw(q, thread);
    stopPoll();
    pollTimer = setInterval(refreshThread, 30000);
  }

  function draw(q, thread) {
    var box = $('reqDetail');
    var steps = R.timeline(q, thread || []);
    var actions = R.clientActions(q.status);
    var preview = safeUrl(q.preview_url);
    var again = R.resendDetails(q.type, q.details) !== null;
    var locked = !app().isActive(app().state.profile);
    box.innerHTML =
      '<section class="card" aria-labelledby="rdTitle">' +
        '<a class="link small back-link" href="#/requests">← All requests</a>' +
        '<div class="card-head" style="margin-top:8px"><div style="min-width:0"><span class="eyebrow">' + esc(typeLabel(q.type)) + '</span><h2 id="rdTitle" style="margin-top:6px;overflow-wrap:anywhere">' + esc(q.title) + '</h2>' +
          '<p class="muted small" style="margin-top:6px">Sent ' + esc(SS.fmtDate(q.created_at)) + ' · Reference ' + esc(q.id.slice(0, 8)) + (q.status !== 'done' && window.SSPlanCore ? ' · Expected live by ' + esc(new Date(window.SSPlanCore.expectedLive(q.created_at, app().state.profile, !!(q.details && q.details.urgent)) + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })) : '') + '</p>' +
          (q.details && q.details.urgent ? '<span class="pill urgent" style="margin-top:8px">URGENT — same-day</span>' : '') + '</div>' +
          '<div class="actions rd-actions"><button type="button" class="btn btn-ghost btn-sm star-btn" data-fav="' + esc(q.id) + '" aria-pressed="' + !!favs[q.id] + '">' + (favs[q.id] ? '<svg viewBox=\"0 0 24 24\" width=\"16\" height=\"16\" aria-hidden=\"true\" fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linejoin=\"round\"><path d=\"M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z\"/></svg> Favourite' : '<svg viewBox=\"0 0 24 24\" width=\"16\" height=\"16\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linejoin=\"round\"><path d=\"M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z\"/></svg> Add to favourites') + '</button>' +
          (again ? '<button type="button" class="btn btn-ghost btn-sm" data-send-again="' + esc(q.id) + '"' + (locked ? ' disabled title="Needs an active plan"' : '') + '>Send again</button>' : '') + '</div></div>' +
        '<ol class="steps" aria-label="Progress">' + steps.map(function (s) {
          return '<li class="step ' + s.state + '"' + (s.state === 'current' ? ' aria-current="step"' : '') + '><span class="step-dot" aria-hidden="true"></span><b>' + esc(s.label) + '</b>' +
            '<span class="small muted">' + (s.state === 'skipped' ? 'Not needed' : s.at ? esc(when(s.at)) : esc(s.note)) + '</span></li>';
        }).join('') + '</ol>' +
      '</section>' +
      (preview && ['preview_ready', 'approved', 'done'].indexOf(q.status) !== -1 ? previewCard(q, preview, actions) : '') +
      '<div class="grid-2 rd-grid">' +
        '<section class="card" aria-labelledby="rdDetTitle"><span class="eyebrow">What you asked for</span><h2 id="rdDetTitle" style="margin-top:6px;font-size:1.25rem">Details</h2>' +
          R.describe(q.type, q.details).map(function (sec) {
            return '<div class="sum-sec"><h4>' + esc(sec.heading) + '</h4><ul>' + sec.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></div>';
          }).join('') +
          '<div id="rdGallery"></div></section>' +
        '<section class="card thread-card" aria-labelledby="rdThreadTitle"><span class="eyebrow">Conversation</span><h2 id="rdThreadTitle" style="margin-top:6px;font-size:1.25rem">Notes on this request</h2>' +
          '<ol class="thread" id="rdThread" aria-live="polite">' + threadHtml(thread) + '</ol>' +
          '<form class="form thread-form" id="rdComment" novalidate><label class="sr-only" for="rdBody">Write a note</label>' +
          '<textarea id="rdBody" maxlength="4000" rows="3" placeholder="Ask a question or add something we should know"></textarea>' +
          '<div class="notice warn" id="rdErr" role="alert" hidden></div>' +
          '<div class="actions"><button class="btn btn-sm" type="submit" id="rdSend">Send note</button><span class="small muted">Sunstead gets an email.</span></div></form>' +
        '</section>' +
      '</div>';
    gallery(q);
  }

  function previewCard(q, url, actions) {
    var waiting = actions.approve;
    return '<section class="card preview-card" aria-labelledby="pvTitle"><div class="card-head"><div><span class="eyebrow">Preview</span><h2 id="pvTitle" style="margin-top:6px">' +
      (waiting ? 'Your preview is ready to look over' : q.status === 'approved' ? 'You approved this preview' : 'The preview that went live') + '</h2>' +
      (q.approved_at ? '<p class="muted small" style="margin-top:6px">Approved ' + esc(SS.fmtDate(q.approved_at)) + '</p>' : '') + '</div>' +
      '<a class="btn btn-ghost btn-sm" href="' + esc(url) + '" target="_blank" rel="noopener">Open in a new tab ↗</a></div>' +
      (waiting ? '<div class="pv-decide" id="pvDecide"><div class="actions"><button type="button" class="btn" data-approve>Approve — put it live</button><button type="button" class="btn btn-ghost" data-tweaks-open>Request tweaks</button></div>' +
        '<form class="form" id="pvTweaks" hidden novalidate><label for="pvNote">What should change?</label><textarea id="pvNote" maxlength="4000" rows="3" placeholder="e.g. Make the brunch price bigger, and use the second photo"></textarea>' +
        '<div class="notice warn" id="pvErr" role="alert" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Send tweaks</button><button class="btn btn-ghost btn-sm" type="button" data-tweaks-cancel>Cancel</button></div></form></div>' : '') +
      '<div class="pv-frame"><iframe src="' + esc(url) + '" title="Preview of ' + esc(q.title) + '" loading="lazy" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer"></iframe></div>' +
      '<p class="small muted" style="margin-top:8px">If the preview stays blank here, the site doesn\'t allow being shown inside another page — use "Open in a new tab".</p>' +
      '</section>';
  }

  function threadHtml(thread) {
    if (thread === null) return '<li class="empty">The conversation didn\'t load. Refresh to try again.</li>';
    if (!thread.length) return '<li class="empty small">No notes yet. Anything you add here goes straight to Sunstead.</li>';
    return thread.map(function (m) {
      var who = m.from_sunstead ? 'Sunstead' : (m.author_name || 'You');
      if (m.kind === 'status') {
        return '<li class="t-status"><span>' + esc(who) + ' moved this to <b>' + esc(R.statusLabel(m.meta && m.meta.to)) + '</b></span><time>' + esc(when(m.created_at)) + '</time></li>';
      }
      var tag = m.kind === 'approve' ? '<span class="pill approved">Approved</span> ' : m.kind === 'tweaks' ? '<span class="pill in_progress">Tweaks requested</span> ' : '';
      return '<li class="t-msg' + (m.from_sunstead ? ' theirs' : ' mine') + '"><div class="t-head"><b>' + esc(who) + '</b><time>' + esc(when(m.created_at)) + '</time></div>' +
        (tag || m.body ? '<p>' + tag + esc(m.body) + '</p>' : '') + '</li>';
    }).join('');
  }
  async function refreshThread() {
    if (!current || document.hidden) return;
    try {
      var t = await window.SSData.thread(current.id);
      var el = $('rdThread'); if (el) el.innerHTML = threadHtml(t);
    } catch (e) { /* keep what's on screen */ }
  }

  async function gallery(q) {
    var holder = $('rdGallery'), files = q.attachments || [];
    if (!holder || !files.length) return;
    holder.innerHTML = '<h4 class="gal-title">Attachments</h4><div class="gallery">' + files.map(function () { return '<span class="gal-item skeleton"></span>'; }).join('') + '</div>';
    var urls = await window.SSData.signedUrls(files);
    var captions = {};
    ((q.details && q.details.photos) || []).forEach(function (p) { captions[p.path] = (p.caption ? p.caption + ' · ' : '') + p.placement; });
    holder.innerHTML = '<h4 class="gal-title">Attachments <span class="muted small">(' + files.length + ')</span></h4><div class="gallery">' + files.map(function (p) {
      var name = R.fileName(p), url = urls[p], img = R.IMAGE_EXT.test(p) && !/\.(heic|heif)$/i.test(p);
      if (!url) return '<span class="gal-item gal-missing" title="' + esc(name) + '">Unavailable</span>';
      return '<a class="gal-item' + (img ? '' : ' gal-file') + '" href="' + esc(url) + '" target="_blank" rel="noopener" title="' + esc(captions[p] || name) + '">' +
        (img ? '<img src="' + esc(url) + '" alt="' + esc(captions[p] || name) + '" loading="lazy">' : '<span class="gal-ext">' + esc((name.split('.').pop() || 'file').toUpperCase().slice(0, 4)) + '</span>') +
        '<span class="gal-name">' + esc(captions[p] || name) + '</span></a>';
    }).join('') + '</div>';
  }

  /* ---------------- actions ---------------- */
  async function sendComment(e) {
    e.preventDefault();
    var ta = $('rdBody'), err = $('rdErr'), btn = $('rdSend'), v = ta.value.trim();
    err.hidden = true;
    if (!v) { err.textContent = 'Write a note first.'; err.hidden = false; ta.focus(); return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    var r = await SS.api('request-thread', { request_id: current.id, action: 'post', body: v });
    btn.disabled = false; btn.textContent = 'Send note';
    if (!r.ok) { err.textContent = r.data.error || 'That didn\'t send. Please try again.'; err.hidden = false; return; }
    ta.value = '';
    window.SSShell.toast('Note sent to Sunstead.', 'ok');
    await refreshThread();
  }
  async function decide(action, note, btn) {
    btn.disabled = true;
    var r = await SS.api('request-thread', { request_id: current.id, action: action, body: note || '' });
    btn.disabled = false;
    if (!r.ok) {
      if (r.status === 409) { window.SSShell.toast(r.data.error, 'warn'); await reload(); return; }
      var e = $(action === 'tweaks' ? 'pvErr' : 'rdErr'); if (e) { e.textContent = r.data.error || 'That didn\'t go through. Please try again.'; e.hidden = false; }
      return;
    }
    window.SSShell.toast(action === 'approve' ? 'Approved — we\'ll put it live and let you know.' : 'Tweaks sent. We\'re back on it.', 'ok');
    window.SSData.reset('activity');
    await reload();
  }
  async function reload() {
    var id = current && current.id;
    await app().loadHistory();
    if (id && idFromHash() === id) showDetail(id);
  }
  async function toggleFav(id, btn) {
    btn.disabled = true;
    var on = !favs[id], bid = window.SSData.businessId();
    var r = on ? await SS.client.from('request_favorites').insert({ business_id: bid, request_id: id })
      : await SS.client.from('request_favorites').delete().eq('business_id', bid).eq('request_id', id);
    btn.disabled = false;
    if (r.error) { window.SSShell.toast('That didn\'t save. Please try again.', 'warn'); return; }
    if (on) favs[id] = true; else delete favs[id];
    window.SSData.reset('favorites');
    btn.setAttribute('aria-pressed', String(on));
    btn.innerHTML = on ? '<svg viewBox=\"0 0 24 24\" width=\"16\" height=\"16\" aria-hidden=\"true\" fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linejoin=\"round\"><path d=\"M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z\"/></svg> Favourite' : '<svg viewBox=\"0 0 24 24\" width=\"16\" height=\"16\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linejoin=\"round\"><path d=\"M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z\"/></svg> Add to favourites';
    window.SSShell.toast(on ? 'Added to favourites. Find it at the top of Requests.' : 'Removed from favourites.', 'ok');
  }
  function sendAgain(id) {
    var q = history().filter(function (r) { return r.id === id; })[0] || current;
    if (!q) return;
    var d = R.resendDetails(q.type, q.details);
    if (d === null) return;
    location.hash = '#/requests';
    setTimeout(function () { app().openRequest(q.type, d); }, 0);
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    var f = t.closest('[data-fav]'); if (f) { toggleFav(f.getAttribute('data-fav'), f); return; }
    var a = t.closest('[data-send-again]'); if (a && !a.disabled) { sendAgain(a.getAttribute('data-send-again')); return; }
    var ap = t.closest('[data-approve]'); if (ap) { decide('approve', '', ap); return; }
    if (t.closest('[data-tweaks-open]')) { $('pvTweaks').hidden = false; $('pvNote').focus(); return; }
    if (t.closest('[data-tweaks-cancel]')) { $('pvTweaks').hidden = true; return; }
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id === 'rdComment') sendComment(e);
    if (e.target.id === 'pvTweaks') {
      e.preventDefault();
      var note = $('pvNote').value.trim(), err = $('pvErr');
      if (!note) { err.textContent = 'Tell us what to change so we can get it right.'; err.hidden = false; $('pvNote').focus(); return; }
      decide('tweaks', note, e.target.querySelector('button[type="submit"]'));
    }
  });
  document.addEventListener('ss:history', function () {
    if (window.SSShell.current() !== 'requests') return;
    if (!idFromHash()) { renderFavCard(); renderSpecials(); }
  });
  document.addEventListener('ss:view', function (e) { if (e.detail.view !== 'requests') stopPoll(); });
  document.addEventListener('ss:ready', loadFavs);

  window.SSViews = window.SSViews || {};
  window.SSViews.requests = {
    show: async function () {
      await loadFavs();
      var id = idFromHash();
      if (id) showDetail(id); else showList();
    }
  };
  // Palette: specials and favourites are reachable from search too.
  window.SSShell.addProvider(function () {
    return history().filter(function (q) { return favs[q.id]; }).slice(0, 10).map(function (q) {
      return { group: 'Favourites', label: 'Send again: ' + q.title, keywords: q.type + ' favourite repeat', run: function () { sendAgain(q.id); } };
    });
  });
})();
