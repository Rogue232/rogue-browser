/* Owner view: the exception queue (#/exceptions). One list, oldest first: failed payments, disputes and
   refunds, change requests that failed two rounds, reports that need a note, missing Google access, a
   Google profile invite waiting to be confirmed, sites
   that are down, payments that didn't match an account, and Front Desk lines that didn't release.
   Built server-side by admin-console (netlify/lib/admin-console.js exceptionItems), so the queue, the
   badge in the menu and each client's row all count the same things. Resolving goes through
   admin-client (flag_resolve, incident_close), which writes the audit row. */
(function () {
  'use strict';
  var SS = window.SS, U = window.SSA, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var filter = 'all';
  // Kinds grouped the way Nick acts on them.
  var GROUPS = {
    money: { label: 'Payments', kinds: ['payment_failed', 'refund', 'dispute', 'unmatched_payment'] },
    sites: { label: 'Websites', kinds: ['site_down'] },
    google: { label: 'Google', kinds: ['google_missing', 'gbp_confirm'] },
    work: { label: 'Requests and reports', kinds: ['request_two_rounds', 'report_needs_note'] },
    lines: { label: 'Phone lines', kinds: ['teardown_failed'] }
  };
  function groupOf(kind) { for (var k in GROUPS) if (GROUPS[k].kinds.indexOf(kind) !== -1) return k; return 'other'; }
  var TONE = { money: 'bad', sites: 'bad', google: 'pending', work: 'pending', lines: 'bad', other: 'none' };
  function age(iso) {
    if (!iso) return '';
    var h = (Date.now() - Date.parse(iso)) / 3600000;
    if (h < 1) return 'just now'; // also a timestamp a few minutes ahead of this computer's clock
    if (h < 24) return Math.floor(h) + 'h';
    var d = Math.floor(h / 24); return d + (d === 1 ? ' day' : ' days');
  }

  function render() {
    window.SSShell.setSub(null);
    var all = (U.state.console.exceptions || []).slice();
    if (U.state.consoleError) {
      $('exceptionsRoot').innerHTML = U.head(null, 'Exception queue', null, null, 'exTitle') + '<div class="notice warn" role="alert"><b>The queue didn\'t load.</b> ' + esc(U.state.consoleError) + '</div>';
      return;
    }
    var counts = { all: all.length }; Object.keys(GROUPS).forEach(function (g) { counts[g] = all.filter(function (x) { return groupOf(x.kind) === g; }).length; });
    var shown = all.filter(function (x) { return filter === 'all' || groupOf(x.kind) === filter; });
    var tabs = [['all', 'All']].concat(Object.keys(GROUPS).filter(function (g) { return counts[g] || filter === g; }).map(function (g) { return [g, GROUPS[g].label]; }));
    $('exceptionsRoot').innerHTML =
      U.head(null, 'Exception queue', 'Everything that needs you, oldest first. Fix it here or on the client\'s page; each fix is written to their audit trail.', null, 'exTitle') +
      (all.length > 1 ? '<div class="seg-filter" role="group" aria-label="Show exceptions">' + tabs.map(function (t) {
        return '<button type="button" aria-pressed="' + (filter === t[0]) + '" data-ex-filter="' + t[0] + '">' + esc(t[1]) + ' <span class="count">' + counts[t[0]] + '</span></button>';
      }).join('') + '</div>' : '') +
      (shown.length ? '<ol class="xq">' + shown.map(item).join('') + '</ol>'
        : '<section class="panel xq-clear"><div class="empty"><span class="xq-ok" aria-hidden="true">' + U.ic('check') + '</span><p class="empty-title">Nothing needs you</p><p>Failed payments, sites that go down, missing Google access and anything else that needs a person shows up here the moment it happens.</p></div></section>');
  }
  // The business shows beside the tag, so a title that starts with it drops the repeat.
  function title(x) {
    var t = String(x.title || ''), b = String(x.business || '');
    return b && t.indexOf(b + ': ') === 0 ? t.slice(b.length + 2).replace(/^./, function (c) { return c.toUpperCase(); }) : t;
  }
  function item(x) {
    var g = groupOf(x.kind), acts = [];
    if (x.kind === 'gbp_confirm') acts.push('<a class="btn btn-sm" href="#/clients/' + esc(x.businessId) + '">Confirm on their page</a>');
    else if (x.businessId) acts.push('<a class="btn btn-ghost btn-sm" href="#/clients/' + esc(x.businessId) + '">Open client</a>');
    if (x.kind === 'unmatched_payment') acts.push('<a class="btn btn-sm" href="#/billing">Link it in Billing</a>');
    if (x.kind === 'google_missing') acts.push('<a class="btn btn-sm" href="#/clients/' + esc(x.businessId) + '">Add Google IDs</a>');
    if (x.resolve) acts.push('<button type="button" class="btn btn-sm" data-ex-resolve="' + esc(x.resolve.action) + '" data-id="' + esc(String(x.resolve.id)) + '">' + (x.resolve.action === 'incident_close' ? 'Close' : 'Mark resolved') + '</button>');
    return '<li class="xq-item xq-' + g + '">' +
      '<div class="xq-when"><b>' + esc(age(x.since)) + '</b><span>' + esc(U.day(x.since)) + '</span></div>' +
      '<div class="xq-main"><div class="xq-tags">' + U.pill(x.label, TONE[g]) + (x.business ? '<span class="xq-biz">' + esc(x.business) + '</span>' : '') + (x.amountCents ? '<span class="xq-biz">' + esc(SS.money(x.amountCents)) + '</span>' : '') + '</div>' +
        '<b class="xq-title">' + esc(title(x)) + '</b>' + (x.detail ? '<p class="xq-detail">' + esc(x.detail) + '</p>' : '') + '</div>' +
      '<div class="xq-acts">' + acts.join('') + '</div></li>';
  }
  async function resolve(btn) {
    var action = btn.getAttribute('data-ex-resolve'), id = btn.getAttribute('data-id'), x = (U.state.console.exceptions || []).filter(function (e) { return e.resolve && String(e.resolve.id) === id; })[0];
    U.busy(btn, true, 'Saving…');
    var r = await SS.api('admin-client', { action: action, id: id, business_id: x && x.businessId });
    U.busy(btn, false);
    if (!r.ok) { U.toast((r.data && r.data.error) || 'That didn\'t save. Please try again.', 'warn'); return; }
    U.toast(action === 'incident_close' ? 'Closed' : 'Resolved', 'ok');
    await U.refresh();
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest('#exceptionsRoot')) return;
    var f = e.target.closest('[data-ex-filter]'); if (f) { filter = f.getAttribute('data-ex-filter'); render(); var nb = document.querySelector('[data-ex-filter="' + filter + '"]'); if (nb) nb.focus(); return; }
    var b = e.target.closest('[data-ex-resolve]'); if (b) resolve(b);
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.exceptions = { show: render };
})();
