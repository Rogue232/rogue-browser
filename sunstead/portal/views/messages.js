/* Messages: one general conversation between the business and Sunstead (separate from request notes).
   Reads through Row Level Security; sending and "mark as read" go through the messages function,
   which emails the other side. Keeps the sidebar badge current: checks for new messages every minute,
   and every 20 seconds while the view is open. Exposes window.SSViews.messages. */
(function () {
  'use strict';
  var SS = window.SS, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var open = false, timer = null, badgeTimer = null, lastId = null, sending = false;

  function dayLabel(iso) {
    var d = new Date(iso), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1);
    if (d.toDateString() === t.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  }
  function time(iso) { return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
  // Keeps line breaks; everything else is escaped.
  function body(text) { return esc(text).replace(/\n/g, '<br>'); }

  function readOnly() { var a = window.SSApp; return !!(a && a.readOnly && a.readOnly()); }
  function shell() {
    var root = $('messagesRoot');
    if ($('chatList')) return;
    root.innerHTML = '<header class="ph"><div class="ph-text"><h1 id="chatTitle">Messages</h1>' +
      '<p class="ph-sub">For anything that isn\'t a change request. Sunstead gets an email when you write, and you get one when Sunstead replies.</p></div></header>' +
      '<section class="panel chat" aria-labelledby="chatTitle">' +
      '<div class="chat-list" id="chatList" role="log" aria-live="polite" aria-label="Messages" tabindex="0"><div class="skeleton" style="width:50%"></div><div class="skeleton" style="width:70%"></div></div>' +
      (readOnly() ? '' : '<form class="chat-form" id="chatForm" novalidate><label class="sr-only" for="chatInput">Write a message</label>' +
      '<textarea id="chatInput" rows="2" maxlength="4000" placeholder="Write a message…" aria-describedby="chatHint"></textarea>' +
      '<button class="btn" type="submit" id="chatSend">Send</button></form>' +
      '<p class="chat-hint" id="chatHint">Enter sends. Shift+Enter starts a new line.</p>') +
      '<div class="notice warn" id="chatErr" role="alert" hidden></div></section>';
  }

  function render(list) {
    var el = $('chatList'); if (!el) return;
    if (!list.length) {
      el.classList.add('is-empty');
      el.innerHTML = '<div class="empty chat-empty"><p class="empty-title">No messages yet</p><p>' + (readOnly() ? 'Nothing here yet.' : 'Ask a question or share an idea. It goes straight to Sunstead.') + '</p></div>';
      lastId = null; return;
    }
    el.classList.remove('is-empty');
    var newest = list[list.length - 1].id;
    if (newest === lastId) return;
    var nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    var out = [], prevDay = null;
    list.forEach(function (m) {
      var day = dayLabel(m.created_at);
      if (day !== prevDay) { out.push('<div class="chat-day"><span>' + esc(day) + '</span></div>'); prevDay = day; }
      out.push('<div class="bubble ' + (m.from_sunstead ? 'theirs' : 'mine') + '"><div class="b-text">' + body(m.body) + '</div>' +
        '<div class="b-meta">' + esc(m.from_sunstead ? 'Sunstead' : (m.author_name || 'You')) + ' · ' + esc(time(m.created_at)) + '</div></div>');
    });
    el.innerHTML = out.join('');
    if (nearBottom || lastId === null) el.scrollTop = el.scrollHeight;
    lastId = newest;
  }

  async function load() {
    try {
      var list = await window.SSData.messages(200);
      render(list);
      var hasUnread = list.some(function (m) { return m.from_sunstead; }) && (await window.SSData.unreadMessages()) > 0;
      if (open && !document.hidden && hasUnread && !readOnly()) {
        await SS.api('messages', { action: 'read' });
      }
      if (open) window.SSShell.badge('messages', 0);
    } catch (e) {
      var el = $('chatList');
      if (el && !lastId) el.innerHTML = '<div class="notice warn">Messages didn\'t load. Check your connection and refresh.</div>';
    }
  }
  async function refreshBadge() {
    if (open || document.hidden || !window.SSData.businessId()) return;
    try { window.SSShell.badge('messages', await window.SSData.unreadMessages()); } catch (e) { /* try again next minute */ }
  }

  async function send(e) {
    e.preventDefault();
    if (sending) return;
    var ta = $('chatInput'), err = $('chatErr'), btn = $('chatSend'), v = ta.value.trim();
    err.hidden = true;
    if (!v) { ta.focus(); return; }
    if (v.length > 4000) { err.textContent = 'That\'s a little long. Keep it under 4,000 characters.'; err.hidden = false; return; }
    sending = true; btn.disabled = true;
    var r = await SS.api('messages', { action: 'send', body: v });
    sending = false; btn.disabled = false;
    if (!r.ok) { err.textContent = r.data.error || 'That didn\'t send. Please try again.'; err.hidden = false; return; }
    ta.value = '';
    lastId = -1; // force a redraw
    await load();
    var el = $('chatList'); if (el) el.scrollTop = el.scrollHeight;
    ta.focus();
  }

  document.addEventListener('submit', function (e) { if (e.target.id === 'chatForm') send(e); });
  document.addEventListener('keydown', function (e) {
    if (e.target.id === 'chatInput' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('chatForm').requestSubmit(); }
  });
  document.addEventListener('ss:view', function (e) {
    open = e.detail.view === 'messages';
    if (!open && timer) { clearInterval(timer); timer = null; }
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { if (open) load(); else refreshBadge(); } });
  document.addEventListener('ss:ready', function () {
    if (!window.SSShell.has('messages')) return;
    refreshBadge();
    badgeTimer = setInterval(refreshBadge, 60000);
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.messages = {
    show: function () {
      open = true; shell(); lastId = null; load();
      if (timer) clearInterval(timer);
      timer = setInterval(function () { if (!document.hidden) load(); }, 20000);
      setTimeout(function () { var ta = $('chatInput'); if (ta && window.matchMedia('(min-width: 900px)').matches) ta.focus({ preventScroll: true }); }, 50);
    }
  };
})();
