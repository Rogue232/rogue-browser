/* Owner view: the client list (#/clients, the admin home) and one client's page (#/clients/<id>).
   The list reads admin-console (plan, billing, site, leads this month, setup state, plan-rule usage) so a
   problem shows on the row without opening anything. The client page carries every tool needed to run a
   client's plan: setup steps, the Google profile, Google IDs and pulls, the Front Desk line, plan-rule overrides, lead forms,
   reports, the plan itself, notes, files, and that client's audit trail. Each change goes through
   admin-client / admin-account / admin-notes / files, which re-check is_admin and write an audit row. */
(function () {
  'use strict';
  var SS = window.SS, U = window.SSA, R = window.SSRequestCore, P = window.SSPlanCore, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var filter = 'all', query = '';
  var detail = { id: null, data: null, error: null };
  var FD_RATE = SS.money(P.PLAN_CENTS.front_desk); // the catalog's price, via the generated offer
  var FILTERS = [['all', 'All'], ['attention', 'Need you'], ['setup', 'Setup not finished']].concat(P.PLAN_ORDER.map(function (k) { return [k, P.PLAN_NAMES[k]]; }));
  var CLASS_WORDS = { real: 'Lead', test: 'Test', spam: 'Spam', duplicate: 'Duplicate', other: 'Other form' };
  var CLASS_TONE = { real: 's-lead', test: 'none', spam: 's-spam', duplicate: 'none', other: 'none' };
  var PAY_WORDS = { invoice_paid: ['Paid', 'ok'], invoice_failed: ['Failed', 'bad'], refund: ['Refunded', 'none'], dispute: ['Disputed', 'bad'] };
  var LINE_WORDS = { not_started: 'Not started', setting_up: 'Being set up', live: 'Answering calls' };

  function idFromHash() { var m = (location.hash || '').match(/^#\/clients\/([0-9a-f-]{36})$/i); return m ? m[1].toLowerCase() : null; }
  function monthWord(m) { return m ? P.monthName(m, { month: 'long', year: undefined }) : ''; }
  function needsYou(c) { return c.exceptions > 0 || (c.billing && c.billing.key === 'failed') || (c.site && (c.site.key === 'down' || c.site.key === 'warn')); }
  function matches(c) {
    if (filter === 'attention') return needsYou(c);
    if (filter === 'setup') return c.setup && !c.setup.complete && c.billing.key !== 'ended';
    if (P.PLAN_ORDER.indexOf(filter) !== -1) return c.plan === filter;
    return true;
  }
  function phoneHref(n) { return 'tel:' + String(n || '').replace(/[^\d+]/g, ''); }

  /* ======================= the list ======================= */
  function renderList() {
    window.SSShell.setSub(null);
    var con = U.state.console, rows = con.clients || [], month = con.month || P.monthOf();
    if (U.state.consoleError) {
      $('clientsRoot').innerHTML = U.head(null, 'Clients', null, null, 'clTitle') + '<div class="notice warn" role="alert"><b>The client list didn\'t load.</b> ' + esc(U.state.consoleError) + ' <button type="button" class="linkbtn" data-cl-retry>Try again</button></div>';
      return;
    }
    var counts = {}; FILTERS.forEach(function (f) { var o = filter; filter = f[0]; counts[f[0]] = rows.filter(matches).length; filter = o; });
    var q = query.toLowerCase();
    var shown = rows.filter(function (c) { return matches(c) && (!q || [c.business, c.email, c.domain, c.owner, c.planName].join(' ').toLowerCase().indexOf(q) !== -1); })
      .sort(function (a, b) { return (needsYou(b) ? 1 : 0) - (needsYou(a) ? 1 : 0) || String(a.business || a.email).localeCompare(String(b.business || b.email)); });
    var onPlan = rows.filter(function (c) { return ['active', 'free_month', 'held', 'comp', 'failed'].indexOf(c.billing.key) !== -1; }).length;
    var freeMonth = rows.filter(function (c) { return c.billing.key === 'free_month'; }).length;
    var down = rows.filter(function (c) { return c.site.key === 'down'; }).length;
    var setupOpen = rows.filter(function (c) { return !c.setup.complete && c.billing.key !== 'ended'; }).length;
    var ex = (con.exceptions || []).length;
    var oldest = ex ? con.exceptions[0] : null;

    $('clientsRoot').innerHTML =
      U.head(null, 'Clients', 'Every client on one screen: plan, billing, website, leads this month and setup. Anything that needs you sorts to the top.',
        '<button type="button" class="btn btn-ghost btn-sm" data-comp-open>' + U.ic('plus') + 'Add a complimentary client</button>', 'clTitle') +
      (ex ? '<a class="attn-strip" href="#/exceptions">' + U.ic('alert') + '<span><b>' + ex + (ex === 1 ? ' thing needs you' : ' things need you') + '</b> Oldest: ' + esc(oldest.label) + ' at ' + esc(oldest.business) + ', ' + esc(U.ago(oldest.since)) + '</span>' + U.ic('chevron', 'attn-go') + '</a>' : '') +
      (con.unavailable && con.unavailable.length ? '<p class="notice small">Some tables aren\'t there yet (' + esc(con.unavailable.join(', ')) + '), so their parts read as empty. Run the Dec 7 migration to fill them.</p>' : '') +
      '<div class="ledger" style="--cells:4">' +
        cell('On a plan', onPlan, freeMonth ? freeMonth + ' in their free month' : 'Paying, comped or past due') +
        cell('Exceptions', ex, ex ? '<a class="link" href="#/exceptions">Open the queue</a>' : 'Nothing waiting', ex ? 'is-bad' : '') +
        cell('Setup not finished', setupOpen, setupOpen ? 'Missing steps show on each row' : 'Every client is set up') +
        cell('Sites down', down, down ? 'See the Website column' : 'All sites answered at last check', down ? 'is-bad' : '') +
      '</div>' +
      '<section class="panel" aria-labelledby="clListH">' +
        '<div class="panel-head"><div><h2 id="clListH">' + esc(FILTERS.filter(function (f) { return f[0] === filter; })[0][1] === 'All' ? 'All clients' : FILTERS.filter(function (f) { return f[0] === filter; })[0][1]) + '</h2>' +
          '<p class="panel-sub">Leads are real form requests in ' + esc(monthWord(month)) + '. Spam, tests and your own test sends are never counted.</p></div></div>' +
        '<div class="list-tools"><div class="seg-filter" role="group" aria-label="Show clients">' + FILTERS.map(function (f) {
          return '<button type="button" aria-pressed="' + (filter === f[0]) + '" data-cl-filter="' + f[0] + '">' + esc(f[1]) + ' <span class="count">' + counts[f[0]] + '</span></button>';
        }).join('') + '</div>' +
        '<label class="search"><span class="sr-only">Search clients</span>' + U.ic('search') + '<input type="search" id="clSearch" placeholder="Search name, email or domain…" spellcheck="false" value="' + esc(query) + '" autocomplete="off"></label></div>' +
        (shown.length ? '<div class="ctable" role="table" aria-label="Clients">' +
          '<div class="crow crow-head" role="row"><span role="columnheader">Client</span><span role="columnheader">Plan</span><span role="columnheader">Billing</span><span role="columnheader">Website</span><span role="columnheader" class="num">Leads</span><span role="columnheader">Setup</span><span role="columnheader">Changes</span></div>' +
          shown.map(clientRow).join('') + '</div>'
          : U.emptyState(rows.length ? 'No clients match' : 'No clients yet', rows.length ? 'Try another filter or search.' : 'Clients appear here when they sign up or are added.')) +
      '</section>';
  }
  function cell(label, value, foot, cls) {
    return '<div class="ledger-cell ' + (cls || '') + '"><span class="ledger-label">' + esc(label) + '</span><b class="ledger-value">' + esc(String(value)) + '</b><span class="cmp">' + foot + '</span></div>';
  }
  function clientRow(c) {
    var segs = '';
    for (var i = 0; i < c.setup.total; i++) segs += '<i class="' + (i < c.setup.done ? 'on' : '') + '"></i>';
    var usage = c.usage ? c.usage.used + ' of ' + c.usage.limit + (c.usage.queued ? ' · ' + c.usage.queued + ' queued' : '') : '—';
    return '<a class="crow" role="row" href="#/clients/' + esc(c.id) + '">' +
      '<span role="cell" class="c-name"><b>' + esc(c.business || c.email) + (c.exceptions ? ' <span class="x-badge">' + c.exceptions + ' to fix</span>' : '') + '</b><span class="c-sub">' + esc(c.domain || c.email) + '</span></span>' +
      '<span role="cell" class="c-plan"><span class="c-k">Plan</span>' + (c.plan ? '<b>' + esc(c.planName) + (c.legacy ? ' (older rate)' : '') + '</b><span class="c-sub">' + esc(SS.money(c.rateCents)) + '/mo</span>' : '<span class="c-sub">No plan</span>') + '</span>' +
      '<span role="cell" class="c-bill"><span class="c-k">Billing</span>' + U.billingPill(c.billing) + '</span>' +
      '<span role="cell" class="c-site"><span class="c-k">Website</span>' + U.sitePill(c.site) + '</span>' +
      '<span role="cell" class="c-leads num"><span class="c-k">Leads</span><b>' + c.leadsThisMonth + '</b></span>' +
      '<span role="cell" class="c-setup"><span class="c-k">Setup</span><span class="mini-segs" aria-hidden="true">' + segs + '</span><span class="c-sub">' + (c.setup.complete ? 'Done' : esc(c.setup.done + ' of ' + c.setup.total)) + '</span>' +
        (c.setup.complete ? '' : '<span class="sr-only">Missing: ' + esc(c.setup.missing.join(', ')) + '</span>') + '</span>' +
      '<span role="cell" class="c-use"><span class="c-k">Changes</span><span class="c-sub">' + esc(usage) + '</span></span>' +
    '</a>';
  }

  /* ======================= one client ======================= */
  async function renderDetail(id) {
    var base = U.state.names[id] || {};
    window.SSShell.setSub(base.business_name || base.email || 'Client');
    if (detail.id !== id || !detail.data) {
      $('clientsRoot').innerHTML = back() + '<div class="ph"><div class="ph-text"><h1 id="cdTitle">' + esc(base.business_name || base.email || 'Client') + '</h1></div></div>' +
        '<div class="ledger is-loading"><div class="skeleton" style="width:40%"></div><div class="skeleton" style="width:70%"></div></div><section class="panel"><div class="skeleton" style="width:50%"></div><div class="skeleton" style="width:80%"></div><div class="skeleton" style="width:65%"></div></section>';
    }
    await fetchDetail(id);
    if (idFromHash() !== id) return;
    draw();
  }
  async function fetchDetail(id) {
    var r = await SS.api('admin-console?client=' + encodeURIComponent(id), null, 'GET');
    detail = { id: id, data: r.ok ? r.data : null, error: r.ok ? null : ((r.data && r.data.error) || 'This client didn\'t load.') };
  }
  function back() { return '<a class="back-link" href="#/clients">' + U.ic('back') + 'All clients</a>'; }

  function draw() {
    var d = detail.data, id = detail.id;
    if (!d) {
      $('clientsRoot').innerHTML = back() + '<div class="notice warn" role="alert"><b>This client didn\'t load.</b> ' + esc(detail.error || '') + ' <button type="button" class="linkbtn" data-cl-reload>Try again</button></div>';
      return;
    }
    var p = d.profile, e = d.entitlements, month = d.month || P.monthOf(), fd = e.plan === 'front_desk';
    window.SSShell.setSub(p.business_name || p.email);
    var since = p.created_at ? new Date(p.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '';
    var kicker = (e.plan ? esc(U.planLine(p)) + (e.legacy ? ' (older plan, ' + P.PLAN_NAMES.core + ' rules)' : '') : 'No plan') + (since ? ' · client since ' + esc(since) : '');
    var contact = [p.owner_first_name ? esc(p.owner_first_name) : '', p.email ? '<a class="link" href="mailto:' + esc(p.email) + '">' + esc(p.email) + '</a>' : '', p.phone ? '<a class="link" href="' + esc(phoneHref(p.phone)) + '">' + esc(p.phone) + '</a>' : '',
      (d.setup.site_url || p.domain) ? '<a class="link" href="' + esc(siteUrl(d.setup.site_url || p.domain)) + '" target="_blank" rel="noopener">' + esc(String(d.setup.site_url || p.domain).replace(/^https?:\/\//, '')) + '</a>' : ''].filter(Boolean).join(' · ');

    $('clientsRoot').innerHTML = back() +
      '<header class="ph"><div class="ph-text"><h1 id="cdTitle">' + esc(p.business_name || p.email) + '</h1><p class="ph-meta">' + kicker + '</p><p class="ph-sub">' + contact + '</p></div>' +
        '<div class="ph-actions"><a class="btn btn-ghost btn-sm" href="/portal/dashboard.html?as=' + esc(id) + '" target="_blank" rel="noopener">' + U.ic('eye') + 'See their portal</a>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="welcome">' + U.ic('mail') + 'Resend welcome email</button></div></header>' +
      (d.unavailable && d.unavailable.length ? '<p class="notice small">Not readable yet: ' + esc(d.unavailable.join(', ')) + '. Those parts read as empty until the Dec 7 migration runs.</p>' : '') +
      statusLedger(d, month, fd) +
      '<div class="grid-main">' +
        '<div class="col">' + setupPanel(d) + emailsPanel(d) + changesPanel(d, month) + leadsPanel(d, month) + (e.calls ? callsPanel(d) : '') + reportsPanel(d) + '</div>' +
        '<div class="col">' + planPanel(d) + previewsPanel(d) + (fd || d.line.status !== 'not_started' ? linePanel(d, fd) : '') + gbpPanel(d) + googlePanel(d) + routesPanel(d) + signinPanel(d) + legalPanel(d) + flagsPanel(d) + notesPanel(d) + filesPanel() + trailPanel(d) + '</div>' +
      '</div>';
    loadFiles(id);
  }
  function siteUrl(v) { return /^https?:\/\//i.test(v) ? v : 'https://' + v; }

  function statusLedger(d, month, fd) {
    var b = d.billing, s = d.site, p = d.profile, a = d.allowance, lc = d.leadCounts || { real: 0, spam: 0, test: 0 };
    var billFoot = b.key === 'held' ? (b.why === 'line' ? 'The ' + FD_RATE + ' starts when you mark the line live' : 'The free month starts when you mark the site live') : b.key === 'free_month' ? 'First charge ' + U.day(b.until || p.trial_ends_at) : p.next_billing_date && (b.key === 'active' || b.key === 'failed') ? 'Next charge ' + U.day(p.next_billing_date) : b.key === 'comp' ? 'No charge' : '';
    var siteFoot = s.at ? 'Checked ' + U.when(s.at) : s.since ? 'Down since ' + U.when(s.since) : s.key === 'not_live' ? 'Being built' : 'No check yet';
    var leadFoot = (fd && d.callCounts ? '<b>' + d.callCounts.leads + '</b> phone ' + (d.callCounts.leads === 1 ? 'lead' : 'leads') + ', counted separately' : (lc.spam || lc.test ? (lc.spam + lc.test) + ' spam or test not counted' : 'Spam and tests never count'));
    var useFoot = !d.entitlements.changes ? 'Not part of their plan' : a.queued.length ? a.queued.length + ' waiting for a later month' : a.extra ? 'Includes ' + a.extra + ' extra from you' : 'Fixes never count';
    return '<div class="ledger" style="--cells:4">' +
      '<div class="ledger-cell ' + (b.key === 'failed' ? 'is-bad' : '') + '"><span class="ledger-label">Billing</span><b class="ledger-value is-word">' + esc(b.label) + '</b><span class="cmp">' + esc(billFoot) + '</span></div>' +
      '<div class="ledger-cell ' + (s.key === 'down' || s.key === 'warn' ? 'is-bad' : '') + '"><span class="ledger-label">Website</span><b class="ledger-value is-word">' + esc(s.label) + '</b><span class="cmp">' + esc(siteFoot) + '</span></div>' +
      '<div class="ledger-cell is-lead"><span class="ledger-label">Leads in ' + esc(monthWord(month)) + '</span><b class="ledger-value">' + lc.real + '</b><span class="cmp">' + leadFoot + '</span></div>' +
      '<div class="ledger-cell"><span class="ledger-label">Changes in ' + esc(monthWord(month)) + '</span><b class="ledger-value">' + (d.entitlements.changes ? a.used + '<small>of ' + a.limit + '</small>' : '—') + '</b><span class="cmp">' + esc(useFoot) + '</span></div>' +
    '</div>';
  }

  // Setup checklist, the same steps the client sees, each with the action that moves it.
  function setupPanel(d) {
    var c = d.checklist, s = d.setup;
    var act = function (x) {
      if (x.key === 'site') return toggle('site_live', !!s.site_live_at, 'Mark live', 'Mark not live');
      if (x.key === 'domain') return toggle('domain_connected', !!s.domain_connected_at, 'Mark connected', 'Mark not connected');
      if (x.key === 'gbp' || x.key === 'ga4') return x.state === 'done' ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-jump="gPanel">Add the ID</button>';
      if (x.key === 'phone') return x.state === 'done' ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-jump="linePanel">Line status</button>';
      if (x.key === 'check') return '<button type="button" class="btn btn-ghost btn-sm" data-act="health">Check now</button>';
      if (x.key === 'plan') return x.state === 'done' ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-jump="planPanel">Plan</button>';
      return '';
    };
    return U.panel({ id: 'setupPanel', title: 'Setup', sub: c.complete ? 'Every step is done.' : c.done + ' of ' + c.total + ' done. A missing Google grant means an empty report, so it shows here.',
      body: '<ol class="checklist has-acts">' + c.steps.map(function (x) {
        return '<li class="ck-' + x.state + '"><span class="ck-mark" aria-hidden="true">' + (x.state === 'done' ? U.ic('check') : x.state === 'missing' ? '!' : '') + '</span>' +
          '<span><b>' + esc(x.label) + '</b><span class="ck-detail">' + esc(x.detail) + '</span><span class="sr-only">' + (x.state === 'done' ? 'Done' : x.state === 'missing' ? 'Needs attention' : 'Not done yet') + '</span></span>' +
          '<span class="ck-act">' + act(x) + '</span></li>';
      }).join('') + '</ol>' +
      '<form class="inline-form" id="siteUrlForm" novalidate><div class="field"><label for="suUrl">Website address</label><input id="suUrl" type="url" inputmode="url" autocomplete="url" spellcheck="false" placeholder="https://example.com" value="' + esc(s.site_url || '') + '"></div>' +
      '<button class="btn btn-ghost btn-sm" type="submit">Save</button></form><div class="notice" id="setupMsg" hidden></div>' });
  }
  // Emails: what this client has been sent from the approved pack, what is held and why, the few
  // emails only the owner starts, and the record they are filled from.
  var EMAIL_STATUS = { sent: ['Sent', 'ok'], queued: ['Held by Fleet Pause', 'none'], held: ['Held', 'warn'], failed: ['Didn\'t send', 'bad'], sending: ['Sending', 'none'], dismissed: ['Dismissed', 'none'] };
  var INTAKE = [['logo', 'Logo'], ['photos', 'Photos of their work'], ['services', 'Services and areas'], ['domain', 'Domain choice']];
  var HOLDS = [['', 'Not recorded'], ['client_owned', 'They own it, at their registrar'], ['sunstead_registered', 'Sunstead registered it for them'], ['transferred_in', 'Transferred in to Sunstead\'s registrar'], ['none', 'No domain yet']];
  function emailsPanel(d) {
    var p = d.profile, s = d.setup || {}, f = d.facts, rows = d.emails;
    if (rows === null || !f) {
      return U.panel({ id: 'emailPanel', title: 'Emails', body: '<p class="notice small">The email log and the record behind it start once <code>supabase/migration-finish-dec13.sql</code> has run. Until then emails still go out as events happen; they aren\'t listed here, and the timed ones wait.</p>' });
    }
    var waiting = rows.filter(function (r) { return r.status === 'held' || r.status === 'failed'; });
    var log = rows.filter(function (r) { return r.status !== 'held' && r.status !== 'failed'; }).slice(0, 12);
    var got = s.intake || {}, dollars = function (c) { return c == null ? '' : String(c / 100); };
    var opt = function (list, val) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === (val || '') ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); };
    var sends = [];
    if (!s.domain_connected_at) sends.push(['F3', 'Send the domain step']);
    if (f.files_only) { sends.push(['B2', 'Send the review link']); sends.push(['B3', 'Send the files']); }
    if (f.cancelled_at && !p.go_live_at) sends.push(['F5D', 'Confirm cancellation, no refund due']);
    if (f.cancelled_at && d.entitlements.legacy) sends.push(['F5C', 'Confirm cancellation (older plan)']);
    return U.panel({ id: 'emailPanel', title: 'Emails', sub: 'What they\'ve been sent, and anything waiting on you. Each email goes once.',
      body: (waiting.length ? '<h3 class="group-head">Waiting on you<span>' + waiting.length + '</span></h3><ul class="items">' + waiting.map(function (r) {
          var w = EMAIL_STATUS[r.status];
          return '<li class="item"><div class="item-main"><span class="name-line"><b>' + esc(r.label) + '</b>' + U.pill(w[0], w[1]) + '</span>' +
            '<span class="item-meta">' + esc(r.why || 'No reason was recorded') + '</span><span class="item-meta">' + esc(U.when(r.created_at)) + '</span></div>' +
            '<span class="item-side"><button type="button" class="btn btn-sm" data-email-retry="' + esc(r.id) + '">Send now</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-email-dismiss="' + esc(r.id) + '" data-label="' + esc(r.label) + '">Dismiss</button></span></li>';
        }).join('') + '</ul>' : '') +
        (!p.go_live_at ? '<h3 class="group-head">Arrived for the build<span>Read by the reminder email</span></h3><div class="check-row" role="group" aria-label="What has arrived for the build">' + INTAKE.map(function (i) {
          return '<label class="check"><input type="checkbox" data-intake="' + i[0] + '"' + (got[i[0]] ? ' checked' : '') + '> ' + esc(i[1]) + '</label>';
        }).join('') + '</div>' : '') +
        (sends.length ? '<h3 class="group-head">Only you start these<span>Approved text, filled from the record</span></h3><div class="actions">' + sends.map(function (x) {
          return '<button type="button" class="btn btn-ghost btn-sm" data-email-send="' + x[0] + '">' + U.ic('mail') + esc(x[1]) + '</button>';
        }).join('') + '</div>' : '') +
        '<h3 class="group-head">Sent<span>Latest ' + log.length + '</span></h3>' +
        (log.length ? '<ul class="items compact">' + log.map(function (r) {
          var w = EMAIL_STATUS[r.status] || [r.status, 'none'];
          return '<li class="item"><div class="item-main"><span class="name-line"><b>' + esc(r.label) + '</b>' + (r.status === 'sent' ? '' : U.pill(w[0], w[1])) + '</span>' +
            '<span class="item-meta">' + esc(U.when(r.sent_at || r.created_at)) + (r.subject ? ' · ' + esc(r.subject) : '') + '</span></div></li>';
        }).join('') + '</ul>' : '<p class="muted small">Nothing has been sent to this client yet.</p>') +
        '<details class="fix-hand"><summary>The record the emails read</summary><form class="form" id="factsForm" novalidate>' +
        '<div class="row two"><div class="field"><label for="cfDomain">Domain</label><input id="cfDomain" autocomplete="off" spellcheck="false" placeholder="example.com" value="' + esc(p.domain || '') + '"></div>' +
        '<div class="field"><label for="cfHold">How the domain is held</label><select id="cfHold">' + opt(HOLDS, f.domain_hold) + '</select></div></div>' +
        '<div class="row two"><div class="field"><label for="cfRenews">Domain renews on <span class="muted">(if Sunstead holds it)</span></label><input id="cfRenews" type="date" value="' + esc(s.domain_renews_at || '') + '"></div>' +
        '<div class="field"><label for="cfGuide">Registrar guide link</label><input id="cfGuide" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://" value="' + esc(s.dns_guide_url || '') + '"></div></div>' +
        '<div class="row two"><div class="field"><label for="cfBuild">Build</label><select id="cfBuild">' + opt([['', 'Not recorded'], ['one-pager', 'One-pager'], ['website', 'Website']], f.build_type) + '</select></div>' +
        '<div class="field"><label for="cfPaidOn">Build fee paid on</label><input id="cfPaidOn" type="date" value="' + esc(f.build_fee_paid_at ? String(f.build_fee_paid_at).slice(0, 10) : '') + '"></div></div>' +
        '<div class="row two"><div class="field"><label for="cfFee">Build fee paid, in dollars</label><input id="cfFee" inputmode="decimal" autocomplete="off" placeholder="950" value="' + esc(dollars(f.build_fee_cents)) + '"></div>' +
        '<div class="field"><label for="cfSetup">Phone setup fee paid, in dollars</label><input id="cfSetup" inputmode="decimal" autocomplete="off" placeholder="350" value="' + esc(dollars(f.setup_fee_cents)) + '"></div></div>' +
        '<div class="row two"><div class="field"><label for="cfReview">Review link <span class="muted">(build-only)</span></label><input id="cfReview" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://" value="' + esc(s.review_url || '') + '"></div>' +
        '<div class="field"><label for="cfFiles">Files link <span class="muted">(build-only)</span></label><input id="cfFiles" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://" value="' + esc(s.files_url || '') + '"></div></div>' +
        '<p class="hint">Checkout fills most of this in. An email with a missing fact is held and named above; it is never sent with a blank.</p>' +
        '<div class="notice" id="factsMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Save the record</button></div></form></details>' });
  }
  // The domain step moves a live domain, so the owner confirms the DNS copy every time it is sent.
  function domainStepDialog() {
    SS.openDialog('<h2>Send the domain step?</h2><p class="muted dlg-lead">This asks the client to point their domain at Sunstead. If their email runs on that domain, it stops the moment they do, unless their records are already in our zone.</p>' +
      '<form class="form" novalidate><label class="check"><input type="checkbox" id="dnsCopied"> I\'ve copied their existing DNS records, including email (MX), into our zone</label>' +
      '<div class="notice warn" role="alert" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Send the domain step</button><button class="btn btn-ghost btn-sm" type="button" data-no>Not yet</button></div></form>', function (dialog, close) {
      var form = dialog.querySelector('form'), msg = form.querySelector('.notice'), btn = form.querySelector('[type="submit"]');
      dialog.querySelector('[data-no]').addEventListener('click', function () { close(); });
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (!$('dnsCopied').checked) { U.showMsg(msg, 'Copy their records first, then tick the box.', 'warn'); $('dnsCopied').focus(); return; }
        U.busy(btn, true, 'Sending…');
        var r = await SS.api('admin-client', { action: 'email_send', business_id: detail.id, template: 'F3', dns_copied: true });
        U.busy(btn, false);
        if (!r.ok) { U.showMsg(msg, (r.data && r.data.error) || 'That didn\'t send.', 'warn'); await reload(); return; }
        close(); U.toast(r.data.message || 'Sent', 'ok'); await reload();
      });
    });
  }

  // What marking the website live will do to this client's money, said before it is done.
  function goLiveQuestion(d) {
    var p = d.profile, tier = P.tier(p), paid = P.isActive(p) && p.account_type !== 'comp' && tier;
    if (p.go_live_at) return 'This site first went live on ' + U.day(p.go_live_at) + '. Its dates stay exactly as they are' + (p.trial_ends_at ? ': the free month and refund deadline end ' + U.day(p.trial_ends_at) : '') + '. This only shows it as live again.';
    if (!paid) return 'There is no paid plan on this account, so no charge date is set. Today is recorded as the go-live date.';
    var rate = SS.money(p.locked_rate_cents || P.PLAN_CENTS[tier] || 0);
    if (tier === 'front_desk') return 'Today becomes the go-live date, and the build-fee refund window starts today. The ' + rate + ' monthly charge stays held until you mark the phone line live.';
    var charge = p.billing_interval === 'year' ? 'yearly charge of ' + SS.money((p.locked_rate_cents || P.PLAN_CENTS[tier] || 0) * 10) : rate + ' monthly charge';
    return 'This starts the free month today. Stripe takes the first ' + charge + ' when the free month ends, and the same date is the build-fee refund deadline. The exact date shows here once it is set. It can\'t be moved from this page afterwards.';
  }
  function previewsPanel(d) {
    var list = d.previews || [];
    if (!list.length) return '';
    var words = { open: ['Sent, waiting', 'pending'], changes_requested: ['Changes requested', 'warn'], approved: ['Checkout opened', 'pending'], paid: ['Paid', 'ok'], withdrawn: ['Withdrawn', 'none'] };
    return U.panel({ id: 'pvPanel', title: 'Previews', sub: 'The free preview this client approved, or was sent.', action: '<a class="btn btn-ghost btn-sm" href="#/previews">All previews</a>',
      body: '<ul class="items compact">' + list.map(function (x) {
        var w = words[x.status] || [x.status, 'none'];
        return '<li class="item"><div class="item-main"><b>' + esc(x.words && x.words.today ? x.words.today : x.business_name) + '</b><span class="item-meta">' + esc((x.words && x.words.then ? x.words.then + ' · ' : '') + 'Sent ' + U.day(x.created_at) + (x.paid_at ? ' · paid ' + U.day(x.paid_at) : '')) + '</span></div>' +
          '<span class="item-side">' + U.pill(w[0], w[1]) + '</span></li>';
      }).join('') + '</ul>' });
  }
  function toggle(field, on, onLabel, offLabel) {
    return '<button type="button" class="btn btn-sm ' + (on ? 'btn-ghost' : '') + '" data-setup="' + field + '" data-on="' + (on ? '0' : '1') + '">' + esc(on ? offLabel : onLabel) + '</button>';
  }

  // Plan rules in use: this month's changes, the queue, overrides (one tap to give or take back).
  function changesPanel(d, month) {
    var a = d.allowance, e = d.entitlements;
    if (!e.changes) return U.panel({ id: 'chgPanel', title: 'Changes', body: U.emptyState('Changes aren\'t part of their plan', e.plan ? 'Their plan isn\'t active.' : 'They have no plan yet.') });
    var segs = '';
    for (var i = 0; i < a.limit; i++) segs += '<i class="' + (i < a.used ? 'on' : '') + '"></i>';
    var live = (d.overrides || []).filter(function (o) { return !o.revoked_at; });
    var reqs = (d.requests || []).slice(0, 6);
    return U.panel({ id: 'chgPanel', title: 'Changes and plan rules', sub: 'Up to 2 small updates a month, as the site publishes. Fixes never count. A request past the limit waits for next month.',
      action: '<button type="button" class="btn btn-sm" data-act="grant">' + U.ic('plus') + 'Give one extra this month</button>',
      body: '<div class="allow"><div class="allow-line"><b>' + esc(a.line) + '</b><span class="allow-segs" aria-hidden="true">' + segs + '</span></div>' +
        (a.queued.length ? '<p class="allow-queue">Waiting for a later month: ' + a.queued.map(function (q) { return '<a href="#/requests/' + esc(q.id) + '">' + esc(q.title) + '</a> (' + esc(monthWord(q.month)) + ')'; }).join(', ') + '. Giving an extra change moves the first one into ' + esc(monthWord(month)) + '.</p>' : '') + '</div>' +
        (live.length ? '<h3 class="group-head">Extras given<span>Audit-logged</span></h3><ul class="items compact">' + live.map(function (o) {
          return '<li class="item"><div class="item-main"><b>One extra change for ' + esc(P.monthName(String(o.month).slice(0, 10))) + '</b><span class="item-meta">' + esc((o.reason || 'Goodwill') + ' · ' + (o.granted_by || 'Sunstead') + ' · ' + U.day(o.created_at)) + '</span></div>' +
            '<span class="item-side"><button type="button" class="btn btn-ghost btn-sm" data-revoke="' + esc(String(o.id)) + '">Take back</button></span></li>';
        }).join('') + '</ul>' : '') +
        '<h3 class="group-head">Latest requests<span><a class="link" href="#/requests">All change requests</a></span></h3>' +
        (reqs.length ? '<ul class="items compact">' + reqs.map(function (q) {
          var word = P.statusWord(q), cls = word === 'Queued' ? 'queued' : q.status;
          return '<li class="item"><a class="item-main" href="#/requests/' + esc(q.id) + '"><b>' + esc(q.title) + '</b><span class="item-meta">' + esc('Sent ' + U.day(q.created_at) + (q.counts_toward_allowance === false ? ' · doesn\'t count' : '')) + '</span></a>' +
            '<span class="item-side"><span class="pill s-' + esc(cls) + '">' + esc(word || q.status) + '</span></span></li>';
        }).join('') + '</ul>' : '<p class="muted small">No requests yet.</p>') });
  }

  function leadsPanel(d, month) {
    var lc = d.leadCounts || { real: 0, spam: 0, test: 0, duplicate: 0 };
    var rows = (d.leads || []).slice(0, 8);
    var counts = '<dl class="kv inline-kv"><div><dt>Leads</dt><dd>' + lc.real + '</dd></div><div><dt>Spam</dt><dd>' + (lc.spam || 0) + '</dd></div><div><dt>Tests</dt><dd>' + (lc.test || 0) + '</dd></div><div><dt>Duplicates</dt><dd>' + (lc.duplicate || 0) + '</dd></div></dl>';
    return U.panel({ id: 'leadPanel', title: 'Form submissions', sub: monthWord(month) + ' so far. Only leads count; the rest are stored and never added in.',
      body: counts + (rows.length ? '<ul class="items compact">' + rows.map(function (l) {
        return '<li class="item"><div class="item-main"><b>' + esc(l.contact_name || l.email || 'No name given') + '</b><span class="item-meta">' + esc([l.service, U.when(l.received_at), l.source_page ? 'from ' + pageName(l.source_page) : ''].filter(Boolean).join(' · ')) + '</span>' +
          (l.classification !== 'real' && l.class_reason ? '<span class="item-meta">Why: ' + esc(l.class_reason) + '</span>' : '') + '</div>' +
          '<span class="item-side"><span class="pill ' + (CLASS_TONE[l.classification] || 'none') + '">' + esc(CLASS_WORDS[l.classification] || l.classification) + '</span></span></li>';
      }).join('') + '</ul>' : U.emptyState('No submissions yet', 'Form submissions from their website are stored here the moment they arrive.')) });
  }
  function pageName(src) {
    var p = String(src).replace(/^https?:\/\//, '').replace(/^[^/]*/, '') || '/';
    p = p.split('?')[0].split('#')[0];
    return p === '/' ? 'the home page' : p;
  }

  function callsPanel(d) {
    var cc = d.callCounts || { answered: 0, leads: 0 };
    var rows = (d.calls || []).slice(0, 6);
    return U.panel({ id: 'callPanel', title: 'Calls answered', sub: cc.answered + ' answered this month, ' + cc.leads + ' tagged as a new lead.',
      action: '<a class="btn btn-ghost btn-sm" href="/portal/dashboard.html?as=' + esc(detail.id) + '#/calls" target="_blank" rel="noopener">' + U.ic('ext') + 'Transcripts</a>',
      body: rows.length ? '<ul class="items compact">' + rows.map(function (c) {
        var mins = c.duration_s ? Math.floor(c.duration_s / 60) + ':' + String(c.duration_s % 60).padStart(2, '0') : '';
        return '<li class="item"><div class="item-main"><b>' + esc(c.caller_name || 'Unknown caller') + '</b><span class="item-meta">' + esc([U.when(c.started_at), mins].filter(Boolean).join(' · ')) + '</span>' +
          (c.summary ? '<span class="item-meta clamp-2">' + esc(c.summary) + '</span>' : '') + '</div>' +
          '<span class="item-side">' + (c.is_lead ? '<span class="pill s-lead">New lead</span>' : c.tag ? U.pill(c.tag, 'none') : '') + '</span></li>';
      }).join('') + '</ul>' : U.emptyState('No calls yet', 'Calls the line answers show here with the summary and full transcript.') });
  }

  function reportsPanel(d) {
    var rows = d.reports || [], e = d.entitlements, last = P.lastMonth();
    var STATUS = { needs_note: ['Needs a note', 'pending'], ready: ['Ready to send', 'ok'], sent: ['Sent', 'none'], sample: ['Sample', 'none'] };
    if (!e.reports) return '';
    return U.panel({ id: 'repPanel', title: 'Monthly reports', sub: 'Built on the 1st from stored numbers. A zero month needs a note on what is being changed before it goes out.',
      action: '<button type="button" class="btn btn-ghost btn-sm" data-act="report_generate" data-month="' + esc(last) + '">' + U.ic('refresh') + 'Build ' + esc(monthWord(last)) + '</button>',
      body: rows.length ? '<ul class="items">' + rows.map(function (r) {
        var st = STATUS[r.status] || [r.status, 'none'];
        return '<li class="item item-stack"><div class="item-main"><b>' + esc(P.monthName(String(r.month).slice(0, 10))) + '</b><span class="item-meta">' + esc('Built ' + U.day(r.generated_at) + (r.emailed_at ? ' · emailed ' + U.day(r.emailed_at) : r.email_outcome ? ' · email ' + r.email_outcome.replace('_', ' ') : '')) + '</span>' +
            (r.note ? '<span class="item-meta">Note: ' + esc(r.note) + '</span>' : '') + '</div>' +
          '<div class="item-acts">' + U.pill(st[0], st[1]) +
            '<a class="btn btn-ghost btn-sm" href="/portal/dashboard.html?as=' + esc(detail.id) + '#/reports/' + esc(r.id) + '" target="_blank" rel="noopener">View</a>' +
            (r.status !== 'sent' ? '<button type="button" class="btn btn-ghost btn-sm" data-note-open="' + esc(r.id) + '">' + (r.note ? 'Edit note' : 'Add note') + '</button>' : '') +
            '<button type="button" class="btn btn-sm' + (r.status === 'sent' ? ' btn-ghost' : '') + '" data-report-send="' + esc(r.id) + '"' + (r.status === 'needs_note' ? ' disabled title="Add a note first"' : '') + '>' + (r.status === 'sent' ? 'Send again' : 'Send') + '</button></div>' +
          '<form class="inline-form note-form" data-note-form="' + esc(r.id) + '" hidden novalidate><div class="field"><label for="rn' + esc(r.id) + '">What is being changed</label><textarea id="rn' + esc(r.id) + '" rows="2" maxlength="1200">' + esc(r.note || '') + '</textarea></div><button class="btn btn-sm" type="submit">Save note</button></form></li>';
      }).join('') + '</ul>' : U.emptyState('No reports yet', 'The first report is built on the 1st after their site goes live.') });
  }

  function planPanel(d) {
    var p = d.profile, b = d.billing;
    var opt = function (list, val) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); };
    var hist = d.invoices ? d.invoices.map(function (i) {
      return '<li class="item"><div class="item-main"><b>' + esc(SS.money(i.amount_paid || i.amount_due)) + (i.description ? ' · ' + esc(i.description) : '') + '</b><span class="item-meta">' + esc(U.day(i.created) + (i.number ? ' · ' + i.number : '')) + '</span></div>' +
        '<span class="item-side">' + U.pill(i.status === 'paid' ? 'Paid' : i.status === 'open' ? 'Open' : i.status === 'void' ? 'Void' : i.status === 'uncollectible' ? 'Unpaid' : i.status, i.status === 'paid' ? 'ok' : i.status === 'open' || i.status === 'uncollectible' ? 'bad' : 'none') +
        (i.url ? '<a class="link small" href="' + esc(i.url) + '" target="_blank" rel="noopener">Invoice</a>' : '') + '</span></li>';
    }) : (d.payments || []).map(function (x) {
      var k = PAY_WORDS[x.kind] || ['Recorded', 'none'];
      return '<li class="item"><div class="item-main"><b>' + esc(SS.money(x.amount_cents)) + (x.description ? ' · ' + esc(x.description) : '') + '</b><span class="item-meta">' + esc(U.day(x.occurred_at)) + '</span></div><span class="item-side">' + U.pill(k[0], k[1]) + '</span></li>';
    });
    return U.panel({ id: 'planPanel', title: 'Plan and billing',
      body: '<dl class="kv"><div><dt>Plan</dt><dd>' + esc(p.plan ? U.planName(p.plan) : 'No plan') + '</dd></div>' +
        '<div><dt>Rate</dt><dd>' + (p.plan ? esc(SS.money(p.locked_rate_cents || P.PLAN_CENTS[P.tier(p)] || 0)) + '/mo' : '—') + '</dd></div>' +
        '<div><dt>Billing</dt><dd>' + U.billingPill(b) + '</dd></div>' +
        (p.next_billing_date ? '<div><dt>Next charge</dt><dd>' + esc(U.day(p.next_billing_date)) + '</dd></div>' : '') +
        (p.billing_interval === 'year' ? '<div><dt>Billed</dt><dd>Yearly, at ' + P.OFFER.annualMultiple + '× the monthly rate</dd></div>' : '') +
        (p.go_live_at ? '<div><dt>Went live</dt><dd>' + esc(U.day(p.go_live_at)) + '</dd></div>' : '') +
        (p.trial_ends_at ? '<div><dt>' + (p.plan === 'front_desk' ? 'Build-fee refund deadline' : 'Free month ends') + '</dt><dd>' + esc(U.day(p.trial_ends_at)) + (p.plan === 'front_desk' ? '' : ' <span class="muted">(first charge and refund deadline)</span>') + '</dd></div>' : '') +
        '<div><dt>Stripe customer</dt><dd>' + (p.stripe_customer_id ? 'Linked' : '<span class="muted">Not linked</span>') + '</dd></div></dl>' +
        '<h3 class="group-head">Billing history<span>' + (d.invoices ? 'From Stripe' : 'Payments recorded') + '</span></h3>' +
        (hist.length ? '<ul class="items compact">' + hist.slice(0, 12).join('') + '</ul>' : '<p class="muted small">Nothing billed yet.</p>') +
        '<details class="fix-hand"><summary>Change the plan by hand</summary><p class="small muted">Stripe normally sets these. Change them only to fix something; the change is written to the audit trail.</p>' +
        '<form class="form" id="acctForm" novalidate><div class="row two"><div class="field"><label for="ep">Plan</label><select id="ep"><option value="">No plan</option>' + opt(P.PLAN_ORDER.concat(p.plan && P.PLAN_ORDER.indexOf(p.plan) === -1 && P.PLAN_NAMES[p.plan] ? [p.plan] : []).map(function (k) { return [k, P.PLAN_NAMES[k] + ' · ' + SS.money(P.PLAN_CENTS[k]) + '/mo' + (P.PLAN_ORDER.indexOf(k) === -1 ? ' (not sold)' : '')]; }), p.plan) + '</select></div>' +
        '<div class="field"><label for="es">Plan status</label><select id="es">' + opt([['none', 'No plan'], ['pending', 'Checkout not finished'], ['active', 'Active'], ['inactive', 'Ended']], p.plan_status) + '</select></div></div>' +
        '<div class="row two"><div class="field"><label for="ea">Account type</label><select id="ea">' + opt([['free', 'Free'], ['paid', 'Paid'], ['comp', 'Complimentary']], p.account_type) + '</select></div>' +
        '<div class="field"><label for="er">Locked rate, $ a month</label><input id="er" inputmode="decimal" autocomplete="off" value="' + (p.locked_rate_cents ? p.locked_rate_cents / 100 : '') + '" placeholder="Plan price"></div></div>' +
        '<div class="notice" id="acctMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Save plan</button></div></form></details>' });
  }

  // Legal records and cancelling on the client's behalf. Every press here restates and waits for a yes.
  function legalPanel(d) {
    var p = d.profile, active = p.plan && p.plan_status === 'active', comp = p.account_type === 'comp';
    var today = new Date().toISOString().slice(0, 10);
    var paused = p.services_paused_at
      ? '<div class="notice warn small"><b>Plan services paused ' + esc(U.day(p.services_paused_at)) + '.</b> An invoice has been unpaid 14 days. Their site and form alerts are still on. It lifts by itself when the invoice is paid. After 30 days unpaid the terms allow cancelling.</div>' +
        '<div class="actions" style="margin-top:0.625rem"><button type="button" class="btn btn-ghost btn-sm" data-legal="unpaid">Cancel for non-payment</button></div>'
      : '';
    return U.panel({ id: 'legalClientPanel', title: 'Legal and cancelling', sub: 'What they agreed to and when, and cancelling for them when they ask by email.',
      body: '<div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-legal="history">Agreement history (PDF)</button></div>' +
        '<p class="small muted">Every agreement, cancellation and notice on record: version, fingerprint, method, time, IP and browser.</p>' + paused +
        (active && !comp ? '<details class="fix-hand"><summary>Record an emailed cancellation</summary><p class="small muted">Use this when they cancel by email. It cancels exactly as their own button would, sends their confirmation and logs it as an email reply.</p>' +
          '<form class="form" id="emailCancelForm" novalidate><div class="row two"><div class="field"><label for="ecDate">Date their email arrived</label><input id="ecDate" name="received_on" type="date" required max="' + today + '" value="' + today + '"></div>' +
          '<div class="field"><label for="ecNote">Note (optional)</label><input id="ecNote" name="note" maxlength="500" autocomplete="off"></div></div>' +
          '<div class="notice" id="ecMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Cancel their plan</button></div></form></details>' : '') });
  }

  function linePanel(d, fd) {
    var l = d.line;
    return U.panel({ id: 'linePanel', title: 'Front Desk line', sub: fd ? 'The AI line that answers missed calls. ' + FD_RATE + ' a month starts the day it goes live.' : 'They are no longer on Front Desk; the line should be released.',
      body: '<p class="rt-line"><span class="dot ' + (l.status === 'live' ? 'up' : l.status === 'setting_up' ? 'warn' : '') + '" aria-hidden="true"></span> <b>' + esc(LINE_WORDS[l.status] || l.status) + '</b>' + (l.liveAt ? ' since ' + esc(U.day(l.liveAt)) : '') + '</p>' +
        (l.items.length ? '<ul class="items compact">' + l.items.map(function (v) {
          return '<li class="item"><div class="item-main"><b>' + esc(v.label || v.kind) + '</b><span class="item-meta">Retell ' + esc(v.kind) + '</span></div><span class="item-side">' + U.pill(v.status === 'active' ? 'Active' : v.status === 'released' ? 'Released' : v.status, v.status === 'active' ? 'ok' : 'none') + '</span></li>';
        }).join('') + '</ul>' : '<p class="muted small">No Retell items recorded for this client yet. Each line\'s number, agent and LLM are recorded when the line is set up, so they can be released when the plan ends.</p>') +
        (fd ? '<div class="field line-state"><label for="lineState">Line status</label><div class="inline-form"><select id="lineState">' +
          [['not_started', 'Not started'], ['setting_up', 'Being set up'], ['live', 'Live, answering calls']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === l.status ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
          '</select><button type="button" class="btn btn-sm" data-act="line">Save</button></div></div>' : '') });
  }

  function googlePanel(d) {
    var g = d.google || {}, words = { connected: ['Connected', 'ok'], pending: ['Waiting for access', 'pending'], error: ['Stopped working', 'bad'], not_connected: ['Not connected', 'none'] };
    var st = function (k) { var w = words[k || 'not_connected'] || words.not_connected; return U.pill(w[0], w[1]); };
    var m = (d.metrics || [])[0];
    return U.panel({ id: 'gPanel', title: 'Google access', sub: 'Their reports read visitors from Google Analytics and calls, directions and reviews from their Business Profile. Without access, those numbers say "not connected" and are never estimated.',
      body: '<dl class="kv"><div><dt>Google Analytics</dt><dd>' + st(g.ga4_status) + '</dd></div><div><dt>Business Profile</dt><dd>' + st(g.gbp_status) + '</dd></div>' +
        (g.last_pull_at ? '<div><dt>Last pull</dt><dd>' + esc(U.when(g.last_pull_at)) + (g.last_error ? ' <span class="muted">(' + esc(g.last_error) + ')</span>' : '') + '</dd></div>' : '') +
        (m ? '<div><dt>Latest month stored</dt><dd>' + esc(P.monthName(String(m.month).slice(0, 10))) + '</dd></div>' : '') + '</dl>' +
        '<form class="form" id="gForm" novalidate><div class="row two"><div class="field"><label for="gGa4">GA4 property ID</label><input id="gGa4" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="412345678" value="' + esc(g.ga4_property_id || '') + '"></div>' +
        '<div class="field"><label for="gLoc">Business Profile location ID</label><input id="gLoc" inputmode="numeric" autocomplete="off" spellcheck="false" value="' + esc(g.gbp_location_id || '') + '"></div></div>' +
        '<div class="field"><label for="gAcct">Business Profile account ID <span class="muted">(optional)</span></label><input id="gAcct" inputmode="numeric" autocomplete="off" spellcheck="false" value="' + esc(g.gbp_account_id || '') + '"></div>' +
        '<div class="notice" id="gMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Save IDs</button><button class="btn btn-ghost btn-sm" type="button" data-act="google_pull">' + U.ic('refresh') + 'Pull numbers now</button></div></form>' });
  }

  // The Google profile, from Sunstead's side. The client's card moves through three steps; the last
  // one ("Done, we're managing it") needs the one thing only Sunstead can say: that the invite was
  // accepted and the access on it is Manager. "Confirm manager access" asks that question in words.
  var GBP_TONE = { not_started: 'none', info_complete: 'pending', verification_pending: 'pending', manager_invited: 'warn', connected: 'ok', live_on_site: 'ok', access_lost: 'bad' };
  function gbpPanel(d) {
    var g = d.gbp || {}, biz = d.profile.business_name || d.profile.email;
    var sub = 'They create and verify the profile on their own Google account, then add the studio account as Manager. Their card says "Done" only once you confirm that here.';
    if (!g.available) return U.panel({ id: 'gbpPanel', title: 'Google profile', sub: sub, body: '<p class="notice small">Not set up yet. Run supabase/migration-finish-dec13.sql in Supabase; until then the client sees no Google profile card.</p>' });
    var has = !!g.details, confirmed = !!g.managerConfirmedAt, managed = g.step === 3 && g.status !== 'access_lost';
    var kv = function (k, v) { return '<div><dt>' + esc(k) + '</dt><dd>' + v + '</dd></div>'; };
    var said = function (at, yes) { return at ? esc(yes + ' ' + U.when(at)) : '<span class="muted">Not yet</span>'; };
    var top = '';
    if (g.status === 'manager_invited') top = '<div class="notice warn"><b>' + esc(biz) + ' says the Manager invite is sent.</b> Accept it signed in as ' + esc(g.managerEmail) + ', check the access says Manager, then confirm below. Their card waits on you.</div>';
    else if (g.status === 'access_lost') top = '<div class="notice warn" role="alert"><b>Google stopped answering for this profile.</b> Check the studio account is still listed as a Manager under People and access.</div>';
    var body = top + '<dl class="kv">' +
      kv('Details', g.detailsConfirmedAt ? esc('Confirmed ' + U.when(g.detailsConfirmedAt) + (g.detailsConfirmedBy ? ' by ' + g.detailsConfirmedBy : ''))
        : has ? 'A draft' + (g.prefilledBy ? esc(', filled in by ' + g.prefilledBy) : '') + '. <span class="muted">The client hasn\'t confirmed it.</span>' : '<span class="muted">Not started</span>') +
      kv('Verification', said(g.verifyingAt, 'Client says started')) +
      kv('Manager invite', said(g.managerAddedAt, 'Client says sent')) +
      kv('Manager access', confirmed ? esc('Confirmed ' + U.when(g.managerConfirmedAt) + (g.managerConfirmedBy ? ' by ' + g.managerConfirmedBy : '')) : g.pulled ? 'Shown by the daily pull from Google' : '<span class="muted">Not confirmed</span>') +
      kv('On their website', g.onSiteAt ? esc('Linked since ' + U.day(g.onSiteAt)) : '<span class="muted">Not linked yet</span>') + '</dl>';
    if (has && g.missing.length) body += '<p class="small gbp-miss"><b>Still needed from the client:</b> ' + esc(g.missing.join(', ')) + '.</p>';
    if (g.warnings && g.warnings.length) body += '<ul class="gbp-ask">' + g.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>';
    if (g.pack && g.pack.ask && g.pack.ask.length && !g.detailsConfirmedAt) {
      body += '<details class="gbp-pack"><summary>What to ask ' + esc(g.pack.business) + ' <span class="count">' + g.pack.ask.length + '</span></summary>' +
        '<p class="small muted">Their pack is filled from ' + esc(g.pack.source) + '. Nothing below is on the site, so it is asked, never guessed.</p>' +
        '<ul class="gbp-ask">' + g.pack.ask.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ul></details>';
    }
    var acts = '';
    if (!confirmed && g.detailsConfirmedAt) acts += '<button type="button" class="btn btn-sm" data-act="gbp_confirm">Confirm manager access</button>';
    if (g.pack && !has) acts += '<button type="button" class="btn btn-sm" data-act="gbp_pack">Start from the ' + esc(g.pack.business) + ' pack</button>';
    acts += '<button type="button" class="btn btn-ghost btn-sm" data-act="gbp_edit">' + (has ? 'Edit details' : 'Fill in details') + '</button>';
    if (confirmed) acts += '<button type="button" class="btn btn-ghost btn-sm" data-act="gbp_unconfirm">Take the confirmation back</button>';
    body += '<div class="notice" id="gbpMsg" hidden></div><div class="actions">' + acts + '</div>';
    if (!g.detailsConfirmedAt && has) body += '<p class="small muted gbp-hint">The client confirms the draft on their Google profile page. Manager access can be confirmed after that.</p>';
    body += '<form class="form gbp-links" id="gbpLinksForm" novalidate><h3 class="group-head">The profile\'s links</h3>' +
      '<div class="field"><label for="gbpPlace">Place ID</label><input id="gbpPlace" autocomplete="off" spellcheck="false" placeholder="ChIJ…" value="' + esc(g.placeId) + '"></div>' +
      '<div class="row two"><div class="field"><label for="gbpMaps">Google Maps link</label><input id="gbpMaps" type="url" inputmode="url" autocomplete="off" spellcheck="false" value="' + esc(g.mapsUrl) + '"></div>' +
      '<div class="field"><label for="gbpReview">Review link</label><input id="gbpReview" type="url" inputmode="url" autocomplete="off" spellcheck="false" value="' + esc(g.reviewUrl) + '"></div></div>' +
      '<div class="notice" id="gbpLinksMsg" hidden></div><div class="actions"><button class="btn btn-ghost btn-sm" type="submit">Save links</button>' +
      (managed && (g.mapsUrl || g.reviewUrl) ? '<button type="button" class="btn btn-ghost btn-sm" data-act="gbp_site" data-on="' + (g.onSiteAt ? '0' : '1') + '">' + (g.onSiteAt ? 'Website no longer links to it' : 'Website links to it now') + '</button>' : '') +
      '</div><p class="small muted">The review button, map and business details go on their website by hand. Mark it once that is live.</p></form>';
    return U.panel({ id: 'gbpPanel', title: 'Google profile', sub: sub, cls: 'gbp-owner', action: U.pill(g.word, GBP_TONE[g.status]), body: body });
  }
  // The details, filled in for the client. Saved as a draft they confirm in their portal, unless
  // they confirmed these exact details to the owner outside it (the box says so, and the audit row keeps it).
  function gbpEditDialog(d) {
    var g = d.gbp, F = window.SSGbpForm, G = window.SSGbpCore, managed = !!g.managerConfirmedAt;
    var start = g.details || G.prefill(d.profile, {});
    SS.openDialog('<h2>Google profile details</h2><p class="muted dlg-lead">' + (managed
        ? 'The profile is already managed. Saving here keeps this record in step with what is on Google.'
        : 'Saved as a draft. ' + esc(d.profile.business_name || 'The client') + ' checks it and presses Confirm on their Google profile page.') + '</p>' +
      '<form class="form dlg-form" id="gbpOwnerForm" data-gbp-form novalidate>' + F.html(start, { prefix: 'go' }) +
      (managed || g.detailsConfirmedAt ? '' : '<label class="choice gbp-attest"><input type="checkbox" id="goConfirmed"><span><b>The client confirmed these exact details to me</b><small>Tick it only when they have, in writing. It skips their Confirm step, and the audit trail records that you said so.</small></span></label>') +
      '<div class="notice warn" id="goMsg" role="alert" hidden></div>' +
      '<div class="actions"><button class="btn btn-sm" type="submit">Save details</button><button type="button" class="btn btn-ghost btn-sm" data-no>Cancel</button></div></form>', function (dialog, close) {
      dialog.classList.add('dialog-wide');
      var form = dialog.querySelector('#gbpOwnerForm');
      F.sync(form);
      dialog.querySelector('[data-no]').addEventListener('click', function () { close(); });
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = form.querySelector('button[type="submit"]'), box = dialog.querySelector('#goConfirmed'), msg = dialog.querySelector('#goMsg');
        msg.hidden = true; F.showErrors(form, {});
        U.busy(btn, true, 'Saving…');
        var r = await SS.api('admin-client', { action: 'gbp_details', business_id: detail.id, details: F.read(form), confirmed: !!(box && box.checked) });
        U.busy(btn, false);
        if (!r.ok) {
          if (r.data && r.data.fields) F.showErrors(form, r.data.fields);
          U.showMsg(msg, (r.data && r.data.error) || 'That didn\'t save. Please try again.', 'warn');
          return;
        }
        close();
        U.toast(box && box.checked ? 'Saved and marked confirmed with the client' : 'Details saved', 'ok');
        await reload();
      });
    });
  }
  // "Confirm manager access" restates what is being said and asks which access Google shows. An
  // answer of Owner is sent too, so the refusal is on the audit trail; the server never accepts it.
  function gbpConfirmDialog(d) {
    var g = d.gbp, biz = d.profile.business_name || d.profile.email;
    SS.openDialog('<h2>Confirm manager access</h2>' +
      '<p class="muted dlg-lead">Confirming tells ' + esc(biz) + ' "Done, we\'re managing it". Do it only after these three, signed in as ' + esc(g.managerEmail) + ':</p>' +
      '<ol class="dlg-list"><li>Open the invite from Google and accept it.</li><li>Open their Business Profile, then Business Profile settings, then People and access.</li><li>Read the access shown beside the studio account.</li></ol>' +
      '<form class="form" id="gbpRoleForm" novalidate><fieldset class="gbp-role"><legend>Which access does Google show for the studio account?</legend>' +
      '<label class="choice"><input type="radio" name="gbpRole" value="manager"><span><b>Manager</b><small>' + esc(biz) + ' stays the owner and can remove us at any time.</small></span></label>' +
      '<label class="choice"><input type="radio" name="gbpRole" value="owner"><span><b>Owner</b><small>Not accepted. Sunstead never owns a client\'s profile.</small></span></label></fieldset>' +
      '<div class="notice warn" id="gbpRoleMsg" role="alert" hidden></div>' +
      '<div class="actions"><button class="btn btn-sm" type="submit">Confirm</button><button type="button" class="btn btn-ghost btn-sm" data-no>Cancel</button></div></form>', function (dialog, close) {
      dialog.querySelector('[data-no]').addEventListener('click', function () { close(); });
      dialog.querySelector('[data-no]').focus();
      dialog.querySelector('#gbpRoleForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        var picked = dialog.querySelector('input[name="gbpRole"]:checked'), msg = dialog.querySelector('#gbpRoleMsg'), btn = e.target.querySelector('button[type="submit"]');
        if (!picked) { U.showMsg(msg, 'Pick the access Google shows: Manager or Owner.', 'warn'); dialog.querySelector('input[name="gbpRole"]').focus(); return; }
        U.busy(btn, true, 'Saving…');
        var r = await SS.api('admin-client', { action: 'gbp_manager', business_id: detail.id, role: picked.value });
        U.busy(btn, false);
        if (!r.ok) { U.showMsg(msg, (r.data && r.data.error) || 'That didn\'t save. Please try again.', 'warn'); return; }
        close();
        U.toast(biz + '\'s card now says "Done, we\'re managing it"', 'ok');
        await reload();
      });
    });
  }
  function routesPanel(d) {
    var rows = d.routes || [];
    return U.panel({ id: 'routePanel', title: 'Lead forms', sub: 'Which forms on their site file leads here, and where the instant alert goes. Test forms store submissions as tests, never as leads.',
      body: (rows.length ? '<ul class="items compact">' + rows.map(function (r) {
        return '<li class="item"><div class="item-main"><span class="name-line"><b>' + esc(r.form_name) + '</b>' + (r.is_test ? U.pill('Test form', 'none') : '') + (r.active === false ? U.pill('Off', 'none') : '') + '</span><span class="item-meta">' + esc('Alerts to ' + (r.alert_email || 'no address') + (r.site_url ? ' · ' + r.site_url : '')) + '</span>' +
          '<span class="item-meta">' + (r.consent_line ? 'Consent line: “' + esc(r.consent_line) + '”' : 'No consent line recorded. Add the snippet to their form, then save the line here.') + '</span></div>' +
          '<span class="item-side"><button type="button" class="btn btn-ghost btn-sm" data-route-del="' + esc(r.form_name) + '" aria-label="Remove ' + esc(r.form_name) + '">Remove</button></span></li>';
      }).join('') + '</ul>' : '<p class="muted small">No forms routed here yet. Until one is, their submissions can\'t be stored or counted.</p>') +
        '<details class="fix-hand"' + (rows.length ? '' : ' open') + '><summary>Add a form</summary><form class="form" id="routeForm" novalidate>' +
        '<div class="row two"><div class="field"><label for="rfName">Netlify form name</label><input id="rfName" placeholder="business-quote" autocomplete="off" spellcheck="false"></div>' +
        '<div class="field"><label for="rfAlert">Alert email</label><input id="rfAlert" type="email" autocomplete="off" spellcheck="false" value="' + esc(d.profile.email || '') + '"></div></div>' +
        '<div class="field"><label for="rfSite">Website <span class="muted">(optional)</span></label><input id="rfSite" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://"></div>' +
        '<div class="field"><label for="rfConsent">Consent line on the form</label><input id="rfConsent" autocomplete="off" value="' + esc('By submitting, you agree ' + (d.profile.business_name || 'the business') + ' may contact you about your request.') + '"><span class="hint">Word for word as it shows under their submit button. It\'s stored with every lead as that person\'s consent record. Leave it empty if the form doesn\'t show one yet.</span></div>' +
        '<label class="check"><input type="checkbox" id="rfTest"> This is a test form</label>' +
        '<div class="notice" id="routeMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Save form</button></div></form></details>' });
  }

  // For an owner who lost both their phone and their backup codes. Confirm it's them first (call the
  // number on file), because this lets the password alone sign in until they set up a new authenticator.
  function signinPanel(d) {
    if (d.profile.is_admin) return '';
    return U.panel({ id: 'signinPanel', title: 'Two-step sign-in', sub: 'If they lost their phone and their backup codes, remove their authenticator so they can sign in with their password and set up a new one. Call them on the number on file first. They get an email, and it\'s logged.',
      body: '<div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-act="reset_mfa">Reset two-step sign-in</button></div>' });
  }

  function flagsPanel(d) {
    var flags = (d.flags || []).filter(function (f) { return !f.resolved_at; }), inc = (d.incidents || []).filter(function (i) { return !i.closed_at; });
    if (!flags.length && !inc.length) return '';
    return U.panel({ id: 'flagPanel', cls: 'callout-bad', title: 'Open exceptions', sub: 'These are in the exception queue too.',
      body: '<ul class="items">' + flags.map(function (f) {
        return '<li class="item"><div class="item-main"><b>' + esc(f.title) + '</b><span class="item-meta">' + esc((f.detail ? f.detail + ' · ' : '') + 'since ' + U.day(f.opened_at || f.created_at)) + '</span></div><span class="item-side"><button type="button" class="btn btn-ghost btn-sm" data-resolve="flag_resolve" data-id="' + esc(String(f.id)) + '">Mark resolved</button></span></li>';
      }).join('') + inc.map(function (i) {
        return '<li class="item"><div class="item-main"><b>' + esc(i.title) + '</b><span class="item-meta">' + esc((i.detail ? i.detail + ' · ' : '') + 'since ' + U.when(i.opened_at)) + '</span></div><span class="item-side"><button type="button" class="btn btn-ghost btn-sm" data-resolve="incident_close" data-id="' + esc(String(i.id)) + '">Close</button></span></li>';
      }).join('') + '</ul>' });
  }

  function notesPanel(d) {
    var notes = d.notes || [];
    return U.panel({ id: 'notePanel', title: 'Private notes', sub: 'Only you can see these.',
      body: (notes.length ? '<ul class="items compact">' + notes.map(function (n) {
        return '<li class="item"><div class="item-main"><b class="note-body">' + esc(n.body) + '</b><span class="item-meta">' + esc(U.day(n.created_at)) + '</span></div><span class="item-side"><button type="button" class="btn btn-ghost btn-sm" data-note-del="' + esc(String(n.id)) + '">Remove</button></span></li>';
      }).join('') + '</ul>' : '') +
        '<form class="form" id="noteForm" novalidate><label for="noteBody" class="sr-only">New note</label><textarea id="noteBody" rows="2" maxlength="4000" autocomplete="off" placeholder="Anything worth remembering about this client"></textarea>' +
        '<div class="notice" id="noteMsg" hidden></div><div class="actions"><button class="btn btn-ghost btn-sm" type="submit">Add note</button></div></form>' });
  }

  function filesPanel() {
    return U.panel({ id: 'filePanel', title: 'Files', sub: 'Their uploads and what you have sent them.',
      body: '<div id="cfBody"><div class="skeleton" style="width:70%"></div></div>' +
        '<details class="fix-hand"><summary>Send files</summary><form class="form" id="deliverForm" novalidate><div class="field"><span class="label">Files <span class="muted">(up to 10, 8 MB each)</span></span>' +
        '<label class="file-drop" for="dlFiles"><span id="dlPicked">Choose files to send</span><input id="dlFiles" type="file" multiple></label></div>' +
        '<div class="field"><label for="dlNote">Note <span class="muted">(optional)</span></label><input id="dlNote" maxlength="300" autocomplete="off" placeholder="Full site backup, November"></div>' +
        '<div class="notice" id="dlMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Upload and tell the client</button></div></form></details>' });
  }

  function trailPanel(d) {
    var rows = d.trail || [];
    return U.panel({ id: 'trailPanel', title: 'Audit trail', sub: 'Everything done for or to this client: by you, by the stations, by Stripe.',
      body: rows.length ? '<ol class="trail">' + rows.slice(0, 40).map(function (t) {
        return '<li><time datetime="' + esc(t.at) + '">' + esc(U.when(t.at)) + '</time><span><b>' + esc(t.detail || t.kind) + '</b><span class="item-meta">' + esc([t.kind, t.actor, t.outcome && t.outcome !== 'done' ? t.outcome : ''].filter(Boolean).join(' · ')) + '</span></span></li>';
      }).join('') + '</ol>' + (rows.length > 40 ? '<p class="small muted">Showing the latest 40 of ' + rows.length + '.</p>' : '') : U.emptyState('Nothing logged yet', 'Each change made for this client is written here.') });
  }

  async function loadFiles(id) {
    var res = await SS.client.from('client_files').select('path,name,folder,size_bytes,from_sunstead,created_at').eq('business_id', id).order('created_at', { ascending: false }).limit(30);
    var el = $('cfBody'); if (!el || idFromHash() !== id) return;
    if (res.error) { el.innerHTML = '<p class="muted small">Files didn\'t load.</p>'; return; }
    el.innerHTML = res.data.length ? '<ul class="items compact">' + res.data.map(function (f) {
      return '<li class="item"><div class="item-main"><b>' + esc(f.name) + '</b><span class="item-meta">' + esc((R.FOLDERS[f.folder] || f.folder) + ' · ' + U.day(f.created_at)) + '</span></div>' +
        '<span class="item-side"><button type="button" class="btn btn-ghost btn-sm" data-admin-dl="' + esc(f.path) + '" data-name="' + esc(f.name) + '">Download</button></span></li>';
    }).join('') + '</ul>' : '<p class="muted small">No files yet.</p>';
  }

  /* ======================= actions ======================= */
  // Every admin-client action: one call, then reload this client and the list behind it.
  async function act(body, btn, okText, msgEl) {
    U.busy(btn, true, 'Saving…');
    var r = await SS.api('admin-client', Object.assign({ business_id: detail.id }, body));
    U.busy(btn, false);
    if (!r.ok) {
      var err = (r.data && r.data.error) || 'That didn\'t save. Please try again.';
      if (msgEl) U.showMsg(msgEl, err, 'warn'); else U.toast(err, 'warn');
      return null;
    }
    if (okText !== false) U.toast(okText || 'Saved', 'ok');
    await reload();
    return r.data;
  }
  async function reload() {
    var id = detail.id;
    await Promise.all([fetchDetail(id), U.refresh()]);
    if (idFromHash() === id) draw();
  }

  async function onClick(t) {
    var b;
    if ((b = t.closest('[data-setup]'))) {
      var field = b.getAttribute('data-setup'), on = b.getAttribute('data-on') === '1';
      // Going live starts the free month, so it is confirmed in words first and answered in words after.
      if (field === 'site_live' && on && !(await U.ask('Mark this website live?', goLiveQuestion(detail.data), 'Mark live', true))) return;
      var sr = await act({ action: 'setup', field: field, on: on }, b, field === 'site_live' && on ? false : 'Setup updated');
      if (sr && sr.golive && sr.golive.message) U.toast('Live: ' + sr.golive.message + '.' + (sr.golive.email && sr.golive.email.message ? ' ' + 'Site-live email: ' + sr.golive.email.message + '.' : ''), sr.golive.email && ['held', 'failed'].indexOf(sr.golive.email.status) !== -1 ? 'warn' : 'ok');
      return;
    }
    if ((b = t.closest('[data-email-retry]'))) { var er = await act({ action: 'email_retry', id: b.getAttribute('data-email-retry') }, b, false); if (er && er.message) U.toast(er.message, 'ok'); else await reload(); return; }
    if ((b = t.closest('[data-email-dismiss]'))) {
      if (!(await U.ask('Dismiss this email?', '"' + b.getAttribute('data-label') + '" will never be sent for this event. The audit log keeps a record.', 'Dismiss it', true))) return;
      await act({ action: 'email_dismiss', id: b.getAttribute('data-email-dismiss') }, b, 'Dismissed. It won\'t be sent.'); return;
    }
    if ((b = t.closest('[data-email-send]'))) {
      var tpl = b.getAttribute('data-email-send');
      if (tpl === 'F3') { domainStepDialog(); return; }
      var q = { B2: ['Send the review link?', 'They get the approved "ready for review" email with the review link on record.', 'Send it'],
        B3: ['Send the files?', 'They get the approved delivery email with the files link on record. Send it only after they have approved the build.', 'Send it'],
        F5D: ['Confirm their cancellation with no refund?', 'This tells the client their plan is cancelled and that no refund is due. If a refund is due, issue it in Stripe instead: that confirmation then sends by itself.', 'Send, no refund'],
        F5C: ['Send the older-plan cancellation?', 'They get the approved confirmation for clients on the earlier plan terms.', 'Send it'] }[tpl];
      if (!q || !(await U.ask(q[0], q[1], q[2], tpl === 'F5D'))) return;
      var es = await act(Object.assign({ action: 'email_send', template: tpl }, tpl === 'F5D' ? { no_refund: true } : {}), b, false);
      if (es && es.message) U.toast(es.message, 'ok'); else await reload();
      return;
    }
    if ((b = t.closest('[data-revoke]'))) { if (!(await U.ask('Take back this extra change?', 'The client loses the extra change this month. You can give one again at any time.', 'Take back'))) return; await act({ action: 'revoke_override', id: b.getAttribute('data-revoke') }, b, 'Extra change taken back'); return; }
    if ((b = t.closest('[data-resolve]'))) {
      // A money item answers with a sentence first (the same one the queue shows); only "yes" closes it.
      var rr = await U.intent(b, 'admin-client', { action: b.getAttribute('data-resolve'), id: b.getAttribute('data-id'), business_id: detail.id }, { title: 'Close this item?', yes: 'Yes, close it' });
      if (rr.cancelled) return;
      if (!rr.ok) { U.toast((rr.data && rr.data.error) || 'That didn\'t save. Please try again.', 'warn'); return; }
      U.toast('Confirmed: resolved', 'ok'); await reload(); return;
    }
    if ((b = t.closest('[data-report-send]'))) { var r = await act({ action: 'report_send', report_id: b.getAttribute('data-report-send') }, b, 'Report sent'); if (r && r.message) U.toast(r.message, 'ok'); return; }
    if ((b = t.closest('[data-note-open]'))) { var f = document.querySelector('[data-note-form="' + b.getAttribute('data-note-open') + '"]'); if (f) { f.hidden = !f.hidden; if (!f.hidden) f.querySelector('textarea').focus(); } return; }
    if ((b = t.closest('[data-route-del]'))) {
      if (!(await U.ask('Remove this form?', 'Submissions from "' + b.getAttribute('data-route-del') + '" would no longer be stored or counted for this client. Lead alerts already set up on the form itself are not touched.', 'Remove form'))) return;
      await act({ action: 'form_route_delete', form_name: b.getAttribute('data-route-del') }, b, 'Form removed'); return;
    }
    if ((b = t.closest('[data-jump]'))) { var el = $(b.getAttribute('data-jump')); if (el) { el.scrollIntoView({ block: 'start' }); var focus = el.querySelector('input,select,button'); if (focus) focus.focus({ preventScroll: true }); } return; }
    if ((b = t.closest('[data-note-del]'))) {
      if (!(await U.ask('Remove this note?', 'The note is deleted for good. The audit log keeps a record that it was removed.', 'Remove note'))) return;
      U.busy(b, true, 'Removing…');
      var nr = await SS.api('admin-notes', { action: 'delete', id: b.getAttribute('data-note-del') });
      if (!nr.ok) { U.busy(b, false); U.toast(nr.data.error || 'That note didn\'t remove. Try again', 'warn'); return; }
      await reload(); return;
    }
    if ((b = t.closest('[data-legal]'))) {
      var what = b.getAttribute('data-legal');
      if (what === 'history') {
        U.busy(b, true, 'Preparing PDF…');
        var hr = await SS.api('admin-client', { action: 'agreement_history', business_id: detail.id });
        U.busy(b, false);
        if (!hr.ok) { U.toast((hr.data && hr.data.error) || 'The PDF didn\'t build. Try again in a moment.', 'warn'); return; }
        var bin = atob(hr.data.pdf), bytes = new Uint8Array(bin.length);
        for (var bi = 0; bi < bin.length; bi++) bytes[bi] = bin.charCodeAt(bi);
        var link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); link.download = hr.data.filename;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 4000);
        U.toast(hr.data.entries ? 'Downloaded: ' + hr.data.entries + (hr.data.entries === 1 ? ' entry.' : ' entries.') : 'Downloaded. Nothing is on record for them yet.', 'ok');
      } else if (what === 'unpaid') {
        var ur = await U.intent(b, 'admin-client', { action: 'dunning_cancel', business_id: detail.id }, { title: 'Cancel for non-payment?', yes: 'Cancel their plan today' });
        if (ur.cancelled) return;
        if (!ur.ok) { U.toast((ur.data && ur.data.error) || 'Nothing was cancelled. Try again in a moment.', 'warn'); return; }
        U.toast('Cancelled for non-payment. Their confirmation email is on its way.', 'ok'); await reload();
      }
      return;
    }
    if ((b = t.closest('[data-admin-dl]'))) {
      b.disabled = true;
      SS.client.storage.from('request-files').createSignedUrl(b.getAttribute('data-admin-dl'), 300, { download: b.getAttribute('data-name') }).then(function (r) { b.disabled = false; if (r.data) location.assign(r.data.signedUrl); });
      return;
    }
    if ((b = t.closest('[data-act]'))) {
      var a = b.getAttribute('data-act');
      if (a === 'grant') {
        var g = await act({ action: 'grant_update', reason: 'Goodwill' }, b, 'One extra change given for this month');
        if (g && g.moved) U.toast('"' + g.moved.title + '" moved out of the queue into this month.', 'ok');
      } else if (a === 'welcome') {
        var w = await act({ action: 'welcome' }, b, 'Welcome email sent');
        if (w && w.held) U.toast('Fleet Pause is on, so the welcome email is held until sends resume.', 'warn');
      } else if (a === 'health') {
        U.busy(b, true, 'Checking…');
        var h = await SS.api('health-check', { business_id: detail.id });
        U.busy(b, false);
        if (!h.ok) { U.toast((h.data && h.data.error) || 'The check didn\'t run.', 'warn'); return; }
        var c = h.data.check;
        U.toast((c.ok ? 'Site is up' : 'Site didn\'t answer') + (c.status_code ? ' (HTTP ' + c.status_code + ')' : '') + (c.response_ms != null ? ', ' + c.response_ms + ' ms' : '') + '.', c.ok ? 'ok' : 'warn');
        await reload();
      } else if (a === 'gbp_edit') {
        gbpEditDialog(detail.data);
      } else if (a === 'gbp_confirm') {
        gbpConfirmDialog(detail.data);
      } else if (a === 'gbp_pack') {
        await act({ action: 'gbp_details', from_pack: true }, b, 'Started from their pack. Check it, then ask them what is still missing.', $('gbpMsg'));
      } else if (a === 'gbp_unconfirm') {
        if (!(await U.ask('Take the confirmation back?', 'Their card returns to "Verify with Google", and the website is no longer marked as linking to the profile. Use it when the studio account lost its access or was confirmed by mistake.', 'Take it back'))) return;
        await act({ action: 'gbp_manager', on: false }, b, 'Confirmation taken back', $('gbpMsg'));
      } else if (a === 'gbp_site') {
        var on = b.getAttribute('data-on') === '1';
        await act({ action: 'gbp_on_site', on: on }, b, on ? 'Marked: their website links to the profile' : 'Marked: their website no longer links to it', $('gbpLinksMsg'));
      } else if (a === 'google_pull') {
        await act({ action: 'google_pull' }, b, 'Pulled from Google', $('gMsg'));
      } else if (a === 'line') {
        var v = $('lineState').value;
        if (v === 'live' && !(await U.ask('Mark the line live?', 'Only after the live test calls pass. This starts their ' + FD_RATE + ' a month in Stripe today, and the client sees the line as answering.', 'Mark live', true))) return;
        var fdr = await act({ action: 'front_desk', status: v }, b, 'Line status saved');
        if (fdr && fdr.billing === 'started') U.toast('Line live. Their ' + FD_RATE + ' a month started in Stripe today.', 'ok');
        if (fdr && fdr.billing === 'failed') U.toast('Line saved, but Stripe didn\'t start the billing. End their trial in Stripe by hand.', 'warn');
      } else if (a === 'reset_mfa') {
        if (!(await U.ask('Reset their two-step sign-in?', 'Their authenticator and backup codes are removed. Until they set up a new one, their password alone signs in. Do this only after confirming it\'s them.', 'Reset it'))) return;
        U.busy(b, true, 'Resetting…');
        var m = await SS.api('admin-account', { action: 'reset_mfa', account_id: detail.id });
        U.busy(b, false);
        if (!m.ok) { U.toast((m.data && m.data.error) || 'That didn\'t reset. Try again in a minute.', 'warn'); return; }
        U.toast('Reset. They can sign in with their password and set up a new authenticator.', 'ok');
      } else if (a === 'report_generate') {
        await act({ action: 'report_generate', month: b.getAttribute('data-month') }, b, 'Report built from stored numbers');
      }
    }
  }

  async function onSubmit(form) {
    var btn = form.querySelector('button[type="submit"]');
    if (form.id === 'siteUrlForm') { await act({ action: 'setup', field: 'site_url', site_url: $('suUrl').value.trim() }, btn, 'Website address saved', $('setupMsg')); return; }
    if (form.id === 'gForm') { await act({ action: 'google', ga4_property_id: $('gGa4').value.trim(), gbp_location_id: $('gLoc').value.trim(), gbp_account_id: $('gAcct').value.trim() }, btn, 'Google IDs saved. They count as connected after the first successful pull.', $('gMsg')); return; }
    if (form.id === 'gbpLinksForm') { await act({ action: 'gbp_links', place_id: $('gbpPlace').value.trim(), maps_url: $('gbpMaps').value.trim(), review_url: $('gbpReview').value.trim() }, btn, 'Links saved', $('gbpLinksMsg')); return; }
    if (form.id === 'factsForm') {
      await act({ action: 'client_facts', domain: $('cfDomain').value.trim(), domain_hold: $('cfHold').value, domain_renews_on: $('cfRenews').value, dns_guide_url: $('cfGuide').value.trim(),
        build_type: $('cfBuild').value, build_fee_paid_on: $('cfPaidOn').value, build_fee_dollars: $('cfFee').value.trim(), setup_fee_dollars: $('cfSetup').value.trim(),
        review_url: $('cfReview').value.trim(), files_url: $('cfFiles').value.trim() }, btn, 'Record saved', $('factsMsg'));
      return;
    }
    if (form.id === 'routeForm') {
      if (!$('rfName').value.trim()) { U.showMsg($('routeMsg'), 'Enter the form name Netlify shows for it.', 'warn'); $('rfName').focus(); return; }
      await act({ action: 'form_route', form_name: $('rfName').value.trim(), alert_email: $('rfAlert').value.trim(), site_url: $('rfSite').value.trim(), consent_line: $('rfConsent').value.trim(), is_test: $('rfTest').checked }, btn, 'Form saved', $('routeMsg'));
      return;
    }
    if (form.hasAttribute('data-note-form')) {
      var ta = form.querySelector('textarea');
      if (!ta.value.trim()) { ta.focus(); return; }
      await act({ action: 'report_note', report_id: form.getAttribute('data-note-form'), note: ta.value.trim() }, btn, 'Note saved on the report');
      return;
    }
    if (form.id === 'emailCancelForm') {
      var ecd = $('ecDate');
      if (!ecd.value) { U.showMsg($('ecMsg'), 'Enter the date their email arrived.', 'warn'); ecd.focus(); return; }
      var ec = await U.intent(btn, 'admin-client', { action: 'email_cancel', business_id: detail.id, received_on: ecd.value, note: $('ecNote').value.trim() }, { title: 'Cancel their plan?', yes: 'Cancel their plan' });
      if (ec.cancelled) return;
      if (!ec.ok) { U.showMsg($('ecMsg'), (ec.data && ec.data.error) || 'Nothing was cancelled. Try again in a moment.', 'warn'); return; }
      U.toast(ec.data.mode === 'now' ? 'Cancelled. Their plan stopped today.' : 'Cancelled. Their plan runs to ' + ec.data.endsOn + '.', 'ok'); await reload(); return;
    }
    if (form.id === 'acctForm') {
      var rate = $('er').value.trim();
      U.busy(btn, true, 'Saving…');
      var r = await SS.api('admin-account', { action: 'set', account_id: detail.id, plan: $('ep').value || null, plan_status: $('es').value, account_type: $('ea').value, locked_rate_dollars: rate === '' ? null : rate });
      U.busy(btn, false);
      if (!r.ok) { U.showMsg($('acctMsg'), r.data.error || 'That didn\'t save. Please try again.', 'warn'); return; }
      U.toast('Plan saved', 'ok'); await reload(); return;
    }
    if (form.id === 'noteForm') {
      var nb = $('noteBody'), v = nb.value.trim();
      if (!v) { nb.focus(); return; }
      U.busy(btn, true, 'Saving…');
      var n = await SS.api('admin-notes', { action: 'add', business_id: detail.id, body: v });
      U.busy(btn, false);
      if (!n.ok) { U.showMsg($('noteMsg'), n.data.error || 'That didn\'t save.', 'warn'); return; }
      await reload(); return;
    }
    if (form.id === 'deliverForm') { deliver(form); }
  }

  async function deliver(form) {
    var id = detail.id, files = Array.prototype.slice.call($('dlFiles').files || []), note = $('dlNote').value.trim(), btn = form.querySelector('button[type="submit"]');
    if (!files.length) { U.showMsg($('dlMsg'), 'Choose a file first.', 'warn'); return; }
    if (files.length > 10 || files.some(function (f) { return f.size > 8 * 1024 * 1024; })) { U.showMsg($('dlMsg'), 'Up to 10 files, each 8 MB or smaller.', 'warn'); return; }
    U.busy(btn, true, 'Uploading…');
    try {
      var items = [];
      for (var i = 0; i < files.length; i++) {
        var safe = files[i].name.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80);
        var path = id + '/sunstead/' + Date.now() + '-' + i + '-' + safe;
        var up = await SS.client.storage.from('request-files').upload(path, files[i], { upsert: false, contentType: files[i].type || undefined });
        if (up.error) throw new Error('One of the files didn\'t upload.');
        items.push({ path: path, name: files[i].name, size: files[i].size, mime: files[i].type || null, note: note || null });
      }
      var r = await SS.api('files', { action: 'deliver', business_id: id, items: items });
      if (!r.ok) throw new Error(r.data.error || 'The files didn\'t save.');
      form.reset(); $('dlPicked').textContent = 'Choose files to send'; U.busy(btn, false);
      U.showMsg($('dlMsg'), 'Sent. The client has an email and the files are in their account.', 'ok');
      loadFiles(id);
    } catch (e) { U.busy(btn, false); U.showMsg($('dlMsg'), e.message, 'warn'); }
  }

  function compDialog() {
    var html = '<h2>Add a complimentary client</h2>' +
      '<p class="muted small" style="margin-top:0.5rem">For friends and family. No payment is taken. They get an email to set their password, and the account is written to the audit trail.</p>' +
      '<form class="form" id="compForm" novalidate style="margin-top:0.875rem">' +
      '<div class="row two"><div class="field"><label for="cEmail">Email</label><input id="cEmail" type="email" autocomplete="off" spellcheck="false"></div><div class="field"><label for="cFirst">First name</label><input id="cFirst" autocomplete="off"></div></div>' +
      '<div class="row two"><div class="field"><label for="cBizName">Business name</label><input id="cBizName" autocomplete="off"></div><div class="field"><label for="cPlan">Plan</label><select id="cPlan">' +
        P.PLAN_ORDER.map(function (k) { return '<option value="' + k + '">' + esc(P.PLAN_NAMES[k] + ' · ' + SS.money(P.PLAN_CENTS[k]) + '/mo') + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="field"><label for="cRate">Locked rate, $ a month <span class="muted">(optional)</span></label><input id="cRate" inputmode="decimal" autocomplete="off" placeholder="Leave blank for the plan price"></div>' +
      '<div class="notice" id="compMsg" hidden></div><div class="actions"><button class="btn btn-sm" type="submit">Send invite and activate</button></div></form>';
    SS.openDialog(html, function (dialog) {
      dialog.querySelector('#compForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        var email = $('cEmail').value.trim(), first = $('cFirst').value.trim(), biz = $('cBizName').value.trim(), btn = e.target.querySelector('button');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !first || !biz) { U.showMsg($('compMsg'), 'Add an email, a first name and a business name.', 'warn'); return; }
        U.busy(btn, true, 'Sending…');
        var r = await SS.api('admin-account', { action: 'comp', email: email, first: first, business: biz, plan: $('cPlan').value, rate_dollars: $('cRate').value.trim() || null });
        U.busy(btn, false);
        if (!r.ok) { U.showMsg($('compMsg'), r.data.error || 'That didn\'t go through.', 'warn'); return; }
        U.showMsg($('compMsg'), email + ' is invited and active.', 'ok');
        e.target.reset();
        U.refresh();
      });
    });
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('[data-comp-open]')) { compDialog(); return; }
    if (!t.closest('#clientsRoot')) return;
    var f = t.closest('[data-cl-filter]'); if (f) { filter = f.getAttribute('data-cl-filter'); renderList(); var nb = document.querySelector('[data-cl-filter="' + filter + '"]'); if (nb) nb.focus(); return; }
    if (t.closest('[data-cl-retry]')) { U.refresh(); return; }
    if (t.closest('[data-cl-reload]')) { renderDetail(detail.id); return; }
    onClick(t);
  });
  document.addEventListener('change', async function (e) {
    var box = e.target.closest && e.target.closest('[data-intake]');
    if (box && box.closest('#clientsRoot') && detail.id) {
      box.disabled = true;
      var r = await SS.api('admin-client', { action: 'intake', business_id: detail.id, item: box.getAttribute('data-intake'), on: box.checked });
      box.disabled = false;
      if (!r.ok) { box.checked = !box.checked; U.toast((r.data && r.data.error) || 'That didn\'t save.', 'warn'); return; }
      if (detail.data && r.data.setup) detail.data.setup = Object.assign({}, detail.data.setup, r.data.setup);
      U.toast(box.checked ? 'Marked as arrived' : 'Marked as not arrived', 'ok');
      return;
    }
    if (e.target.id !== 'dlFiles') return;
    var n = e.target.files.length;
    $('dlPicked').textContent = n ? (n === 1 ? e.target.files[0].name : n + ' files chosen') : 'Choose files to send';
  });
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'clSearch') return;
    query = e.target.value.trim();
    var pos = e.target.selectionStart; renderList();
    var s = $('clSearch'); s.focus(); s.setSelectionRange(pos, pos);
  });
  document.addEventListener('submit', function (e) {
    if (!e.target.closest('#clientsRoot')) return;
    e.preventDefault(); onSubmit(e.target);
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.clients = { show: function () { var id = idFromHash(); if (id) renderDetail(id); else { detail = { id: null, data: null, error: null }; renderList(); } } };
})();
