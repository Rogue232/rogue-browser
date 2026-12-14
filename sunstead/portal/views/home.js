/* Home: this month at a glance. Leads first (form leads and, on Front Desk, phone leads, always
   separate), then visitors and reviews from Google, the changes left this month, the newest leads,
   the latest report, the setup checklist and the Google profile card. Every number is counted from stored rows by
   portal-data; a Google number that isn't connected says so instead of guessing. */
(function () {
  'use strict';
  var SS = window.SS, C = window.SSC, P = window.SSPlanCore, esc = SS.esc;

  function cell(label, value, foot, opts) {
    opts = opts || {};
    return '<div class="ledger-cell' + (opts.lead ? ' is-lead' : '') + (opts.missing ? ' is-missing' : '') + '">' +
      '<span class="ledger-label">' + esc(label) + '</span>' +
      '<span class="ledger-value">' + value + '</span>' +
      '<span class="ledger-foot">' + foot + '</span></div>';
  }
  // Why a Google number is missing: never connected, or connected once and access has since stopped.
  function missingWhy(g, which) {
    return g.status && g.status[which] === 'error' ? 'Google access stopped working' : 'Google access not connected yet';
  }
  function gcell(label, g, key, which, prevMonth) {
    if (!g.connected || !g.connected[which]) return cell(label, '–', '<span class="cmp">' + missingWhy(g, which) + '</span>', { missing: true });
    var v = g[key] || {};
    if (v.now == null) return cell(label, '–', '<span class="cmp">Not available yet</span>', { missing: true });
    return cell(label, C.num(v.now), C.compare(v.now, v.prev, prevMonth));
  }
  function reviewsCell(g) {
    if (!g.connected || !g.connected.gbp) return cell('Reviews', '–', '<span class="cmp">' + missingWhy(g, 'gbp') + '</span>', { missing: true });
    if (g.reviewsTotal == null) return cell('Reviews', '–', '<span class="cmp">Not available yet</span>', { missing: true });
    var nr = g.newReviews && g.newReviews.now != null ? g.newReviews.now : null;
    return cell('Reviews', C.num(g.reviewsTotal) + (g.rating != null ? '<small class="rating">' + Number(g.rating).toFixed(1) + '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2.6l2.9 5.9 6.5.95-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.05 1.1-6.5-4.7-4.6 6.5-.95z"/></svg><span class="sr-only"> out of 5</span></small>' : ''),
      '<span class="cmp">' + (nr == null ? 'On Google' : nr + ' new this month') + '</span>');
  }

  function ledger(n, ent) {
    var g = n.google || { connected: {} }, cells = [];
    cells.push(cell('Leads', C.num(n.leads.now || 0), C.compare(n.leads.now, n.leads.prev, n.prev), { lead: true }));
    if (ent.phoneLeads && n.phoneLeads) cells.push(cell('Phone leads', C.num(n.phoneLeads.now || 0), C.compare(n.phoneLeads.now, n.phoneLeads.prev, n.prev), { lead: true }));
    if (ent.calls && n.calls) cells.push(cell('Calls answered', C.num(n.calls.now || 0), C.compare(n.calls.now, n.calls.prev, n.prev)));
    cells.push(gcell('Visitors', g, 'visitors', 'ga4', n.prev));
    if (!ent.calls) cells.push(gcell('Calls from Google', g, 'gbpCalls', 'gbp', n.prev));
    cells.push(reviewsCell(g));
    var x = n.leads.excluded || {}, out = [];
    if (x.test) out.push(x.test + ' ' + C.plural(x.test, 'test'));
    if (x.spam) out.push(x.spam + ' spam');
    if (x.duplicate) out.push(x.duplicate + ' ' + C.plural(x.duplicate, 'repeat send'));
    return '<section class="ledger" aria-label="' + esc(C.monthName(n.month)) + ' so far" style="--cells:' + cells.length + '">' + cells.join('') + '</section>' +
      '<p class="ledger-note">' + (ent.phoneLeads ? 'Leads are requests from your website form. Phone leads are answered calls tagged New lead. They are counted separately. ' : 'Leads are real requests from your website form. ') +
      (out.length ? 'Not counted this month: ' + esc(out.join(', ')) + '.' : 'Tests and spam are never counted.') + '</p>';
  }

  function leadsPanel(list) {
    var body = list.length ? '<ul class="items">' + list.map(function (l) {
      var contact = [l.email ? '<a href="mailto:' + esc(l.email) + '">' + esc(l.email) + '</a>' : '', l.phone ? '<a href="tel:' + esc(String(l.phone).replace(/[^\d+]/g, '')) + '">' + esc(C.phone(l.phone)) + '</a>' : ''].filter(Boolean).join('');
      return '<li class="item"><div class="item-main"><b>' + esc(l.name || 'No name given') + '</b><span class="item-meta">' + esc(l.service || 'No service picked') + (l.source_page ? ' · from ' + esc(C.pageName(l.source_page)) : '') + '</span>' +
        (contact ? '<span class="item-contact">' + contact + '</span>' : '') + '</div><time class="item-side" datetime="' + esc(l.received_at) + '">' + esc(C.ago(l.received_at)) + '</time></li>';
    }).join('') + '</ul>' : C.empty('No leads yet this month', 'When someone sends the quote form on your website, they show up here and in your email within a minute.');
    return C.panel({ id: 'homeLeads', title: 'Newest leads', action: list.length ? '<a class="link-arrow" href="#/leads">All leads' + C.icon('arrow') + '</a>' : '', body: body });
  }

  function changesPanel(a, history, readOnly) {
    if (!a) return '';
    var segs = '';
    for (var i = 0; i < a.limit; i++) segs += '<i class="' + (i < a.used ? 'on' : '') + '"></i>';
    var open = (history || []).filter(function (q) { return q.status !== 'done'; }).slice(0, 3);
    var queued = a.queued.length ? '<p class="allow-queue">' + a.queued.length + ' ' + C.plural(a.queued.length, 'change') + ' waiting for ' + esc(C.monthName(a.queued[0].month, true)) + '. ' + (a.queued.length === 1 ? 'It starts' : 'They start') + ' then.</p>' : '';
    var list = open.length ? '<ul class="items compact">' + open.map(function (q) {
      return '<li class="item"><a class="item-main" href="#/changes/' + esc(q.id) + '"><b>' + esc(q.title) + '</b><span class="item-meta">Sent ' + esc(C.day(q.created_at)) + '</span></a><span class="item-side">' + C.statusPill(q) + '</span></li>';
    }).join('') + '</ul>' : '<p class="muted small">Nothing open right now.</p>';
    return C.panel({ id: 'homeChanges', title: 'Website changes', action: '<a class="link-arrow" href="#/changes">All changes' + C.icon('arrow') + '</a>',
      body: '<div class="allow"><div class="allow-line"><b>' + esc(a.line) + '</b><span class="allow-segs" aria-hidden="true">' + segs + '</span></div>' +
        '<p class="allow-help">Fixes, like a broken link or a typo, never count.' + (a.extra ? ' Includes ' + a.extra + ' extra from Sunstead this month.' : '') + '</p>' + queued + '</div>' + list +
        (readOnly ? '' : '<div class="actions"><a class="btn btn-ghost btn-sm" href="#/changes/new">' + C.icon('plus') + 'Request a change</a></div>') });
  }

  function setupPanel(s) {
    var c = s.checklist;
    if (c.complete) return '';
    return C.panel({ id: 'homeSetup', title: 'Getting set up', sub: c.done + ' of ' + c.total + ' done', cls: 'setup-panel',
      body: '<ol class="checklist">' + c.steps.map(function (x) {
        return '<li class="ck-' + x.state + '"><span class="ck-mark" aria-hidden="true">' + (x.state === 'done' ? C.icon('check') : x.state === 'missing' ? '!' : '') + '</span><span><b>' + esc(x.label) + '</b><span class="ck-detail">' + esc(x.detail) + '</span></span><span class="sr-only">' + (x.state === 'done' ? 'Done' : x.state === 'missing' ? 'Needs attention' : 'Not done yet') + '</span></li>';
      }).join('') + '</ol>' +
      (c.steps.some(function (x) { return (x.key === 'gbp' || x.key === 'ga4') && x.state !== 'done'; }) ? '<p class="small muted setup-why">Until Google access is granted, your visitor and review numbers stay empty: we never estimate them.</p>' : '') });
  }

  function sitePanel(p, s) {
    var href = C.siteHref(p.domain), chk = s.lastCheck;
    var status = !chk ? '<span class="dot"></span>No site check yet' : chk.ok ? '<span class="dot up"></span>Up at the last check, ' + esc(C.ago(chk.checked_at).toLowerCase()) : '<span class="dot down"></span>Didn\'t answer at the last check, ' + esc(C.ago(chk.checked_at).toLowerCase()) + '. We\'re on it.';
    return C.panel({ id: 'homeSite', title: 'Your website', body: '<p class="site-url">' + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(String(p.domain).replace(/^https?:\/\//, '')) + C.icon('ext') + '</a>' : 'Not live yet') + '</p>' +
      '<p class="site-status">' + status + '</p><p class="small muted">Checked automatically every day.</p>' });
  }

  function reportPanel(r) {
    if (!r) return C.panel({ id: 'homeReport', title: 'Monthly report', body: '<p class="muted">Your first report arrives on the 1st of next month, in your email and here.</p>' });
    var name = C.monthName(r.month);
    return C.panel({ id: 'homeReport', title: 'Monthly report', cls: 'report-teaser',
      body: '<p class="rt-line"><b>' + esc(name) + '</b> is ready to read.</p><div class="actions"><a class="btn btn-sm" href="#/reports/' + esc(r.id) + '">Open the report</a></div>' });
  }

  function inactive(p) {
    var pending = p.plan_status === 'pending', inact = p.plan_status === 'inactive';
    var title = pending ? 'Your payment isn\'t finished yet' : inact ? 'Your plan isn\'t active' : 'Pick a plan to get started';
    var text = pending ? 'Your plan starts as soon as the payment goes through.' : inact ? 'Your site stays up. Restart a plan whenever you\'re ready and everything here comes back on.' : 'Every website runs on a plan. Each one includes everything in the plan before it.';
    var btn = C.state.readOnly ? '' : pending && SS.PLANS[p.pending_plan] ? '<button class="btn" type="button" data-start-plan="' + esc(p.pending_plan) + '">Finish checkout</button>' : '<a class="btn" href="#/plan">' + (inact ? 'Restart a plan' : 'See the plans') + '</a>';
    return '<section class="panel callout"><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p>' + (btn ? '<div class="actions">' + btn + '</div>' : '') + '</section>';
  }

  async function show() {
    var el = C.root('home'), st = C.state, p = st.profile, ent = st.ent;
    // #/home/google is the Google profile page (portal/views/google.js); it draws in Home's place.
    if (window.SSGoogle && window.SSGoogle.here()) { delete el.dataset.ready; return window.SSGoogle.show(el); }
    var month = P.monthOf();
    var biz = p.business_name ? esc(p.business_name) : 'your business';
    var top = C.head({ title: C.monthName(month), sub: ent.active ? 'What the website for ' + biz + ' brought in this month, and what Sunstead is working on.' : '' });
    if (!el.dataset.ready) el.innerHTML = top + '<div class="ledger is-loading">' + C.skeleton(2) + '</div>';
    var d;
    try { d = await C.data('home'); } catch (e) { el.innerHTML = top + C.failed(e, 'home'); return; }
    el.dataset.ready = '1';
    if (!ent.active) {
      el.innerHTML = top + inactive(p) + '<div class="grid-main"><div>' + setupPanel(d.setup) + '</div></div>';
      return;
    }
    var history = st.history;
    // The Google profile card leads the column while it is waiting on the client, and sits last once it isn't.
    var g = d.setup.gbp, gcard = window.SSGoogle ? window.SSGoogle.card(g) : '';
    var theirMove = g && g.card && !g.card.done && !g.card.bad && g.card.status !== 'manager_invited';
    var right = (theirMove ? gcard : '') + changesPanel(d.allowance, history, st.readOnly) + setupPanel(d.setup) + sitePanel(p, d.setup) + (theirMove ? '' : gcard);
    el.innerHTML = top + (d.numbers ? ledger(d.numbers, ent) : '') +
      '<div class="grid-main"><div class="col">' + leadsPanel(d.latestLeads || []) + (ent.reports ? reportPanel(d.latestReport) : '') + '</div><div class="col">' + right + '</div></div>';
  }

  // The changes panel reads the request list, which may arrive after the home numbers.
  document.addEventListener('ss:history', function () { if (window.SSShell.current() === 'home' && C.root('home').dataset.ready && !(window.SSGoogle && window.SSGoogle.here())) show(); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-start-plan]');
    if (b && !C.state.readOnly) SS.startCheckout(b.getAttribute('data-start-plan'), b);
  });

  window.SSViews.home = { show: show };
})();
