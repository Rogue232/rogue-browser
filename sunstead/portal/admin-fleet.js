/* Owner view: Fleet (#/fleet). Internal tooling, never client-visible.
   Every number on these screens is read by the fleet-admin function at the moment the screen opens:
   clients from the accounts, checks from the run log, money from Stripe, activity from the audit log.
   Nothing is sample data. A thing that can't be read says so; it is never shown as a zero.

   Screens: Overview · Clients (and one client's dossier) · Pods (and one pod's page) · Activity ·
   Money · Board. Exceptions is the one queue the whole owner view shares (#/exceptions).
   The strip at the top of every Fleet screen carries Fleet Pause and the vulnerability counts.

   Every button is an intent: it reads Pending while the server works, then Confirmed (or says it did
   not go through). An action that posts or emails in a client's name first shows a sentence, written
   by the server, saying exactly what will happen; only the second press does it. */
(function () {
  'use strict';
  var SS = window.SS, U = window.SSA, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var TABS = [['', 'Overview'], ['clients', 'Clients'], ['pods', 'Pods'], ['exceptions', 'Exceptions'], ['activity', 'Activity'], ['money', 'Money'], ['board', 'Board']];
  var F = { head: null, flash: null, seq: 0, river: { source: '', client: '', rows: [], older: null } };

  /* ---------------- small words ---------------- */
  function ago(iso) {
    if (!iso) return 'never';
    var s = (Date.now() - Date.parse(iso)) / 1000;
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + (Math.round(s / 86400) === 1 ? ' day ago' : ' days ago');
  }
  function until(iso) {
    if (!iso) return '';
    var s = (Date.parse(iso) - Date.now()) / 1000;
    if (s <= 0) return 'now';
    if (s < 3600) return 'in ' + Math.max(1, Math.round(s / 60)) + ' min';
    if (s < 86400) return 'in ' + Math.round(s / 3600) + ' h';
    return 'in ' + Math.round(s / 86400) + (Math.round(s / 86400) === 1 ? ' day' : ' days');
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function money(c) { return c == null ? '' : SS.money(c); }
  var TONE = { ok: 'ok', problem: 'bad', failed: 'bad', dark: 'none', stopped: 'pending', never: 'none', skipped: 'none', na: 'none', running: 'pending' };
  var WORD = { ok: 'Fine', problem: 'Problem', failed: 'Check broke', dark: 'Not connected', stopped: 'Stopped', never: 'Not run yet', skipped: 'Nothing to do', na: 'Doesn\'t apply', running: 'Running' };
  // Tiers are quiet marks, not alarm colours: a filled dot, a ring, a dash.
  var TIER = { now: ['Now', 'Emailed to you at once'], today: ['Today', 'In today\'s digest'], digest: ['Digest', 'In Monday\'s list'] };
  function tier(t) { return TIER[t] ? '<span class="tier tier-' + t + '" title="' + esc(TIER[t][1]) + '"><i aria-hidden="true"></i>' + TIER[t][0] + '</span>' : ''; }
  var KIND = { account: 'Client', site: 'Site, no account yet', test: 'Test business', house: 'Sunstead\'s own site' };
  var LOCK = '<svg class="ic lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  function say(f) { f.hash = location.hash; return f; }
  // The numbers each check works to, in words. The values come from the check's own code.
  var days = function (v) { return plural(v, 'day'); }, mbs = function (v) { return (v / 1048576).toFixed(1) + ' MB'; };
  var LIMIT = {
    sslSoonDays: ['Certificate running out: in today\'s digest from', function (v) { return days(v) + ' left'; }],
    sslNowDays: ['Certificate running out: emailed at once from', function (v) { return days(v) + ' left'; }],
    domainSoonDays: ['Domain running out: in today\'s digest from', function (v) { return days(v) + ' left'; }],
    domainNowDays: ['Domain running out: emailed at once from', function (v) { return days(v) + ' left'; }],
    pageSweepEveryHours: ['Every page on the site is asked about every', function (v) { return plural(v, 'hour'); }],
    fullTestEveryDays: ['A real test email goes through each client\'s form every', days],
    traceLateMinutes: ['A test email still not delivered is a problem after', function (v) { return plural(v, 'minute'); }],
    draftWindowDays: ['A reply is drafted for a review newer than', days],
    ratingDrop: ['A falling rating is flagged from a drop of', function (v) { return v + ' stars'; }],
    heavyHomeBytes: ['A home page goes on the board from', mbs],
    heavyHomeSoonBytes: ['A home page is "fix soon" from', mbs],
    driftMinutes: ['Stripe\'s charge date may differ from the account\'s by', function (v) { return plural(v, 'minute'); }]
  };

  /* ---------------- reading ---------------- */
  function route() {
    var h = (location.hash || '').replace(/^#\/?/, '').split('/');
    return { tab: h[1] || '', key: h[2] ? decodeURIComponent(h[2]) : null };
  }
  async function read(body) {
    var r = await SS.api('fleet-admin', body);
    if (r.ok && r.data && r.data.head) F.head = r.data.head;
    return r;
  }
  function failNote(r, what) { return '<div class="notice warn" role="alert"><b>' + esc(what) + ' didn\'t load.</b> ' + esc((r.data && r.data.error) || 'Please try again in a moment.') + '</div>'; }

  /* ---------------- the strip on every Fleet screen ---------------- */
  function strip() {
    var h = F.head;
    if (!h) return '<section class="fl-strip" aria-label="Fleet controls"><p class="muted">Reading the fleet…</p></section>';
    var p = h.pause, paused = p.readable && p.paused;
    var line = !p.readable ? 'Fleet Pause can\'t be read right now. Run supabase/migration-finish-dec13.sql (section 10), then refresh.'
      : paused ? 'Paused ' + ago(p.at) + (p.reason ? ' (' + p.reason + ')' : '') + '. Emails to clients and leads are held and go out in order when sends resume. Lead alerts and alerts to you still go.'
      : 'Sending normally. Pausing holds every email to clients and leads; lead alerts, checks and alerts to you keep going.';
    var btn = !p.readable ? ''
      : paused ? (h.canResume ? '<button type="button" class="btn btn-sm" data-fl-pause="resume">Resume sends</button>' : '<span class="muted small">Only the owner can resume</span>')
      : '<button type="button" class="btn btn-danger btn-sm" data-fl-pause="pause">Pause all sends</button>';
    var v = h.vulns, w = h.severityWords || {};
    var counts = !v.table ? '<span class="muted small">The board\'s table isn\'t there yet</span>'
      : ['urgent', 'soon', 'small', 'minor'].map(function (s) { return '<span class="sev sev-' + s + (v[s] ? ' has' : '') + '"><b>' + v[s] + '</b> ' + esc(w[s] || s) + '</span>'; }).join('');
    return '<section class="fl-strip' + (paused ? ' is-paused' : '') + '" aria-label="Fleet controls">' +
      '<div class="fl-pause"><div class="fl-pause-text"><b><span class="dot ' + (!p.readable ? 'warn' : paused ? 'down' : 'up') + '" aria-hidden="true"></span> Fleet Pause: ' + (!p.readable ? 'unknown' : paused ? 'on' : 'off') + '</b><span>' + esc(line) + '</span></div>' + btn + '</div>' +
      '<a class="fl-vulns" href="#/fleet/board" aria-label="Vulnerability board: ' + (v.table ? esc(v.urgent + ' urgent, ' + v.soon + ' fix soon, ' + v.small + ' small, ' + v.minor + ' minor') : 'not available') + '"><span class="fl-vulns-label">Vulnerabilities</span>' + counts + '</a>' +
      '</section>';
  }
  function tabs(cur) {
    var n = (U.state.console.exceptions || []).length;
    return '<nav class="fl-tabs" aria-label="Fleet screens">' + TABS.map(function (t) {
      var href = t[0] === 'exceptions' ? '#/exceptions' : '#/fleet' + (t[0] ? '/' + t[0] : '');
      return '<a href="' + href + '"' + (t[0] === cur ? ' aria-current="page"' : '') + '>' + t[1] + (t[0] === 'exceptions' && n ? ' <span class="count">' + n + '</span>' : '') + '</a>';
    }).join('') + '</nav>';
  }
  function frame(cur, body) {
    var root = $('fleetRoot'); if (!root) return;
    // What the last press did stays on screen until you leave the screen or press something else.
    if (F.flash && F.flash.hash !== location.hash) F.flash = null;
    // a reply being edited survives the redraw that follows any other press
    var keep = {}; [].forEach.call(root.querySelectorAll('textarea[id^="rv"]'), function (t) { if (t.value !== t.defaultValue) keep[t.id] = t.value; });
    root.innerHTML = strip() + tabs(cur) + U.intentLine('flIntent', F.flash) + '<div class="fl-body">' + body + '</div>';
    Object.keys(keep).forEach(function (id) { var t = $(id); if (t) t.value = keep[id]; });
    U.confirmLine('flIntent', F.flash);
    var ap = $('autopilotRoot'); if (ap) ap.hidden = !(cur === 'pods' && !route().key);
    window.SSShell.badge('fleet', F.head && F.head.pause.readable && F.head.pause.paused ? 1 : 0);
  }
  function loading(cur, title) { frame(cur, U.head(null, title, null, null, 'fleetTitle') + '<section class="panel"><p class="muted">Reading…</p></section>'); }

  /* ---------------- Overview ---------------- */
  function overview(d) {
    var c = d.counts, m = d.money, q = d.queue;
    var HEALTH = { green: 'up', amber: 'warn', red: 'down', unknown: '' };
    var okPods = d.pods.filter(function (p) { return p.state === 'ok'; }).length, live = d.pods.filter(function (p) { return p.state !== 'na'; }).length;
    var mrr = m.connected
      ? U.tile('Monthly recurring', money(m.mrrCents), null, { sub: 'Stripe · ' + plural(m.payingCount, 'paying plan') + (m.trialing.count ? ' · ' + m.trialing.count + ' not charged yet' : '') + (m.livemode === false ? ' · test mode' : ''), route: 'fleet/money' })
      : U.tile('Monthly recurring', 'Not connected', null, { sub: 'Stripe can\'t be read here. On the accounts: ' + money(d.books.cents) + '/mo across ' + plural(d.books.plans, 'paying plan') + '.', route: 'fleet/money' });
    var checks = d.pods.map(function (p) {
      var meta = p.schedule + ' · ' + (p.lastAt ? 'last run ' + ago(p.lastAt) : 'has not run yet') + (p.next ? ' · next ' + until(p.next) : (p.lastAt && p.dueNow ? ' · due now' : ''));
      var n = p.counts, bits = [];
      if (n.problem) bits.push(plural(n.problem, 'problem')); if (n.failed) bits.push(n.failed + ' broke'); if (n.dark) bits.push(n.dark + ' not connected');
      return U.row({ href: '#/fleet/pods/' + encodeURIComponent(p.key), name: p.name, meta: meta + (bits.length ? ' · ' + bits.join(', ') : ''), right: U.pill(p.stopped ? 'Stopped' : (WORD[p.state] || p.stateWords), TONE[p.state] || 'none'), avatarHtml: '' });
    });
    var first = q.first.map(function (x) {
      return '<li class="item"><a class="item-main" href="#/exceptions"><b>' + esc(x.title) + '</b><span class="item-meta">' + esc('since ' + U.day(x.since)) + '</span></a><span class="item-side">' + tier(x.tier) + '</span></li>';
    });
    var mix = d.planMix.map(function (p) { return '<div><dt>' + esc(p.name || 'Older plan') + '</dt><dd>' + p.count + (p.cents ? ' <span class="muted">' + esc(money(p.cents)) + '/mo</span>' : '') + '</dd></div>'; });
    var acts = (d.activity.rows || []).map(riverRow);
    return U.head(null, 'Fleet', 'Every client, every check, and what needs you. Read just now from the accounts, the run log, Stripe and the audit log.', '<button type="button" class="btn btn-ghost btn-sm" data-fl-refresh>Refresh</button>', 'fleetTitle') +
      '<section class="fl-health fl-health-' + esc(d.health.key) + '" aria-label="System health"><span class="dot ' + (HEALTH[d.health.key] || '') + '" aria-hidden="true"></span><div><b>' + esc(d.health.words) + '</b><span>' + esc(d.health.why) + '</span></div>' + (q.total ? '<a class="link small" href="#/exceptions">Open the queue</a>' : '') + '</section>' +
      '<section class="tiles" aria-label="Fleet numbers">' +
        U.tile('Clients', String(c.clients), null, { sub: plural(c.onPlan, 'on a plan', 'on a plan') + (c.comp ? ' (' + c.comp + ' free)' : '') + ' · ' + plural(c.sites, 'site') + ' run' + (c.sitesNoAccount ? ', ' + c.sitesNoAccount + ' with no account yet' : ''), route: 'fleet/clients' }) +
        mrr +
        U.tile('Waiting on you', String(q.total), null, { sub: q.total ? q.now + ' now · ' + q.today + ' today · ' + q.digest + ' digest' : 'The exception queue is empty', route: 'exceptions' }) +
        U.tile('Checks', live ? okPods + ' of ' + live + ' fine' : 'None yet', null, { sub: plural(d.pods.length, 'check') + ' on a schedule' + (d.pods.length > live ? ' (' + (d.pods.length - live) + ' with no client to check yet)' : '') + ', plus Autopilot', route: 'fleet/pods' }) +
      '</section>' +
      // What needs the owner comes first, on every screen size; the checks follow it.
      '<div class="grid-main fl-two"><div class="col">' +
        U.panel({ id: 'flNeeds', title: 'Needs you', action: q.total ? '<a class="link small" href="#/exceptions">Open the queue</a>' : '',
          body: first.length ? '<ul class="items compact">' + first.join('') + '</ul>' : '<p class="muted">Nothing is waiting.</p>' }) +
        U.panel({ id: 'flChecks', title: 'Checks', sub: 'What runs by itself for each client. Open one for its run log and its stop switch.', body: '<ul class="rlist fl-rows">' + checks.join('') + '</ul>' }) +
      '</div><div class="col">' +
        U.panel({ id: 'flMix', title: 'Plan mix', sub: 'From the accounts. Sunstead\'s own site and the test business are never counted as clients.',
          body: mix.length ? '<dl class="kv">' + mix.join('') + '</dl>' : '<p class="muted">No client is on a plan yet.</p>' }) +
        U.panel({ id: 'flToday', title: 'Latest activity', action: '<a class="link small" href="#/fleet/activity">All activity</a>',
          body: d.activity.unavailable ? '<p class="muted">The audit log can\'t be read yet.</p>' : acts.length ? '<ol class="river compact">' + acts.join('') + '</ol>' : '<p class="muted">Nothing has been logged yet.</p>' }) +
      '</div></div>' +
      (d.unavailable && d.unavailable.length ? '<p class="muted small">Could not be read, so left out rather than guessed: ' + esc(d.unavailable.join(', ')) + '.</p>' : '');
  }

  /* ---------------- Clients ---------------- */
  function clientLine(c) {
    var p = c.pods, bits = [];
    bits.push(KIND[c.kind] || 'Client');
    if (c.planName) bits.push(c.planName + (c.accountType === 'comp' ? ' · free account' : c.rateCents ? ' · ' + money(c.rateCents) + '/mo' : '')); else if (c.kind === 'account') bits.push('No plan');
    if (c.domain) bits.push(c.domain);
    var state = !p.total ? U.pill('No checks apply', 'none') : p.problem ? U.pill(plural(p.problem, 'problem'), 'bad') : p.never === p.total ? U.pill('Not checked yet', 'none') : U.pill(p.ok + ' of ' + p.total + ' fine', p.ok === p.total ? 'ok' : 'none');
    return U.row({ href: '#/fleet/clients/' + encodeURIComponent(c.key), name: c.business, meta: bits.join(' · '), right: (c.exceptions ? U.pill(plural(c.exceptions, 'exception'), 'pending') + ' ' : '') + state });
  }
  function clients(d) {
    var real = d.clients.filter(function (c) { return c.kind === 'account' || c.kind === 'site'; }), other = d.clients.filter(function (c) { return c.kind === 'test' || c.kind === 'house'; });
    return U.head(null, 'Clients', 'Everyone Sunstead runs something for, from the accounts and the list of sites. Open one for its dossier.', null, 'fleetTitle') +
      U.panel({ id: 'flClients', title: plural(real.length, 'client'), body: U.list(real.map(clientLine), ['No clients yet', 'A client appears here the moment their account exists or their site is listed.']) }) +
      (other.length ? U.panel({ id: 'flOther', title: 'Also checked, never counted as clients', body: U.list(other.map(clientLine), ['', '']) }) : '') +
      (d.unavailable && d.unavailable.length ? '<p class="muted small">Could not be read: ' + esc(d.unavailable.join(', ')) + '.</p>' : '');
  }
  function lockedValue(f) {
    var v = f.value;
    if (v == null || v === '') return '<span class="muted">Not on file</span>';
    if (f.key === 'price') {
      var parts = [];
      if (v.buildFeeCents != null) parts.push(money(v.buildFeeCents) + ' build' + (v.build ? ' (' + String(v.build).replace(/[_-]/g, ' ') + ')' : ''));
      // A free account is never shown with a rate as if it were charged.
      if (v.free) parts.push('Free account: nothing is billed');
      else if (v.rateCents != null) parts.push(money(v.rateCents) + (v.interval === 'year' ? '/mo, billed yearly' : '/mo'));
      return parts.length ? esc(parts.join(' · ')) : '<span class="muted">Not on file</span>';
    }
    if (f.key === 'plan') return v.name ? esc(v.name + (v.status && v.status !== 'active' ? ' (' + v.status + ')' : '') + (v.accountType === 'comp' ? ' · free account' : '')) : '<span class="muted">No plan</span>';
    return esc(String(v));
  }
  function dossier(d) {
    var c = d.client;
    var locked = d.locked.map(function (f) {
      return '<div class="locked"><dt>' + LOCK + esc(f.label) + '<span class="sr-only"> (locked)</span></dt><dd>' + lockedValue(f) + '</dd><dd class="locked-where">' + esc(f.where) + '</dd></div>';
    }).join('');
    var pods = d.pods.map(function (p) {
      var can = p.applies && !p.stopped;
      return '<li class="item item-wrap item-one"><div class="item-main"><b><a class="link-plain" href="#/fleet/pods/' + encodeURIComponent(p.key) + '">' + esc(p.name) + '</a></b>' +
        '<span class="item-meta">' + esc((p.summary || (p.applies ? 'Has not run yet.' : '')) + (p.at ? ' · ' + ago(p.at) : '')) + '</span></div>' +
        '<span class="item-side">' + (p.outcome === 'problem' ? tier(p.tier) : '') + U.pill(WORD[p.outcome] || p.outcome, TONE[p.outcome] || 'none') + '</span>' +
        (can ? '<div class="item-acts"><button type="button" class="btn btn-ghost btn-sm" data-fl-run="' + esc(p.key) + '" data-client="' + esc(c.key) + '" aria-label="Run now: ' + esc(p.name || p.key) + '">Run now</button></div>' : '') + '</li>';
    }).join('');
    var ex = d.exceptions.map(function (x) { return '<li class="item"><a class="item-main" href="#/exceptions"><b>' + esc(x.title) + '</b><span class="item-meta">' + esc(x.label + ' · since ' + U.day(x.since)) + '</span></a><span class="item-side">' + tier(x.tier) + '</span></li>'; }).join('');
    var hist = (d.history.rows || []).map(riverRow).join('');
    return '<a class="back-link" href="#/fleet/clients">' + U.ic('back') + 'Clients</a>' +
      U.head(null, c.business, (KIND[c.kind] || 'Client') + (c.domain ? ' · ' + c.domain : ''), c.profileId ? '<a class="btn btn-ghost btn-sm" href="#/clients/' + esc(c.profileId) + '">Open their full page</a>' : '', 'fleetTitle') +
      (d.note ? '<div class="notice">' + esc(d.note) + '</div>' : '') +
      '<div class="grid-main fl-two"><div class="col">' +
        U.panel({ id: 'flLocked', title: 'Locked details', sub: 'These five are never edited from Fleet. Each one changes in one place only, and every change is logged below.', body: '<dl class="locked-list">' + locked + '</dl>' }) +
        U.panel({ id: 'flCPods', title: 'Checks for this client', body: '<ul class="items">' + pods + '</ul>' }) +
      '</div><div class="col">' +
        (ex ? U.panel({ id: 'flCEx', title: 'Waiting on you', body: '<ul class="items compact">' + ex + '</ul>' }) : '') +
        U.panel({ id: 'flContacts', title: 'Who can act for them', sub: d.contactsNote,
          body: d.contacts.length ? '<ul class="items compact">' + d.contacts.map(function (p) { return '<li class="item"><div class="item-main"><b>' + esc(p.name || 'Name not on file') + '</b><span class="item-meta">' + esc(p.role + (p.email ? ' · ' + p.email : '')) + '</span></div></li>'; }).join('') + '</ul>' : '<p class="muted">No account, so nobody is on file.</p>' }) +
      '</div></div>' +
      U.panel({ id: 'flHist', title: 'History', sub: 'Every recorded change and event for this client, newest first. Rows are only ever added.',
        body: !c.profileId ? '<p class="muted">History is kept per account. This entry has no account yet.</p>' : d.history.unavailable ? '<p class="muted">The audit log can\'t be read yet.</p>' : hist ? '<ol class="river">' + hist + '</ol>' : '<p class="muted">Nothing has been logged for this client yet.</p>' });
  }

  /* ---------------- Pods ---------------- */
  function podsList(d) {
    var rows = d.pods.map(function (p) {
      var n = p.counts, bits = [plural(n.applies, 'client')];
      if (n.ok) bits.push(n.ok + ' fine'); if (n.problem) bits.push(plural(n.problem, 'problem')); if (n.failed) bits.push(n.failed + ' broke'); if (n.dark) bits.push(n.dark + ' not connected'); if (n.never) bits.push(n.never + ' not run yet');
      return '<li class="pod-card"><div class="pod-top"><h2><a href="#/fleet/pods/' + encodeURIComponent(p.key) + '">' + esc(p.name) + '</a></h2>' + U.pill(p.stop.all ? 'Stopped' : p.stateWords, TONE[p.stop.all ? 'stopped' : p.state] || 'none') + '</div>' +
        '<p>' + esc(p.does) + '</p>' +
        '<dl><div><dt>Schedule</dt><dd>' + esc(p.schedule) + '</dd></div><div><dt>Last run</dt><dd>' + esc(p.lastAt ? ago(p.lastAt) : 'Not yet') + '</dd></div><div><dt>Next</dt><dd>' + esc(p.stop.all ? 'Stopped' : p.next ? until(p.next) : 'At the next tick') + '</dd></div><div><dt>Clients</dt><dd>' + esc(bits.join(', ')) + '</dd></div></dl></li>';
    }).join('');
    return U.head(null, 'Pods', 'The checks that run for each client by themselves. Each one has a schedule, a run log, a stop switch and an alert when it finds something.', null, 'fleetTitle') +
      (!d.runsReadable ? '<div class="notice warn"><b>The run log can\'t be read yet.</b> Run supabase/migration-finish-dec13.sql in Supabase. Until then the three older jobs (site checks, the Google pull, the monthly report) run on their own timers, and the rest wait.</div>' : '') +
      '<ul class="pod-grid">' + rows + '</ul>';
  }
  function podPage(d) {
    var p = d.pod, stopAll = p.stop.all;
    var sw = !p.stop.readable ? '<p class="muted">The stop switch can\'t be read yet (the table arrives with the finish migration).</p>'
      : stopAll ? '<p class="rt-line"><span class="dot warn" aria-hidden="true"></span> <b>Stopped for every client</b> ' + esc(ago(stopAll.at)) + (stopAll.reason ? ': ' + esc(stopAll.reason) : '') + '</p>' +
          (d.canResume ? '<button type="button" class="btn btn-sm" data-fl-resume="' + esc(p.key) + '" data-scope="all">Resume this check</button>' : '<p class="muted small">Only the owner can resume it.</p>')
      : '<p class="rt-line"><span class="dot up" aria-hidden="true"></span> <b>On.</b> ' + esc(p.lastAt ? 'Last run ' + ago(p.lastAt) + '.' : 'It has not run yet.') + ' ' + esc(p.next ? 'Next ' + until(p.next) + '.' : 'It runs at the next 15-minute tick.') + '</p>' +
          '<button type="button" class="btn btn-danger btn-sm" data-fl-stop="' + esc(p.key) + '" data-scope="all">Stop this check</button>';
    var th = p.thresholds ? Object.keys(p.thresholds).map(function (k) {
      var L = LIMIT[k], v = p.thresholds[k];
      return '<div><dt>' + esc(L ? L[0] : k.replace(/([A-Z])/g, ' $1').toLowerCase()) + '</dt><dd>' + esc(L ? L[1](v) : String(v)) + '</dd></div>';
    }).join('') : '';
    var per = p.clients.map(function (c) {
      var acts = '';
      if (c.applies) {
        if (!c.stopped) acts += '<button type="button" class="btn btn-ghost btn-sm" data-fl-run="' + esc(p.key) + '" data-client="' + esc(c.key) + '" aria-label="Run now: ' + esc(c.business) + '">Run now</button>';
        if (!c.stopped && p.key === 'form.test') acts += '<button type="button" class="btn btn-ghost btn-sm" data-fl-run="' + esc(p.key) + '" data-client="' + esc(c.key) + '" data-full="1">Send the test email now</button>';
        acts += '<button type="button" class="btn btn-ghost btn-sm" data-fl-drill="' + esc(p.key) + '" data-client="' + esc(c.key) + '" data-name="' + esc(c.business) + '" aria-label="Drill: ' + esc(c.business) + '">Drill</button>';
        if (p.stop.readable && !stopAll) acts += c.stopped ? (d.canResume ? '<button type="button" class="btn btn-ghost btn-sm" data-fl-resume="' + esc(p.key) + '" data-scope="' + esc(c.key) + '" aria-label="Resume: ' + esc(c.business) + '">Resume</button>' : '') : '<button type="button" class="btn btn-ghost btn-sm" data-fl-stop="' + esc(p.key) + '" data-scope="' + esc(c.key) + '" aria-label="Stop for them: ' + esc(c.business) + '">Stop for them</button>';
      }
      return '<li class="item item-wrap"><div class="item-main"><b>' + esc(c.business) + '</b><span class="item-meta">' + esc((c.summary || 'Has not run yet.') + (c.at ? ' · ' + ago(c.at) : '')) + '</span></div>' +
        '<span class="item-side">' + (c.outcome === 'problem' ? tier(c.tier) : '') + U.pill(WORD[c.outcome] || c.outcome, TONE[c.outcome] || 'none') + '</span>' + (acts ? '<div class="item-acts">' + acts + '</div>' : '') + '</li>';
    }).join('');
    var log = d.log.map(function (r) {
      return '<li><time datetime="' + esc(r.at) + '">' + esc(U.when(r.at)) + '</time><div><b>' + esc(r.business || 'Whole run') + (r.drill ? ' <span class="tag">Drill</span>' : '') + (r.actor && r.actor !== 'schedule' ? ' <span class="tag">By hand</span>' : '') + '</b><span>' + esc(r.summary || '') + '</span></div>' +
        '<span class="river-side">' + (r.outcome === 'problem' ? tier(r.tier) : '') + U.pill(WORD[r.outcome] || r.outcome, TONE[r.outcome] || 'none') + '</span></li>';
    }).join('');
    return '<a class="back-link" href="#/fleet/pods">' + U.ic('back') + 'Pods</a>' +
      U.head(null, p.name, p.does, null, 'fleetTitle') +
      '<div class="grid-main fl-two"><div class="col">' +
        U.panel({ id: 'flPClients', title: 'Per client', sub: '"Drill" makes up a failure to prove the alert reaches you: one item marked [Drill] in your queue and one email marked [Drill]. The check itself isn\'t run.', body: '<ul class="items">' + per + '</ul>' }) +
        (d.held ? heldPanel(d) : '') + (d.reviews ? reviewsPanel(d) : '') +
      '</div><div class="col">' +
        U.panel({ id: 'flPSwitch', title: 'Schedule and stop switch', sub: p.schedule + '. Watching: ' + p.watching, body: sw + (th ? '<h3 class="group-head">Thresholds</h3><dl class="kv">' + th + '</dl>' : '') +
          '<p class="muted small" style="margin-top:0.875rem">Any admin can stop a check; only the owner can resume it. A stopped check logs "stopped" at each scheduled time, so the gap is on record.</p>' }) +
      '</div></div>' +
      U.panel({ id: 'flPLog', title: 'Run log', sub: 'The latest 60 rows, newest first.', body: !d.logReadable ? '<p class="muted">The run log can\'t be read yet.</p>' : log ? '<ol class="river">' + log + '</ol>' : '<p class="muted">No run has been logged yet.</p>' });
  }
  function heldPanel(d) {
    var rows = d.held.map(function (h) {
      return '<li class="item item-wrap"><div class="item-main"><b>' + esc((h.name || 'No name') + ' → ' + h.business) + '</b><span class="item-meta">' + esc(U.when(h.at) + ' · held because: ' + (h.why || 'spam score')) + '</span>' +
        (h.message ? '<p class="held-msg">' + esc(h.message) + '</p>' : '') + '<span class="item-meta">' + esc([h.email, h.phone, h.service].filter(Boolean).join(' · ')) + '</span></div>' +
        '<div class="item-acts"><button type="button" class="btn btn-sm" data-fl-spam="rescue" data-id="' + esc(h.id) + '" aria-label="Not spam: send it on, from ' + esc(h.name || 'no name') + '">Not spam: send it on</button><button type="button" class="btn btn-ghost btn-sm" data-fl-spam="keep" data-id="' + esc(h.id) + '" aria-label="It is spam, from ' + esc(h.name || 'no name') + '">It is spam</button></div></li>';
    }).join('');
    return U.panel({ id: 'flHeld', title: 'Held as spam, not looked at yet', sub: 'From the last 30 days. Nothing here reached a client. "Not spam" counts it as a lead and emails it to them now, after showing you exactly what will be sent.',
      body: !d.heldReadable ? '<p class="muted">The lead list can\'t be read.</p>' : rows ? '<ul class="items">' + rows + '</ul>' : '<p class="muted">Nothing is waiting to be looked at.</p>' });
  }
  function reviewsPanel(d) {
    var waiting = d.reviews.filter(function (r) { return r.status === 'drafted' || r.status === 'failed'; }), done = d.reviews.filter(function (r) { return r.status === 'posted' || r.status === 'skipped'; });
    var rows = waiting.map(function (r) {
      return '<li class="item item-wrap"><div class="item-main"><b>' + esc(r.business + ': ' + plural(r.stars, 'star') + ' from ' + (r.reviewer || 'a customer')) + '</b>' +
        (r.comment ? '<p class="held-msg">' + esc(r.comment) + '</p>' : '<span class="item-meta">No words, only the rating.</span>') +
        '<label class="sr-only" for="rv' + esc(String(r.id)) + '">Reply to post</label><textarea id="rv' + esc(String(r.id)) + '" rows="3" maxlength="1500">' + esc(r.draft || '') + '</textarea>' +
        (r.status === 'failed' ? '<span class="item-meta">Last try failed: ' + esc(r.error || 'no reason given') + '</span>' : '') + '</div>' +
        '<div class="item-acts"><button type="button" class="btn btn-sm" data-fl-review="approve" data-id="' + esc(String(r.id)) + '" aria-label="Approve and post: reply to ' + esc(r.reviewer || 'a customer') + ', ' + esc(r.business) + '">Approve and post</button><button type="button" class="btn btn-ghost btn-sm" data-fl-review="skip" data-id="' + esc(String(r.id)) + '" aria-label="Don\'t reply to ' + esc(r.reviewer || 'a customer') + ', ' + esc(r.business) + '">Don\'t reply</button></div></li>';
    }).join('');
    return U.panel({ id: 'flReviews', title: 'Replies waiting for you', sub: 'Drafted from fixed texts. Nothing is posted until you approve that exact wording, and you are shown what will be posted first.',
      body: !d.reviewsReadable ? '<p class="muted">The reviews table isn\'t there yet (finish migration, section 10).</p>' : (rows ? '<ul class="items">' + rows + '</ul>' : '<p class="muted">No reply is waiting.</p>') +
        (done.length ? '<p class="muted small" style="margin-top:0.75rem">' + esc(done.filter(function (r) { return r.status === 'posted'; }).length + ' posted, ' + done.filter(function (r) { return r.status === 'skipped'; }).length + ' skipped recently.') + '</p>' : '') });
  }

  /* ---------------- Activity ---------------- */
  var OUT = { held: ['Held', 'pending'], gated: ['Gated', 'pending'], dry_run: ['Not sent (switched off)', 'none'], refused: ['Refused', 'bad'], failed: ['Failed', 'bad'] };
  function riverRow(r) {
    var o = OUT[r.outcome];
    // a check that ran and found something is a problem, not a failed check: the pill says the same as the line
    if (r.outcome === 'failed' && /found a problem/i.test(r.label || '')) o = ['Problem', 'bad'];
    return '<li><time datetime="' + esc(r.at) + '">' + esc(U.when(r.at)) + '</time><div><b>' + esc(r.label) + (r.business ? ' <span class="river-biz">' + esc(r.business) + '</span>' : '') + '</b>' + (r.detail ? '<span>' + esc(r.detail) + '</span>' : '') + '</div>' +
      '<span class="river-side">' + (o ? U.pill(o[0], o[1]) : '') + '</span></li>';
  }
  function activity(d, more) {
    var R = F.river;
    if (!more) R.rows = d.river.rows; else R.rows = R.rows.concat(d.river.rows);
    R.older = d.river.older;
    var src = [['', 'Everything']].concat(Object.keys(d.sources).map(function (k) { return [k, d.sources[k]]; }));
    return U.head(null, 'Activity', 'Everything the system did and every change anyone made, newest first, as it was written at the time. Rows are only ever added: nothing here can be edited or removed, by anyone.', null, 'fleetTitle') +
      '<div class="fl-filters"><div class="seg-filter" role="group" aria-label="Show activity from">' + src.map(function (s) { return '<button type="button" aria-pressed="' + (R.source === s[0]) + '" data-fl-source="' + esc(s[0]) + '">' + esc(s[1]) + '</button>'; }).join('') + '</div>' +
      '<div class="field fl-pick"><label for="flClient">Client</label><select id="flClient"><option value="">All clients</option>' + d.clients.map(function (c) { return '<option value="' + esc(c.id) + '"' + (R.client === c.id ? ' selected' : '') + '>' + esc(c.business) + '</option>'; }).join('') + '</select></div></div>' +
      '<section class="panel">' + (d.river.unavailable ? '<p class="muted">The audit log can\'t be read yet.</p>' : R.rows.length ? '<ol class="river">' + R.rows.map(riverRow).join('') + '</ol>' : '<p class="muted">Nothing matches.</p>') +
      (R.older ? '<div class="actions" style="margin-top:1rem"><button type="button" class="btn btn-ghost btn-sm" data-fl-older>Older</button></div>' : '') + '</section>';
  }

  /* ---------------- Money ---------------- */
  function moneyScreen(d) {
    var m = d.money;
    var head = U.head(null, 'Money', 'Read from Stripe just now. Nothing on this screen is stored, estimated or filled in.', '<button type="button" class="btn btn-ghost btn-sm" data-fl-refresh>Refresh</button>', 'fleetTitle');
    if (!m.connected) {
      return head + '<section class="panel"><div class="empty"><p class="empty-title">Stripe isn\'t connected here</p><p>' +
        esc(m.reason === 'no_key' ? 'STRIPE_SECRET_KEY isn\'t set for this site, so there is nothing to show. No figure is shown rather than a made-up one.' : 'Stripe did not answer' + (m.error ? ' (' + m.error + ')' : '') + '. No figure is shown rather than a stale one.') + '</p></div></section>';
    }
    var failed = m.failed.map(function (f) {
      return '<li class="item"><div class="item-main"><b>' + esc((f.business || 'Not matched to an account') + ': ' + money(f.amountCents)) + '</b><span class="item-meta">' + esc(plural(f.attempts, 'try', 'tries') + ' since ' + U.day(f.since) + (f.nextAttempt ? ' · Stripe tries again ' + U.day(f.nextAttempt) : ' · no further try scheduled')) + '</span></div><span class="item-side">' + tier('now') + '</span></li>';
    }).join('');
    var ren = m.renewals.map(function (r) {
      return '<li class="item"><div class="item-main"><b>' + esc((r.business || 'Not matched to an account') + ': ' + money(r.amountCents)) + '</b><span class="item-meta">' + esc((r.first ? 'First charge' : 'Renews') + ' ' + U.day(r.date) + (r.interval === 'year' ? ' · yearly' : ' · monthly')) + '</span></div></li>';
    }).join('');
    var mix = m.planMix.map(function (p) { return '<div><dt>' + esc(p.name) + '</dt><dd>' + p.count + ' <span class="muted">' + esc(money(p.mrrCents)) + '/mo' + (p.count !== p.paying ? ', ' + (p.count - p.paying) + ' not charged yet' : '') + '</span></dd></div>'; }).join('');
    return head +
      '<p class="source-line"><span class="tag">Source: Stripe</span> ' + esc('as of ' + U.when(m.asOf) + (m.livemode === false ? ' · test mode, not real money' : '') + (m.truncated ? ' · Stripe has more than 100 rows; these are the first 100' : '')) + '</p>' +
      '<section class="tiles" aria-label="Money">' +
        U.tile('Monthly recurring', money(m.mrrCents), null, { sub: plural(m.payingCount, 'plan') + ' being charged' }) +
        U.tile('Collected, last 30 days', money(m.collected30Cents), null, { sub: plural(m.collectedCount, 'payment') + (m.refunded30Cents ? ', after ' + money(m.refunded30Cents) + ' refunded' : '') }) +
        U.tile('Failed payments', String(m.failed.length), null, { sub: m.failed.length ? money(m.failed.reduce(function (s, f) { return s + f.amountCents; }, 0)) + ' unpaid' : 'None open' }) +
        U.tile('Not charged yet', String(m.trialing.count), null, { sub: m.trialing.count ? money(m.trialing.cents) + '/mo once their first charge runs' : 'No plan is waiting on a first charge' }) +
      '</section>' +
      '<div class="grid-main fl-two"><div class="col">' +
        U.panel({ id: 'flFailed', title: 'Failed payments', body: failed ? '<ul class="items">' + failed + '</ul>' : '<p class="muted">No open invoice has a failed try.</p>' }) +
        U.panel({ id: 'flRenew', title: 'Charges in the next 30 days', body: ren ? '<ul class="items compact">' + ren + '</ul>' : '<p class="muted">Nothing is due in the next 30 days.</p>' }) +
      '</div><div class="col">' +
        U.panel({ id: 'flMMix', title: 'Plan mix', sub: m.unmatched ? plural(m.unmatched, 'subscription') + ' in Stripe ' + (m.unmatched === 1 ? 'doesn\'t' : 'don\'t') + ' match an account.' : null, body: mix ? '<dl class="kv">' + mix + '</dl>' : '<p class="muted">Stripe has no active subscription.</p>' }) +
      '</div></div>';
  }

  /* ---------------- Board ---------------- */
  var STATUS = { open: ['Open', 'bad'], fix_claimed: ['Fix applied, not verified', 'pending'], verified: ['Verified', 'ok'] };
  function boardScreen(d) {
    var w = d.severityWords;
    var card = function (r) {
      var scan = r.source === 'scan', acts = '';
      if (r.status === 'open') acts += '<button type="button" class="btn btn-ghost btn-sm" data-fl-vuln="fix" data-id="' + esc(String(r.id)) + '">Fix applied</button>';
      if (scan) acts += '<button type="button" class="btn btn-ghost btn-sm" data-fl-vuln="rescan" data-id="' + esc(String(r.id)) + '" aria-label="Scan again: ' + esc(r.title || 'this item') + '">Scan again</button>';
      else acts += '<button type="button" class="btn btn-sm" data-fl-vuln="verify" data-id="' + esc(String(r.id)) + '" data-title="' + esc(r.title) + '">Verify the fix</button>';
      return '<li class="vuln vuln-' + esc(r.severity) + '"><div class="vuln-top"><span class="sev sev-' + esc(r.severity) + ' has"><b>' + esc(w[r.severity] || r.severity) + '</b></span>' + U.pill(STATUS[r.status][0], STATUS[r.status][1]) + '</div>' +
        '<h3>' + esc(r.title) + '</h3>' +
        '<dl><div><dt>What\'s exposed</dt><dd>' + esc(r.exposed || 'Not written down') + '</dd></div><div><dt>Proposed fix</dt><dd>' + esc(r.fix || 'Not written down') + '</dd></div>' +
        '<div><dt>Owner</dt><dd>' + esc(r.owner || 'Sunstead') + '</dd></div><div><dt>Last re-scanned</dt><dd>' + esc(scan ? (r.lastScannedAt ? U.when(r.lastScannedAt) + (r.lastResult ? ' (' + r.lastResult + ')' : '') : 'Not yet') : 'Filed by hand: no scan can check it') + '</dd></div></dl>' +
        '<div class="vuln-acts">' + acts + '<span class="muted small">' + esc(scan ? 'Closes only when a scan no longer finds it.' : 'Closes only when you write what you checked.') + '</span></div></li>';
    };
    var groups = d.severities.map(function (s) {
      var rows = d.open.filter(function (r) { return r.severity === s; });
      return rows.length ? '<h2 class="group-head">' + esc(w[s]) + '<span>' + rows.length + '</span></h2><ul class="vulns">' + rows.map(card).join('') + '</ul>' : '';
    }).join('');
    var closed = d.closed.map(function (r) { return '<li class="item"><div class="item-main"><b>' + esc(r.title) + '</b><span class="item-meta">' + esc('Verified ' + U.day(r.verifiedAt) + ' by ' + (r.verifiedBy === 'scan' ? 'a re-scan' : 'hand') + '. ' + (r.verifiedHow || '')) + '</span></div></li>'; }).join('');
    return U.head(null, 'Vulnerability board', 'What the weekly scan found on each site and on the platform, and anything filed by hand. There is no "done": an item leaves only when its fix is verified.', '<button type="button" class="btn btn-ghost btn-sm" data-fl-vuln="file">File one by hand</button>', 'fleetTitle') +
      (!d.table ? '<div class="notice warn"><b>The board\'s table isn\'t there yet.</b> Run supabase/migration-finish-dec13.sql (section 10) in Supabase. The scan runs weekly after that; press "Run now" on Pods → Security scan to fill it sooner.</div>'
        : groups || '<section class="panel"><div class="empty"><p class="empty-title">Nothing is open</p><p>The scan runs every Monday. Anything it finds appears here until a later scan no longer finds it.</p></div></section>') +
      (closed ? '<details class="panel fl-closed"><summary>Verified and closed (' + d.closed.length + ')</summary><ul class="items compact">' + closed + '</ul></details>' : '');
  }

  /* ---------------- show ---------------- */
  var SCREENS = {
    '': { read: 'overview', title: 'Fleet', draw: overview },
    clients: { read: 'clients', title: 'Clients', draw: clients, one: { read: 'client', draw: dossier } },
    pods: { read: 'pods', title: 'Pods', draw: podsList, one: { read: 'pod', draw: podPage } },
    activity: { read: 'river', title: 'Activity', draw: activity },
    money: { read: 'money', title: 'Money', draw: moneyScreen },
    board: { read: 'board', title: 'Vulnerability board', draw: boardScreen }
  };
  async function show(opts) {
    opts = opts || {};
    var r0 = route(), S = SCREENS[r0.tab] || SCREENS[''], tab = SCREENS[r0.tab] ? r0.tab : '';
    var one = r0.key && S.one ? S.one : null, seq = ++F.seq;
    if (!opts.quiet) loading(tab, S.title);
    var body = { read: (one || S).read };
    if (one) body.key = r0.key;
    if (body.read === 'river') { body.source = F.river.source || undefined; body.client = F.river.client || undefined; if (opts.older) body.before = F.river.older; }
    var r = await read(body);
    if (seq !== F.seq || window.SSShell.current() !== 'fleet') return;
    if (!r.ok) { frame(tab, U.head(null, S.title, null, null, 'fleetTitle') + (r.status === 404 && one ? '<div class="notice">That isn\'t on the roster any more. <a class="link" href="#/fleet/' + tab + '">Back to ' + esc(S.title) + '</a></div>' : failNote(r, S.title))); return; }
    frame(tab, (one || S).draw(r.data, !!opts.older));
    window.SSShell.setSub(one ? (r.data.client ? r.data.client.business : r.data.pod ? r.data.pod.name : null) : (tab ? S.title : null));
    if (tab === 'pods' && !one && window.SSAutopilot) window.SSAutopilot.show();
  }

  /* ---------------- actions: every one is an intent ---------------- */
  async function act(btn, fn, body, opts) {
    var r = await U.intent(btn, fn, body, opts);
    if (r.cancelled) return r;
    F.flash = say(r.ok ? { kind: 'ok', text: (r.data && r.data.message) || (opts && opts.done) || 'Done.' } : { kind: 'bad', text: (r.data && r.data.error) || 'Please try again.' });
    await show({ quiet: true });
    var line = $('flIntent'); if (line && line.scrollIntoView) line.scrollIntoView({ block: 'nearest' });
    return r;
  }
  function runSummary(r) {
    var x = r.data && r.data.result;
    if (!x) return 'The check ran.';
    if (x.drill) return 'Queue item ' + (x.queued ? 'raised' : 'NOT raised') + ', alert email ' + (x.emailed ? 'sent' : 'NOT sent') + '. ' + (x.summary || '');
    var lead = { ok: 'The check ran and passed. ', problem: 'The check ran and found a problem: ', failed: 'The check ran and broke: ', dark: 'The check ran, but it isn\'t connected: ', stopped: 'The check is stopped, so it did not run. ', skipped: 'The check ran; there was nothing to do. ' }[x.outcome] || 'The check ran. ';
    return lead + (x.summary || '');
  }
  function fileDialog() {
    SS.openDialog('<h2>File a vulnerability by hand</h2><form class="form dlg-form" id="vfForm" novalidate><div class="field"><label for="vfTitle">What it is</label><input id="vfTitle" maxlength="200" required></div>' +
      '<div class="field"><label for="vfSev">How serious</label><select id="vfSev"><option value="urgent">Urgent</option><option value="soon" selected>Fix soon</option><option value="small">Small, compounds</option><option value="minor">Minor</option></select></div>' +
      '<div class="field"><label for="vfExp">What\'s exposed</label><textarea id="vfExp" rows="2" maxlength="500"></textarea></div><div class="field"><label for="vfFix">Proposed fix</label><textarea id="vfFix" rows="2" maxlength="500"></textarea></div>' +
      '<div class="notice warn" id="vfMsg" role="alert" hidden></div><div class="actions"><button type="submit" class="btn btn-sm">File it</button><button type="button" class="btn btn-ghost btn-sm" data-no>Cancel</button></div></form>', function (dialog, close) {
      dialog.querySelector('#vfTitle').focus();
      dialog.querySelector('[data-no]').addEventListener('click', close);
      dialog.querySelector('#vfForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = dialog.querySelector('button[type="submit"]');
        var r = await U.intent(btn, 'fleet-admin', { action: 'vuln_file', title: dialog.querySelector('#vfTitle').value, severity: dialog.querySelector('#vfSev').value, exposed: dialog.querySelector('#vfExp').value, fix: dialog.querySelector('#vfFix').value });
        if (!r.ok) { U.showMsg(dialog.querySelector('#vfMsg'), (r.data && r.data.error) || 'That didn\'t save.', 'warn'); return; }
        close(); F.flash = say({ kind: 'ok', text: 'Filed. It stays open until you verify its fix.' }); show({ quiet: true });
      });
    });
  }
  function verifyDialog(id, title) {
    SS.openDialog('<h2>Verify the fix</h2><p class="dlg-lead">' + esc(title) + '</p><form class="form dlg-form" id="vvForm" novalidate><div class="field"><label for="vvHow">What you checked, and what you saw</label><textarea id="vvHow" rows="3" maxlength="500" required></textarea><span class="hint">This is what "verified" means here, and it is kept with the item.</span></div>' +
      '<div class="notice warn" id="vvMsg" role="alert" hidden></div><div class="actions"><button type="submit" class="btn btn-sm">Mark verified</button><button type="button" class="btn btn-ghost btn-sm" data-no>Cancel</button></div></form>', function (dialog, close) {
      dialog.querySelector('#vvHow').focus();
      dialog.querySelector('[data-no]').addEventListener('click', close);
      dialog.querySelector('#vvForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        var r = await U.intent(dialog.querySelector('button[type="submit"]'), 'fleet-admin', { action: 'vuln_verify', id: id, how: dialog.querySelector('#vvHow').value });
        if (!r.ok) { U.showMsg(dialog.querySelector('#vvMsg'), (r.data && r.data.error) || 'That didn\'t save.', 'warn'); return; }
        close(); F.flash = say({ kind: 'ok', text: 'Verified and closed, with what you checked on record.' }); show({ quiet: true });
      });
    });
  }

  document.addEventListener('click', async function (e) {
    if (!e.target.closest || !e.target.closest('#fleetRoot')) return;
    var b;
    if ((b = e.target.closest('[data-fl-refresh]'))) { U.busy(b, true, 'Refreshing…'); await show({ quiet: true }); return; }
    if ((b = e.target.closest('[data-fl-older]'))) { U.busy(b, true, 'Reading…'); await show({ quiet: true, older: true }); return; }
    if ((b = e.target.closest('[data-fl-source]'))) { F.river.source = b.getAttribute('data-fl-source'); await show({ quiet: true }); var nb = document.querySelector('[data-fl-source="' + F.river.source + '"]'); if (nb) nb.focus(); return; }
    // A new press: the last answer no longer describes what is on screen.
    if (e.target.closest('[data-fl-pause],[data-fl-stop],[data-fl-resume],[data-fl-run],[data-fl-drill],[data-fl-spam],[data-fl-review],[data-fl-vuln]')) F.flash = null;
    if ((b = e.target.closest('[data-fl-pause]')) && !b.disabled) {
      var what = b.getAttribute('data-fl-pause');
      if (what === 'pause' && !(await U.ask('Pause all sends?', 'Every email to clients and leads is held from now until the owner resumes: welcome and billing emails, reports, Autopilot replies and follow-ups. Lead alerts to clients, the checks and alerts to you keep going. Nothing is lost; held emails go out in order on resume.', 'Pause all sends', true))) return;
      var r = await U.intent(b, 'fleet-control', { action: what }, { title: 'Resume sends?', yes: 'Yes, resume and send' });
      if (r.cancelled) return;
      F.flash = say(r.ok ? { kind: 'ok', text: what === 'pause' ? 'Fleet Pause is on. Emails to clients and leads are held until the owner resumes.' : 'Sends resumed' + (r.data.flushed && r.data.flushed.sent ? ': ' + plural(r.data.flushed.sent, 'held email') + ' sent.' : '.') } : { kind: 'bad', text: (r.data && r.data.error) || 'Please try again.' });
      await show({ quiet: true }); var again = document.querySelector('[data-fl-pause]'); if (again) again.focus(); return;
    }
    if ((b = e.target.closest('[data-fl-stop]'))) { await act(b, 'fleet-admin', { action: 'pod_stop', pod: b.getAttribute('data-fl-stop'), scope: b.getAttribute('data-scope') }); return; }
    if ((b = e.target.closest('[data-fl-resume]'))) { await act(b, 'fleet-admin', { action: 'pod_resume', pod: b.getAttribute('data-fl-resume'), scope: b.getAttribute('data-scope') }); return; }
    if ((b = e.target.closest('[data-fl-run]'))) {
      var r1 = await U.intent(b, 'fleet-admin', { action: 'pod_run', pod: b.getAttribute('data-fl-run'), client: b.getAttribute('data-client'), full: b.hasAttribute('data-full') });
      F.flash = say(r1.ok ? { kind: 'ok', text: runSummary(r1) } : { kind: 'bad', text: (r1.data && r1.data.error) || 'Please try again.' });
      await show({ quiet: true }); return;
    }
    if ((b = e.target.closest('[data-fl-drill]'))) {
      var who = b.getAttribute('data-name');
      var yes = await U.ask('Run a drill?', 'This makes up a failure of this check for ' + who + '. It puts one item marked [Drill] in your exception queue and sends one email marked [Drill] to the studio inbox. The check itself is not run and nothing about ' + who + ' is touched. Close the queue item afterwards.', 'Run the drill', true);
      if (!yes) return;
      var r2 = await U.intent(b, 'fleet-admin', { action: 'pod_run', pod: b.getAttribute('data-fl-drill'), client: b.getAttribute('data-client'), drill: true });
      F.flash = say(r2.ok ? { kind: 'ok', text: 'Drill ran. ' + runSummary(r2) } : { kind: 'bad', text: (r2.data && r2.data.error) || 'Please try again.' });
      await show({ quiet: true }); U.refresh(); return;
    }
    if ((b = e.target.closest('[data-fl-spam]'))) {
      var rescue = b.getAttribute('data-fl-spam') === 'rescue';
      await act(b, 'fleet-admin', { action: rescue ? 'spam_rescue' : 'spam_keep', id: b.getAttribute('data-id') }, { title: 'Send it on?', yes: 'Yes, count it and send it' }); return;
    }
    if ((b = e.target.closest('[data-fl-review]'))) {
      var id = b.getAttribute('data-id'), approve = b.getAttribute('data-fl-review') === 'approve', ta = $('rv' + id);
      await act(b, 'fleet-admin', { action: 'review_decide', id: id, decision: approve ? 'approve' : 'skip', text: ta ? ta.value : undefined }, { title: 'Post this reply on Google?', yes: 'Yes, post it' }); return;
    }
    if ((b = e.target.closest('[data-fl-vuln]'))) {
      var k = b.getAttribute('data-fl-vuln'), vid = b.getAttribute('data-id');
      if (k === 'file') { fileDialog(); return; }
      if (k === 'verify') { verifyDialog(vid, b.getAttribute('data-title')); return; }
      await act(b, 'fleet-admin', { action: k === 'fix' ? 'vuln_fix' : 'vuln_rescan', id: vid }); return;
    }
  });
  document.addEventListener('change', function (e) { if (e.target && e.target.id === 'flClient') { F.river.client = e.target.value; show({ quiet: true }).then(function () { var s = $('flClient'); if (s) s.focus(); }); } });

  window.SSViews = window.SSViews || {};
  window.SSViews.fleet = { show: function () { return show(); } };
})();
