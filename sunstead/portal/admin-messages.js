/* Owner view: Messages (#/messages, #/messages/<client id>). Conversations with unread counts beside
   the open chat on desktop; on phones the list and the chat are separate screens. Opening a chat marks
   it read; replies email the client (the messages function decides, one email per burst). */
(function () {
  'use strict';
  var SS = window.SS, U = window.SSA, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };

  function idFromHash() { var m = (location.hash || '').match(/^#\/messages\/([0-9a-f-]{36})$/i); return m ? m[1].toLowerCase() : null; }
  function when(iso) { return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function text(t) { return esc(t).replace(/\n/g, '<br>'); }
  function unreadTotal() { var u = U.state.unread; return Object.keys(u).reduce(function (s, k) { return s + u[k]; }, 0); }

  function convoList(open) {
    var st = U.state, convos = st.conversations.filter(function (c) { return c.last_message_at; });
    var others = st.clients.filter(function (c) { return !c.is_admin && !convos.some(function (x) { return x.business_id === c.id; }); });
    return (convos.length ? '<ul class="rlist convos">' + convos.map(function (c) {
      var n = st.unread[c.business_id] || 0;
      return '<li><a class="rrow is-link' + (open === c.business_id ? ' is-on' : '') + '" href="#/messages/' + esc(c.business_id) + '"' + (open === c.business_id ? ' aria-current="true"' : '') + '>' + U.avatar(U.name(c.business_id)) +
        '<span class="rrow-main"><b class="rrow-name">' + esc(U.name(c.business_id)) + '</b><span class="rrow-meta">' + esc(when(c.last_message_at)) + '</span></span>' +
        '<span class="rrow-right">' + (n ? '<span class="nav-badge" aria-label="' + n + ' unread">' + n + '</span>' : '') + '</span></a></li>';
    }).join('') + '</ul>' : U.emptyState('No conversations yet', 'When a client writes, it shows here. You can start one below.')) +
      (others.length ? '<div class="field convo-start"><label for="convoStart">Message a client</label><select id="convoStart"><option value="">Choose a client…</option>' +
        others.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.business_name || c.email) + '</option>'; }).join('') + '</select></div>' : '');
  }

  function render() {
    var id = idFromHash(), n = unreadTotal();
    window.SSShell.setSub(id ? U.name(id) : null);
    $('messagesRoot').innerHTML =
      U.head('Messages', 'Messages', 'General conversations with clients. Notes about one request live on that request.', null, 'msgTitle') +
      '<section class="card msg-card' + (id ? ' has-open' : '') + '" aria-labelledby="inboxTitle">' +
        '<div class="msg-panes"><div class="msg-list">' + U.cardHead('Inbox', n ? n + ' unread' : 'All caught up', null, null, 'inboxTitle') + convoList(id) + '</div>' +
        '<div class="msg-pane" id="msgPane">' + (id ? '<div class="skeleton" style="width:60%"></div>' : U.emptyState('Pick a conversation', 'Choose a client on the left to read and reply.')) + '</div></div></section>';
    if (id) openConvo(id);
  }

  async function openConvo(id) {
    var pane = $('msgPane');
    var res = await SS.client.from('messages').select('id,body,author_name,from_sunstead,created_at').eq('business_id', id).order('created_at', { ascending: false }).limit(200);
    if (idFromHash() !== id) return;
    if (res.error) { pane.innerHTML = '<div class="notice warn">Messages didn\'t load.</div>'; return; }
    var list = res.data.slice().reverse();
    pane.innerHTML = '<a class="back-link msg-back" href="#/messages">' + U.ic('back') + 'All conversations</a>' +
      '<div class="msg-pane-head">' + U.avatar(U.name(id)) + '<div><b>' + esc(U.name(id)) + '</b><a class="link small" href="#/clients/' + esc(id) + '">Open client</a></div></div>' +
      '<div class="chat-list" id="adminChat" role="log" aria-label="Messages" tabindex="0">' + (list.length ? list.map(function (m) {
        return '<div class="bubble ' + (m.from_sunstead ? 'mine' : 'theirs') + '"><div class="b-text">' + text(m.body) + '</div><div class="b-meta">' + esc(m.from_sunstead ? 'Sunstead' : m.author_name) + ' · ' + esc(when(m.created_at)) + '</div></div>';
      }).join('') : '<div class="adm-empty"><b>No messages yet</b><p class="small muted">Write the first one below.</p></div>') + '</div>' +
      '<form class="chat-form" id="convoForm" novalidate><label class="sr-only" for="convoInput">Reply</label><textarea id="convoInput" rows="2" maxlength="4000" placeholder="Write a reply…"></textarea><button class="btn btn-sm" type="submit">Send</button></form>' +
      '<p class="chat-hint">Enter sends · Shift+Enter starts a new line</p><div class="notice warn" id="convoErr" hidden></div>';
    var chat = $('adminChat'); chat.scrollTop = chat.scrollHeight;
    if (U.state.unread[id]) {
      await SS.api('messages', { action: 'read', business_id: id });
      delete U.state.unread[id];
      var c = U.state.conversations.filter(function (x) { return x.business_id === id; })[0]; if (c) c.sunstead_read_at = new Date().toISOString();
      window.SSShell.badge('messages', unreadTotal());
      var badge = document.querySelector('.convos a[href="#/messages/' + id + '"] .nav-badge'); if (badge) badge.remove();
      var title = $('inboxTitle'); if (title) title.textContent = unreadTotal() ? unreadTotal() + ' unread' : 'All caught up';
    }
  }
  async function send(form) {
    var id = idFromHash(), ta = $('convoInput'), v = ta.value.trim(), btn = form.querySelector('button');
    if (!v) { ta.focus(); return; }
    U.busy(btn, true, 'Sending…');
    var r = await SS.api('messages', { action: 'send', business_id: id, body: v });
    U.busy(btn, false);
    if (!r.ok) { U.showMsg($('convoErr'), r.data.error || 'That didn\'t send.', 'warn'); return; }
    await U.refresh();
    var input = $('convoInput'); if (input) input.focus();
  }

  document.addEventListener('change', function (e) { if (e.target.id === 'convoStart' && e.target.value) location.hash = '#/messages/' + e.target.value; });
  document.addEventListener('submit', function (e) { if (e.target.id === 'convoForm') { e.preventDefault(); send(e.target); } });
  document.addEventListener('keydown', function (e) {
    if (e.target.id === 'convoInput' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('convoForm').requestSubmit(); }
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.messages = { show: render };
})();
