/* Owner view: Fleet → Autopilot. One section under the Fleet view (its own root, so Fleet's live refresh
   never wipes a running test). It shows what the autopilot-admin function reports and nothing else:
   whether Autopilot is switched on for this site, who has it, the stop switch, the activation test and
   what was sent. Stop is one press for any admin; only the owner resumes. Switching Autopilot ON for a
   business is not here on purpose: that stays a code row and the owner's say-so. */
(function () {
  'use strict';
  var SS = window.SS, U = window.SSA, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var P = { loaded: false, error: null, s: null, pre: null, test: null, running: false, stageNow: null, testError: null };
  var KIND = { instant: 'Instant reply', day2: 'Day 2 follow-up', day7: 'Day 7 follow-up', review: 'Review request' };
  var SENT = { sent: ['Sent', 'ok'], held: ['Held', 'pending'], failed: ['Failed', 'bad'], unknown: ['Not confirmed', 'bad'], sending: ['Sending', 'pending'] };
  var RUN = { ok: ['Ran', 'ok'], problem: ['Problem', 'bad'], failed: ['Failed', 'bad'], stopped: ['Stopped', 'pending'], skipped: ['Skipped', 'none'], dark: ['Off', 'none'], running: ['Running', 'pending'] };
  var LATE = 'A follow-up that ends up more than 3 days late is skipped, never sent late (the instant reply: more than 1 day).';

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function mark(ok) { return '<span class="ck-mark" aria-hidden="true">' + (ok ? U.ic('check') : '!') + '</span>'; }

  // One sentence and one pill for the whole of Autopilot, worst news first.
  function standing(s) {
    var env = s.environment, real = s.businesses.filter(function (b) { return !b.test; });
    if (!s.tables.autopilot || !s.tables.switches || !s.tables.runs) {
      return { pill: ['Not set up', 'none'], line: 'Autopilot\'s tables aren\'t on this database yet, so nothing can send.', fix: 'Run supabase/migration-autopilot-dec6.sql and supabase/migration-finish-dec13.sql in Supabase, then refresh.' };
    }
    if (!env.flag) return { pill: ['Off', 'none'], line: 'Autopilot is switched off for this site. No lead gets an Autopilot email.', fix: 'To switch it on, set AUTOPILOT_ENABLED to on (and AUTOPILOT_LINK_SECRET) in Netlify and redeploy.' };
    if (!env.linkSecret) return { pill: ['Not ready', 'pending'], line: 'Autopilot is switched on, but the link secret is missing, so nothing sends.', fix: 'Set AUTOPILOT_LINK_SECRET in Netlify and redeploy.' };
    if (!s.stop.readable) return { pill: ['Stopped', 'inactive'], stopped: true, line: 'The stop switch can\'t be read, so Autopilot is sending nothing. It never guesses.', fix: 'Refresh in a minute. If it stays like this, check Supabase.' };
    if (s.stop.all) {
      return { pill: ['Stopped', 'inactive'], stopped: true, all: true, line: 'Stopped ' + U.ago(s.stop.all.at) + (s.stop.all.by ? ' by ' + s.stop.all.by : '') + '. No lead gets an Autopilot email from any business.' + (s.stop.all.reason ? ' Reason: ' + s.stop.all.reason : '') };
    }
    if (!s.businesses.length) return { pill: ['On, nobody has it', 'none'], line: 'Autopilot is switched on, but no business has it.' };
    if (!real.length) return { pill: ['Test business only', 'comp'], line: 'On for the test business only. No client has Autopilot.' };
    if (!s.sellable) return { pill: ['Held', 'pending'], line: plural(real.length, 'client has', 'clients have') + ' Autopilot, but their emails are held until the activation test passes on this site.' };
    return { pill: ['Running', 'active'], line: 'Sending for ' + plural(real.length, 'client', 'clients') + '. Follow-ups are checked every 15 minutes.' };
  }

  function controlCard(s) {
    var st = standing(s), ready = s.tables.switches && s.stop.readable;
    // The red button is for when something is sending. When nothing can send, Stop is still there, quietly.
    var sending = ['Running', 'Held', 'Test business only'].indexOf(st.pill[0]) !== -1;
    var btn = '';
    if (ready) {
      btn = s.stop.all
        ? (s.canResume ? '<button type="button" class="btn" data-ap="resume" data-scope="all">Resume Autopilot</button>' : '<button type="button" class="btn btn-ghost" disabled>Only the owner can resume</button>')
        : '<button type="button" class="btn ' + (sending ? 'btn-danger' : 'btn-ghost') + '" data-ap="stop" data-scope="all">Stop Autopilot for everyone</button>';
    }
    return '<section class="card fleet-controls' + (st.stopped ? ' is-paused' : '') + '" aria-labelledby="apTitle">' +
      U.cardHead('Autopilot', 'Autopilot', null, U.pill(st.pill[0], st.pill[1]), 'apTitle') +
      '<div class="ap-top"><div>' +
      '<p class="fleet-line" role="status">' + esc(st.line) + '</p>' +
      (st.fix ? '<p class="small muted">' + esc(st.fix) + '</p>' : '') +
      '<p class="small muted">Autopilot emails a lead an instant reply, a follow-up on day 2 and day 7, and a review request when a job is marked done. Email only. Stop holds all of those from the next send on, with no deploy; lead alerts to the business owner keep going. ' + esc(LATE) + '</p>' +
      (btn ? '<div class="actions" style="margin-top:0.875rem">' + btn + '</div>' : '') +
      (btn && !sending && !s.stop.all ? '<p class="small muted">Nothing is sending right now. Stopping it here also keeps it stopped if Autopilot is switched on later.</p>' : '') +
      '<p class="notice warn" id="apErr" hidden></p></div>' + who(s) + '</div></section>';
  }

  function who(s) {
    var canSwitch = s.tables.switches && s.stop.readable;
    var dark = !s.environment.on || !s.tables.autopilot || !s.tables.switches;   // nothing can send at all
    var rows = s.businesses.map(function (b) {
      var off = b.stopped || !!s.stop.all || !s.stop.readable;
      var right = dark ? U.pill('Off', 'none')
        : U.pill(off ? 'Stopped' : (b.test || s.sellable ? 'On' : 'Held'), off ? 'inactive' : (b.test || s.sellable ? 'active' : 'pending'));
      var act = '';
      if (canSwitch && !s.stop.all) {
        act = b.stopped
          ? (s.canResume ? '<button type="button" class="btn btn-ghost btn-sm" data-ap="resume" data-scope="' + esc(b.key) + '" data-name="' + esc(b.business) + '" aria-label="Resume: ' + esc(b.business) + '">Resume</button>' : '')
          : '<button type="button" class="btn btn-ghost btn-sm" data-ap="stop" data-scope="' + esc(b.key) + '" data-name="' + esc(b.business) + '" aria-label="Stop: ' + esc(b.business) + '">Stop</button>';
      }
      var meta = [b.test ? 'Test business: every email goes to the studio inbox' : 'Client', b.reviewLink ? 'Review link saved' : 'No review link: review requests can\'t send'].join(' · ');
      return U.row({ name: b.business, meta: meta, right: right + act });
    });
    return '<div class="ap-who"><h3 class="ap-h">Who has it</h3>' +
      U.list(rows, ['No business has Autopilot', 'Nothing sends until one does.']) +
      '<p class="small muted">A business gets Autopilot only by a row in the code and the owner\'s say-so. It can\'t be switched on from here.</p></div>';
  }

  // The checks, failures first and open; the passes folded away.
  function checksHtml(steps) {
    if (!steps || !steps.length) return '';
    var item = function (c) {
      return '<li class="' + (c.ok ? 'ck-done' : 'ck-missing') + '">' + mark(c.ok) + '<span><b>' + esc(c.name) + '</b>' + (c.got ? '<span class="ck-detail">' + esc(c.got) + '</span>' : '') + '</span></li>';
    };
    var bad = steps.filter(function (c) { return !c.ok; }), good = steps.filter(function (c) { return c.ok; });
    return (bad.length ? '<h3 class="ap-h">' + esc(plural(bad.length, 'check', 'checks')) + ' did not pass</h3><ul class="checklist">' + bad.map(item).join('') + '</ul>' : '') +
      (good.length ? '<details class="ap-more"><summary>' + esc(bad.length ? plural(good.length, 'check', 'checks') + ' passed' : 'All ' + good.length + ' checks') + '</summary><ul class="checklist">' + good.map(item).join('') + '</ul></details>' : '');
  }
  function mailHtml(mail) {
    if (!mail || !mail.length) return '';
    return '<details class="ap-more"><summary>' + esc('The ' + plural(mail.length, 'email', 'emails') + ' it sent') + '</summary><ol class="ap-mail">' + mail.map(function (m) {
      return '<li><b>' + esc(m.subject || '(no subject)') + '</b><span class="ck-detail">' + esc('To ' + m.to + ' · from ' + m.from + ' · ' + m.result) + '</span></li>';
    }).join('') + '</ol></details>';
  }
  function readyHtml(pre) {
    if (!pre || !pre.checks || !pre.checks.length) return '';
    var blocking = pre.checks.filter(function (c) { return !c.ok && c.blocking !== false; });
    var item = function (c) {
      var note = !c.ok && c.blocking === false;
      return '<li class="' + (c.ok ? 'ck-done' : note ? 'ck-note' : 'ck-missing') + '">' + (note ? '<span class="ck-mark" aria-hidden="true">i</span>' : mark(c.ok)) + '<span><b>' + esc(c.name) + (note ? ' <span class="muted">(a note, not a blocker)</span>' : '') + '</b>' + (c.detail ? '<span class="ck-detail">' + esc(c.detail) + '</span>' : '') + '</span></li>';
    };
    var open = pre.checks.filter(function (c) { return !c.ok; }), fine = pre.checks.filter(function (c) { return c.ok; });
    return '<h3 class="ap-h">' + esc(blocking.length ? 'Before it can run: ' + plural(blocking.length, 'thing', 'things') + ' to fix' : 'Ready to run') + '</h3>' +
      (open.length ? '<ul class="checklist">' + open.map(item).join('') + '</ul>' : '') +
      (fine.length ? '<details class="ap-more"><summary>' + esc(plural(fine.length, 'readiness check', 'readiness checks') + ' fine') + '</summary><ul class="checklist">' + fine.map(item).join('') + '</ul></details>' : '');
  }
  function stagesHtml(t, s) {
    var list = (t && t.stages) || (s.stages || []).map(function (x) { return { name: x.name, title: x.title, done: false }; });
    var failed = {};
    ((t && t.steps) || []).forEach(function (c) { if (!c.ok) failed[c.stage] = (failed[c.stage] || 0) + 1; });
    return '<ol class="ap-stages" aria-label="The test\'s five stages">' + list.map(function (g, i) {
      var now = P.running && !g.done && (P.stageNow === i), bad = g.done && failed[g.name];
      return '<li class="' + (bad ? 'is-bad' : g.done ? 'is-done' : now ? 'is-now' : '') + '"><span class="ap-n" aria-hidden="true">' + (bad ? '!' : g.done ? U.ic('check') : (i + 1)) + '</span><span>' + esc(g.title) +
        (bad ? '<span class="ck-detail">' + esc(plural(failed[g.name], 'check', 'checks') + ' did not pass') + '</span>' : now ? '<span class="ck-detail">Running…</span>' : '') + '</span></li>';
    }).join('') + '</ol>';
  }

  function testCard(s) {
    var t = P.test || s.activation, pre = P.pre;
    var blocked = pre && pre.checks && pre.checks.some(function (c) { return !c.ok && c.blocking !== false; });
    var verdict;
    if (P.running) verdict = '<p class="notice" role="status">The test is running. Keep this page open: it takes about a minute.</p>';
    else if (P.testError) verdict = '<p class="notice warn" role="alert">' + esc(P.testError) + '</p>';
    else if (t && t.finished && t.ok) verdict = '<p class="notice ok" role="status"><b>Passed ' + esc(U.when(t.finishedAt || t.startedAt)) + '.</b> ' + esc(String(t.summary || '').replace(/^Passed: /, '') + '.') + '</p>';
    else if (t && t.finished) verdict = '<p class="notice warn" role="status"><b>Did not pass ' + esc(U.when(t.finishedAt || t.startedAt)) + '.</b> ' + esc(t.passed + ' of ' + t.total + ' checks passed. Autopilot is not sellable until a run passes.') + '</p>';
    else if (t) verdict = '<p class="notice warn" role="status"><b>The last test never finished</b> (started ' + esc(U.when(t.startedAt)) + '). An unfinished test counts as not passed. Run it again.</p>';
    else verdict = '<p class="notice" role="status"><b>Not sellable yet.</b> The activation test has not been run on this site.</p>';

    var hosts = t && t.hosts && t.hosts.length ? '<p class="small muted ap-hosts">Outside services it called: ' + esc(t.hosts.map(function (h) { return h.what + ' ' + h.calls + '×'; }).join(', ')) + '.</p>' : '';
    var by = t && t.by && !P.running ? '<p class="small muted">Last run by ' + esc(t.by) + '.</p>' : '';
    var btn = '<button type="button" class="btn" data-ap="test"' + (P.running || blocked ? ' disabled' : '') + '>' + (t ? 'Run the activation test again' : 'Run the activation test') + '</button>' +
      '<button type="button" class="btn btn-ghost" data-ap="check"' + (P.running ? ' disabled' : '') + '>Check readiness</button>';
    return '<section class="card" aria-labelledby="apTestTitle">' +
      U.cardHead('Autopilot', 'Activation test', null, U.pill(s.sellable ? 'Passed' : 'Not passed', s.sellable ? 'active' : 'pending'), 'apTestTitle') +
      '<p class="panel-sub ap-sub">Made-up leads go through the whole thing on the test business: the instant reply, day 2, day 7, WON, LOST and JOB DONE, the review request, a lead stopping follow-ups, the stop switch and a made-up failure. Autopilot is not sellable until the latest run has passed on this site.</p>' +
      verdict + (P.running || t ? stagesHtml(t, s) : '') +
      (t ? checksHtml(t.steps) + mailHtml(t.mail) + hosts + by : '') +
      (P.running ? '' : readyHtml(pre)) +
      '<div class="actions" style="margin-top:1rem">' + btn + '</div></section>';
  }

  function recentCard(s) {
    // No tables means no numbers: say so, never show a zero nobody counted.
    if (!s.tables.autopilot) {
      return '<section class="card ap-sends" aria-labelledby="apRecTitle">' + U.cardHead('Autopilot', 'What it sent', null, null, 'apRecTitle') +
        U.emptyState('No numbers yet', 'Autopilot\'s tables aren\'t on this database, so there is nothing to count.') + '</section>';
    }
    var c = s.last30, dl = [['Sent', c.sent], ['Held', c.held], ['Failed', c.failed], ['Not confirmed', c.unknown], ['Waiting to send', s.waiting]];
    var sends = s.recent.map(function (m) {
      var st = SENT[m.status] || [m.status, 'none'];
      return U.row({ name: KIND[m.kind] || m.kind, avatar: m.business, meta: [m.business, U.when(m.at), m.attempts > 1 ? m.attempts + ' tries' : '', m.error].filter(Boolean).join(' · '), right: U.pill(st[0], st[1]) });
    });
    var runs = s.runs.map(function (r) {
      var st = RUN[r.outcome] || [r.outcome, 'none'];
      return '<li><span class="ap-when">' + esc(U.when(r.at)) + '</span><span>' + esc(r.summary || '') + '</span>' + U.pill(st[0], st[1]) + '</li>';
    });
    // The activation test leaves one made-up failure behind on purpose. That is not an alarm.
    var testNames = s.businesses.filter(function (b) { return b.test; }).map(function (b) { return '(' + b.business + ')'; });
    var fromTest = s.problems.length > 0 && s.problems.every(function (p) { return testNames.some(function (n) { return String(p.title || '').indexOf(n) !== -1; }); });
    var problems = s.problems.length
      ? '<p class="notice' + (fromTest ? '' : ' warn') + '">' + esc(fromTest ? plural(s.problems.length, 'made-up failure from the activation test is', 'made-up failures from the activation test are') : plural(s.problems.length, 'Autopilot problem is', 'Autopilot problems are')) + ' waiting in <a href="#/exceptions">Exceptions</a>: ' + esc(s.problems.slice(0, 3).map(function (p) { return p.title; }).join('; ')) + (s.problems.length > 3 ? '…' : '') + '</p>'
      : '';
    return '<section class="card ap-sends" aria-labelledby="apRecTitle">' + U.cardHead('Autopilot', 'What it sent', 'The last 30 days. "Not confirmed" is a send that was cut off part-way: it is never re-sent by a machine.', null, 'apRecTitle') +
      problems +
      '<dl class="fleet-dl ap-dl">' + dl.map(function (d) { return '<div><dt>' + esc(d[0]) + '</dt><dd>' + esc(d[1]) + '</dd></div>'; }).join('') + '</dl>' +
      U.list(sends, ['Nothing sent yet', 'Each instant reply, follow-up and review request shows here.']) +
      (runs.length ? '<details class="ap-more"><summary>' + esc('The last ' + plural(runs.length, 'run', 'runs') + ' that did something') + '</summary><ul class="ap-runs">' + runs.join('') + '</ul></details>' : '') +
      '</section>';
  }

  function render() {
    var root = $('autopilotRoot'); if (!root) return;
    if (!P.loaded) { root.innerHTML = '<div class="card"><p class="muted">Loading Autopilot…</p></div>'; return; }
    if (P.error) {
      root.innerHTML = '<div class="card">' + U.emptyState('Autopilot couldn\'t be loaded', P.error) + '<div class="actions" style="justify-content:center"><button type="button" class="btn btn-ghost btn-sm" data-ap="reload">Try again</button></div></div>';
      return;
    }
    var s = P.s;
    root.innerHTML = controlCard(s) + testCard(s) + recentCard(s);
  }

  async function load() {
    var r = await SS.api('autopilot-admin', { action: 'status' });
    if (!r.ok || !r.data || !r.data.ok) { P.error = (r.data && r.data.error) || 'Please refresh and try again.'; P.loaded = true; return; }
    P.s = r.data; P.error = null; P.loaded = true;
  }
  async function check() {
    var r = await SS.api('autopilot-admin', { action: 'test_check' });
    if (r.ok && r.data && r.data.preflight) P.pre = r.data.preflight;
  }
  async function show() {
    if (P.running) { render(); return; }
    render();
    await Promise.all([load(), check()]);
    if (window.SSShell.current() === 'fleet') render();
  }

  function fail(text) { var el = $('apErr'); if (el) { U.showMsg(el, text, 'warn'); el.scrollIntoView({ block: 'nearest' }); } else U.toast(text); }

  async function flip(btn) {
    var what = btn.getAttribute('data-ap'), scope = btn.getAttribute('data-scope') || 'all', name = btn.getAttribute('data-name');
    var who = scope === 'all' ? 'everyone' : name;
    var yes = what === 'stop'
      ? await U.ask('Stop Autopilot for ' + who + '?',
        'From the next send on, ' + (scope === 'all' ? 'no lead of any business' : 'no lead of ' + name) + ' gets an instant reply, a follow-up or a review request. Lead alerts to the business owner keep going. Follow-ups that come due while it is stopped wait. ' + LATE + ' Any admin can stop; only the owner can resume.',
        'Stop Autopilot', true)
      : await U.ask('Resume Autopilot for ' + who + '?',
        'Emails start again at the next check, within 15 minutes. Follow-ups that came due while it was stopped go out then. ' + LATE,
        'Resume Autopilot', true);
    if (!yes) return;
    U.busy(btn, true, what === 'stop' ? 'Stopping…' : 'Resuming…');
    var r = await SS.api('autopilot-admin', { action: what, scope: scope });
    if (!r.ok || !r.data || !r.data.ok) { U.busy(btn, false); fail((r.data && r.data.error) || 'That didn\'t go through. Please try again.'); return; }
    P.s = r.data;
    await check();
    render();
    U.toast(what === 'stop' ? 'Autopilot stopped for ' + who + '.' : 'Autopilot resumed for ' + who + '.');
    var again = document.querySelector('[data-ap="' + (what === 'stop' ? 'resume' : 'stop') + '"][data-scope="' + scope + '"]'); if (again) again.focus();
  }

  // The test takes about a minute and has to stay open: leaving the page asks first.
  window.addEventListener('beforeunload', function (e) { if (P.running) { e.preventDefault(); e.returnValue = ''; } });

  async function runTest() {
    var yes = await U.ask('Run the activation test?',
      'It sends 8 emails, all to the studio inbox, for the test business only. No client and no real lead is emailed. As part of the check it stops and resumes Autopilot for the test business, and it leaves one made-up failure in Exceptions on purpose, so you can see the alert arrive. It takes about a minute: keep this page open.',
      'Run the test', true);
    if (!yes) return;
    P.running = true; P.testError = null; P.test = null; P.stageNow = 0;
    render();
    var r = await SS.api('autopilot-admin', { action: 'test_start' });
    if (r.status === 409 && r.data && r.data.code === 'not_ready') {
      P.running = false; P.pre = r.data.preflight; P.testError = 'The test can\'t run yet. Fix what\'s listed under "Before it can run", then press Check readiness.';
      P.test = P.s.activation; render(); return;
    }
    while (r.ok && r.data && r.data.test && r.data.test.ran && !r.data.test.finished) {
      P.test = r.data.test; P.stageNow = P.test.stage; render();
      r = await SS.api('autopilot-admin', { action: 'test_next', run: P.test.run });
    }
    P.running = false;
    if (r.ok && r.data && r.data.test && r.data.test.finished) P.test = r.data.test;
    else P.testError = 'The test stopped part-way' + (P.test ? ' (stage ' + (P.test.stage + 1) + ' of ' + P.test.stages.length + ' didn\'t answer)' : '') + '. An unfinished test counts as not passed. Check that Autopilot isn\'t left stopped for the test business, then run it again.';
    await Promise.all([load(), check()]);
    render();
    var card = $('apTestTitle'); if (card) card.scrollIntoView({ block: 'start', behavior: (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth') });
    U.toast(P.test && P.test.finished && P.test.ok ? 'The activation test passed.' : 'The activation test did not pass.');
  }

  async function act(btn) {
    var what = btn.getAttribute('data-ap');
    if (what === 'stop' || what === 'resume') return flip(btn);
    if (what === 'test') return runTest();
    if (what === 'check') { U.busy(btn, true, 'Checking…'); await Promise.all([load(), check()]); render(); var again = document.querySelector('[data-ap="check"]'); if (again) again.focus(); return; }
    if (what === 'reload') { P.loaded = false; return show(); }
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-ap]'); if (b && !b.disabled) act(b); });

  window.SSAutopilot = { show: show };
})();
