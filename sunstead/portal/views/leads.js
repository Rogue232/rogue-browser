/* Leads: every real request from the client's website form, newest first, grouped by month.
   Tests, spam and repeat sends are never listed or counted.
   A plan with follow-up (none is sold today) also shows each lead's follow-up: the instant reply, the day-2 and day-7
   follow-ups, the review request, and whether the job was marked won, lost or done. The server only
   sends follow-up fields to those plans (portal-data, entitlements.followups). */
(function () {
  'use strict';
  var SS = window.SS, C = window.SSC, P = window.SSPlanCore, esc = SS.esc;
  var list = null, followups = false, query = '', excluded = null;

  // [key, full name, short name on the row track]
  var STEPS = [['instant', 'Instant reply', 'Reply'], ['day2', 'Day-2 follow-up', 'Day 2'], ['day7', 'Day-7 follow-up', 'Day 7'], ['review', 'Review request', 'Review']];
  var JOB = { open: 'Open', won: 'Won', lost: 'Lost', done: 'Job done' };

  // One follow-up step: { state: sent | due | held | failed | stopped | waiting, text }
  function step(f, kind) {
    var s = f.sends && f.sends[kind];
    if (s && s.status === 'sent') return { state: 'sent', text: 'Sent ' + C.day(s.at) };
    if (s && s.status === 'held') return { state: 'held', text: 'Held while sending is paused' };
    if (s && s.status === 'failed') return { state: 'failed', text: 'Didn\'t send. Sunstead is looking at it' };
    if (s && s.status === 'sending') return { state: 'due', text: 'Sending now' };
    if (kind === 'review') return f.status === 'done' ? { state: 'due', text: 'Goes out shortly' } : { state: 'waiting', text: 'Sent when you mark the job done' };
    if (f.replied_at) return { state: 'stopped', text: 'Not needed: they replied' };
    if (f.status === 'won' || f.status === 'lost' || f.status === 'done') return { state: 'stopped', text: 'Stopped: job marked ' + JOB[f.status].toLowerCase() };
    if (f.next_step === kind && f.next_due_at) return { state: 'due', text: 'Due ' + C.day(f.next_due_at) };
    return { state: 'waiting', text: 'Not due yet' };
  }
  function track(f) {
    if (!f) return '<span class="fu-none">Follow-up not running for this lead</span>';
    return '<ol class="fu-track">' + STEPS.map(function (s) {
      var x = step(f, s[0]);
      return '<li class="fu-' + x.state + '" title="' + esc(s[1] + ': ' + x.text) + '"><span class="fu-dot" aria-hidden="true"></span><span class="fu-label" aria-hidden="true">' + esc(s[2]) + '</span><span class="sr-only">' + esc(s[1]) + ': ' + esc(x.text) + '</span></li>';
    }).join('') + '</ol>';
  }
  function trackDetail(f) {
    if (!f) return '<p class="muted small">This lead didn\'t go through follow-up (no email address, or follow-up wasn\'t on yet when it arrived).</p>';
    return '<dl class="fu-detail">' + STEPS.map(function (s) { var x = step(f, s[0]); return '<div class="fu-' + x.state + '"><dt>' + esc(s[1]) + '</dt><dd>' + esc(x.text) + '</dd></div>'; }).join('') +
      '<div><dt>Job</dt><dd>' + esc(JOB[f.status] || 'Open') + (f.status_at && f.status !== 'open' ? ', ' + esc(C.day(f.status_at)) : '') + '</dd></div>' +
      (f.replied_at ? '<div><dt>They replied</dt><dd>' + esc(C.day(f.replied_at)) + '</dd></div>' : '') + '</dl>';
  }

  function summary() {
    var m = P.monthOf(), out = { instant: 0, follow: 0, review: 0, won: 0, lost: 0 };
    list.forEach(function (l) {
      var f = l.followup; if (!f) return;
      Object.keys(f.sends || {}).forEach(function (k) {
        var s = f.sends[k]; if (!s || s.status !== 'sent' || !s.at || P.monthOf(s.at) !== m) return;
        if (k === 'instant') out.instant++; else if (k === 'review') out.review++; else out.follow++;
      });
      if (f.status_at && P.monthOf(f.status_at) === m) { if (f.status === 'won') out.won++; if (f.status === 'lost') out.lost++; }
    });
    var cell = function (label, v) { return '<div class="mini"><span>' + esc(label) + '</span><b>' + v + '</b></div>'; };
    return '<h2 class="group-head">Follow-up in ' + esc(C.monthName(m, true)) + '<span>Emails sent for you, and jobs you marked</span></h2>' +
      '<section class="mini-row" aria-label="Follow-up in ' + esc(C.monthName(m, true)) + '">' + cell('Instant replies sent', out.instant) + cell('Follow-ups sent', out.follow) +
      cell('Review requests sent', out.review) + cell('Marked won', out.won) + cell('Marked lost', out.lost) + '</section>';
  }

  function leadRow(l) {
    var tel = l.phone ? String(l.phone).replace(/[^\d+]/g, '') : '';
    var f = l.followup;
    var job = followups && f && f.status && f.status !== 'open' ? '<span class="pill s-job-' + esc(f.status) + '">' + esc(JOB[f.status]) + '</span>' : '';
    return '<li><details class="lead"><summary>' +
      '<span class="lead-who"><b>' + esc(l.name || 'No name given') + '</b><span class="item-meta">' + esc(l.service || 'No service picked') + '</span></span>' +
      (followups ? '<span class="lead-fu">' + track(f) + '</span>' : '') +
      (followups ? '<span class="lead-job">' + job + '</span>' : '') + '<span class="lead-when"><time datetime="' + esc(l.received_at) + '">' + esc(C.when(l.received_at)) + '</time></span>' +
      '</summary><div class="lead-body">' +
      '<div class="lead-contact">' + (l.email ? '<a class="btn btn-ghost btn-sm" href="mailto:' + esc(l.email) + '">' + C.icon('mail') + esc(l.email) + '</a>' : '') +
        (tel ? '<a class="btn btn-ghost btn-sm" href="tel:' + esc(tel) + '">' + C.icon('phone') + esc(C.phone(l.phone)) + '</a>' : '') + '</div>' +
      (l.message ? '<blockquote class="lead-msg">' + esc(l.message) + '</blockquote>' : '<p class="muted small">No message.</p>') +
      '<p class="small muted">Sent from ' + esc(l.source_page ? C.pageName(l.source_page) : 'your website') + ' on ' + esc(C.when(l.received_at, { weekday: 'short', year: 'numeric' })) + '.</p>' +
      (followups ? '<h3 class="lead-sub">Follow-up</h3>' + trackDetail(f) : '') +
      '</div></details></li>';
  }

  function render() {
    var el = C.root('leads');
    var q = query.trim().toLowerCase();
    var shown = !q ? list : list.filter(function (l) { return [l.name, l.email, l.phone, l.service, l.message, l.source_page].join(' ').toLowerCase().indexOf(q) !== -1; });
    var groups = {}, order = [];
    shown.forEach(function (l) { var m = P.monthOf(l.received_at); if (!groups[m]) { groups[m] = []; order.push(m); } groups[m].push(l); });
    var body = !list.length ? C.empty('No leads yet', 'When someone sends the quote form on your website, they show up here and in your email within a minute.')
      : !shown.length ? C.empty('Nothing matches “' + query + '”', 'Try a name, an email or a service.')
      : order.map(function (m) {
        return '<section class="lead-month" aria-label="' + esc(C.monthName(m)) + '"><h2 class="group-head">' + esc(C.monthName(m)) + '<span>' + groups[m].length + ' ' + C.plural(groups[m].length, 'lead') + '</span></h2><ul class="leads' + (followups ? ' has-fu' : '') + '">' + groups[m].map(leadRow).join('') + '</ul></section>';
      }).join('');
    var noneRunning = followups && list.length && !list.some(function (l) { return l.followup; });
    var x = excluded || {}, nx = (x.test || 0) + (x.spam || 0) + (x.duplicate || 0);
    el.querySelector('.leads-body').innerHTML =
      (followups && list.length ? summary() : '') +
      (noneRunning ? '<div class="notice"><b>Follow-up emails haven\'t started yet.</b> Sunstead switches them on once your reply email is set up, and this page shows every one that goes out.</div>' : '') +
      (followups ? '<p class="fu-legend" aria-hidden="true"><span class="fu-sent"><i></i>Sent</span><span class="fu-due"><i></i>Due</span><span class="fu-waiting"><i></i>Not due yet</span><span class="fu-stopped"><i></i>Not needed</span></p>' : '') +
      body + (nx ? '<p class="ledger-note">Not counted this month: ' + nx + ' ' + C.plural(nx, 'test, spam or repeat send', 'tests, spam or repeat sends') + '.</p>' : '');
  }

  async function show() {
    var el = C.root('leads');
    if (!el.dataset.ready) {
      el.innerHTML = C.head({ title: 'Leads', sub: 'Every real request from your website form, newest first. Open one to see the full message.',
        actions: '<label class="search">' + C.icon('search') + '<span class="sr-only">Search leads</span><input type="search" id="leadSearch" placeholder="Search leads…" autocomplete="off"></label>' }) +
        '<div class="leads-body">' + C.skeleton(4) + '</div>';
      el.dataset.ready = '1';
      el.querySelector('#leadSearch').addEventListener('input', function (e) { query = e.target.value; if (list) render(); });
    }
    try {
      var d = await C.data('leads');
      list = d.leads || []; followups = !!d.followups; excluded = d.excluded;
      render();
    } catch (e) { el.querySelector('.leads-body').innerHTML = C.failed(e, 'leads'); }
  }

  window.SSViews.leads = { show: show };
})();
