/* Calls (Front Desk only): every call the AI phone line answered, newest first, with the caller,
   the length, the summary and the full transcript, searchable. The server sends this view only to an
   active Front Desk plan (portal-data, entitlements.calls). Phone leads are the calls tagged New lead;
   they are counted on their own, never added to form leads. */
(function () {
  'use strict';
  var SS = window.SS, C = window.SSC, P = window.SSPlanCore, esc = SS.esc;
  var calls = null, line = null, query = '', filter = 'all', openId = null;

  // Retell transcripts are lines like "Agent: …" / "User: …". Lines without a speaker continue the last turn.
  function turns(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (raw) {
      var m = raw.match(/^\s*(Agent|User|Caller|Assistant)\s*:\s*(.*)$/i);
      if (m) out.push({ who: /^user|caller$/i.test(m[1]) ? 'caller' : 'agent', text: m[2] });
      else if (raw.trim() && out.length) out[out.length - 1].text += ' ' + raw.trim();
      else if (raw.trim()) out.push({ who: 'agent', text: raw.trim() });
    });
    return out.filter(function (t) { return t.text.trim(); });
  }
  // Escapes text and marks every match of the search words (matched on the raw text, escaped piece by piece).
  function hl(text) {
    text = String(text || '');
    var words = query.trim().split(/\s+/).filter(function (w) { return w.length > 1; });
    if (!words.length) return esc(text);
    var re = new RegExp('(' + words.map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'gi');
    return text.split(re).map(function (part, i) { return i % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part); }).join('');
  }
  function hay(c) { return [c.caller_name, c.caller_number, c.callback_number, c.caller_email, c.summary, c.transcript, c.tag].join(' ').toLowerCase(); }
  function matchCount(c) {
    var words = query.trim().toLowerCase().split(/\s+/).filter(function (w) { return w.length > 1; });
    if (!words.length) return 0;
    var t = String(c.transcript || '').toLowerCase(), n = 0;
    words.forEach(function (w) { var i = -1; while ((i = t.indexOf(w, i + 1)) !== -1) n++; });
    return n;
  }
  function visible() {
    var words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return calls.filter(function (c) {
      if (filter === 'leads' && !c.is_lead) return false;
      if (filter === 'other' && c.is_lead) return false;
      if (!words.length) return true;
      var h = hay(c);
      return words.every(function (w) { return h.indexOf(w) !== -1; });
    });
  }
  function who(c) { return c.caller_name || (c.caller_number ? C.phone(c.caller_number) : 'Unknown caller'); }
  function at(c) { return c.started_at || c.created_at; }
  function tagPill(c) {
    if (c.is_lead) return '<span class="pill s-lead">New lead</span>';
    return c.tag ? '<span class="pill s-tag' + (c.tag === 'Spam' ? ' s-spam' : '') + '">' + esc(c.tag) + '</span>' : '';
  }

  function listHtml() {
    var v = visible();
    if (!calls.length) return '<div class="calls-empty">' + C.empty(line && line.front_desk_status === 'live' ? 'No calls yet' : 'Your line isn\'t answering yet',
      line && line.front_desk_status === 'live' ? 'When your line answers a missed call, it shows up here with a summary and the full conversation.' : 'Calls show up here as soon as your Front Desk line goes live.') + '</div>';
    if (!v.length) return '<div class="calls-empty">' + C.empty('No calls match', query ? 'Nothing in the names, numbers, summaries or transcripts matches “' + SS.esc(query) + '”.' : 'No calls in this filter.') + '</div>';
    return '<ul class="call-list" role="list">' + v.map(function (c) {
      var n = matchCount(c);
      return '<li><a class="call-item' + (c.id === openId ? ' is-open' : '') + (c.tag === 'Spam' ? ' is-spam' : '') + '" href="#/calls/' + esc(c.id) + '"' + (c.id === openId ? ' aria-current="true"' : '') + '>' +
        '<span class="ci-top"><b>' + hl(who(c)) + '</b><time datetime="' + esc(at(c)) + '">' + esc(C.ago(at(c))) + '</time></span>' +
        '<span class="ci-sum">' + hl(c.summary || 'No summary for this call.') + '</span>' +
        '<span class="ci-meta">' + tagPill(c) + '<span>' + esc(C.duration(c.duration_s)) + '</span>' + (n ? '<span class="ci-hits">' + n + ' ' + C.plural(n, 'match', 'matches') + ' in the transcript</span>' : '') + '</span>' +
        '</a></li>';
    }).join('') + '</ul>';
  }

  function detailHtml(c) {
    if (!c) return '<div class="call-placeholder">' + C.icon('phone') + '<p>Pick a call to read the summary and the full conversation.</p></div>';
    var num = c.callback_number || c.caller_number, tel = num ? String(num).replace(/[^\d+]/g, '') : '';
    var t = turns(c.transcript), name = c.caller_name || 'Caller';
    return '<article class="call" aria-labelledby="callTitle">' +
      '<a class="back-link call-back" href="#/calls">' + C.icon('back') + 'All calls</a>' +
      '<header class="call-head"><div><h2 id="callTitle">' + hl(who(c)) + '</h2>' +
        '<p class="call-when">' + esc(C.when(at(c), { weekday: 'long', year: 'numeric' })) + ' · ' + esc(C.duration(c.duration_s)) + '</p></div>' +
        '<div class="call-actions">' + tagPill(c) + (tel && !C.state.readOnly ? '<a class="btn btn-sm" href="tel:' + esc(tel) + '">' + C.icon('phone') + 'Call back</a>' : '') + '</div></header>' +
      '<dl class="call-facts">' +
        (num ? '<div><dt>' + (c.callback_number && c.callback_number !== c.caller_number ? 'Callback number' : 'Number') + '</dt><dd>' + hl(C.phone(num)) + '</dd></div>' : '') +
        (c.callback_number && c.caller_number && c.callback_number !== c.caller_number ? '<div><dt>Called from</dt><dd>' + hl(C.phone(c.caller_number)) + '</dd></div>' : '') +
        (c.caller_email ? '<div><dt>Email</dt><dd><a href="mailto:' + esc(c.caller_email) + '">' + hl(c.caller_email) + '</a></dd></div>' : '') +
      '</dl>' +
      '<section class="call-summary" aria-label="Summary"><h3>Summary</h3><p>' + hl(c.summary || 'No summary for this call.') + '</p></section>' +
      '<section class="convo-wrap" aria-label="Transcript"><h3>Full conversation</h3>' +
      (t.length ? '<ol class="convo">' + t.map(function (x) {
        return '<li class="turn ' + x.who + '"><span class="turn-who">' + esc(x.who === 'agent' ? 'Front Desk' : name) + '</span><p>' + hl(x.text) + '</p></li>';
      }).join('') + '</ol>' : '<p class="muted">No transcript was saved for this call.</p>') +
      '</section></article>';
  }

  function stats() {
    var m = P.monthOf(), mine = calls.filter(function (c) { return P.monthOf(at(c)) === m && c.tag !== 'Spam'; });
    var leads = mine.filter(function (c) { return c.is_lead; }).length;
    return '<p class="calls-stats"><b>' + mine.length + '</b> ' + C.plural(mine.length, 'call') + ' answered in ' + esc(C.monthName(m, true)) + ', <b>' + leads + '</b> tagged New lead.</p>';
  }

  function render() {
    var el = C.root('calls'), wrap = el.querySelector('.calls');
    var c = openId ? calls.filter(function (x) { return x.id === openId; })[0] : null;
    if (openId && !c) openId = null;
    wrap.classList.toggle('has-open', !!c);
    el.querySelector('.calls-list').innerHTML = listHtml();
    el.querySelector('.calls-detail').innerHTML = detailHtml(c);
    el.querySelector('.calls-top').innerHTML = stats();
    el.querySelectorAll('[data-filter]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-filter') === filter)); });
    window.SSShell.setSub(c ? who(c) : null);
  }

  function frame() {
    var el = C.root('calls');
    var lineNote = line && line.front_desk_status !== 'live' ? '<div class="notice"><b>Your Front Desk line is ' + (line.front_desk_status === 'setting_up' ? 'being set up' : 'not set up yet') + '.</b> Every call it answers will show up here, with a summary and the full conversation.</div>' : '';
    el.innerHTML = C.head({ title: 'Calls', sub: 'Every call your Front Desk line answered, with a summary and the full conversation.' }) + lineNote +
      '<div class="calls-top"></div>' +
      '<section class="calls panel" aria-label="Answered calls"><div class="calls-list-col">' +
        '<div class="calls-tools"><label class="search">' + C.icon('search') + '<span class="sr-only">Search calls and transcripts</span><input type="search" id="callSearch" placeholder="Search names, numbers, transcripts…" autocomplete="off"></label>' +
        '<div class="seg-filter" role="group" aria-label="Show"><button type="button" data-filter="all" aria-pressed="true">All</button><button type="button" data-filter="leads" aria-pressed="false">New leads</button><button type="button" data-filter="other" aria-pressed="false">Other</button></div></div>' +
        '<div class="calls-list"></div></div>' +
      '<div class="calls-detail" tabindex="-1"></div></section>';
    el.querySelector('#callSearch').addEventListener('input', function (e) { query = e.target.value; render(); });
    el.addEventListener('click', function (e) {
      var f = e.target.closest('[data-filter]');
      if (f) { filter = f.getAttribute('data-filter'); render(); }
    });
    el.dataset.ready = '1';
  }

  function routeId() { var m = (location.hash || '').match(/^#\/calls\/([0-9a-f-]{8,})/i); return m ? m[1] : null; }

  async function show() {
    var el = C.root('calls');
    var wanted = routeId();
    if (!el.dataset.ready) { el.innerHTML = C.head({ title: 'Calls' }) + C.skeleton(5); }
    try {
      var d = await C.data('calls');
      calls = d.calls || []; line = d.line || null;
    } catch (e) { el.innerHTML = C.head({ title: 'Calls' }) + C.failed(e, 'calls'); delete el.dataset.ready; return; }
    if (!el.querySelector('.calls')) frame();
    // Desktop opens the newest call; phones show the list until one is picked.
    openId = wanted || (window.matchMedia('(min-width: 900px)').matches && calls[0] ? calls[0].id : null);
    render();
    if (wanted) { var d2 = el.querySelector('.calls-detail'); if (d2) d2.focus({ preventScroll: window.matchMedia('(min-width: 900px)').matches }); }
  }

  window.SSViews.calls = { show: show };
})();
