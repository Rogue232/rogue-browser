/* Owner view -> Security. One page for sign-in safety and agreements:
   - Your sign-in: two-step on or off, backup codes, password, sign-in email (the same panel clients use).
   - The admin requirement: owner accounts must use two-step sign-in. It can only be turned on once your
     own two-step is on, this session signed in with the code, and backup codes are saved.
   - Sign-in pauses running now, each with Clear (written to the audit log).
   - Clients who haven't accepted the current Terms and Privacy Policy, and when their portal blocks.
   - The terms change notice: who is waiting, the draft word for word, and Send (asks first).
   - Legal documents: every published version with its fingerprint.
   - Accounts scheduled for deletion, with their dates.
   - New accounts to check: ones that appeared without a payment or an invite and don't look real.
   - Blocked connections: the block list, with a form to add one and Lift on each.
   - Limits: how often each email-sending action may run, and the limits hit in the last 24 hours.
   Reads come from admin-console (security) and account-security; every change goes through admin-account. */
(function () {
  'use strict';
  var SS = window.SS, esc = SS.esc, U = window.SSA, T = window.SSTrust;
  var $ = function (id) { return document.getElementById(id); };
  var mine = null;

  function sec() { return (U.state.console && U.state.console.security) || null; }
  function docs(p) {
    var t = p.state.docs.indexOf('terms') !== -1, pv = p.state.docs.indexOf('privacy') !== -1;
    return t && pv ? 'Terms and Privacy Policy' : t ? 'Terms' : 'Privacy Policy';
  }

  // Every published version of the legal documents, with the fingerprint a client's agreement stores.
  function documentsPanel(s) {
    var NAMES = { terms: 'Terms of Service', privacy: 'Privacy Policy', cancellation: 'Cancellation page' };
    var rows = (s.documents || []).slice().sort(function (a, b) { return a.document.localeCompare(b.document) || b.version.localeCompare(a.version); }).map(function (v) {
      return '<li class="item"><div class="item-main"><b>' + esc(NAMES[v.document] || v.document) + ', ' + esc(U.day(v.version + 'T12:00:00Z')) + '</b>' +
        '<span class="item-meta"><a class="link" href="' + esc(v.path) + '" target="_blank" rel="noopener">' + esc(v.path) + '</a></span>' +
        '<span class="item-meta hash" title="SHA-256 of this version\'s text">' + esc(v.sha256) + '</span></div>' +
        '<span class="item-side">' + U.pill(v.current ? 'Current' : 'Earlier', v.current ? 'ok' : 'none') + '</span></li>';
    });
    return U.panel({ id: 'docsPanel', title: 'Legal documents', sub: 'A lawyer has not reviewed these. Each version is published once; an agreement stores the version and its fingerprint.',
      body: '<ul class="items compact">' + rows.join('') + '</ul>' });
  }

  // The 30-day notice of new terms. Nothing sends until the owner reads the draft and presses Send.
  function noticePanel(s) {
    var n = s.notice;
    if (!n) return '';
    if (!n.available) return U.panel({ id: 'noticePanel', title: 'Terms change notice', body: '<p class="notice small">The record of who was sent the notice starts once <code>supabase/migration-legal-dec17.sql</code> has run. Until then nothing can be sent, and no client is held to the new terms.</p>' });
    var sent = n.sent.map(function (x) {
      return '<li class="item"><div class="item-main"><b>' + esc(x.business) + '</b><span class="item-meta">' + esc(x.email) + '</span><span class="item-meta">Sent ' + esc(U.day(x.sent_at)) + '. The new terms apply to them on ' + esc(U.day(x.effective_on + 'T12:00:00Z')) + '.</span></div><span class="item-side">' + U.pill('Sent', 'ok') + '</span></li>';
    });
    var wait = n.waiting.map(function (x) {
      return '<li class="item"><div class="item-main"><b>' + esc(x.business) + '</b><span class="item-meta">' + esc(x.email) + (x.comp ? ' · complimentary' : '') + '</span></div><span class="item-side">' + U.pill('Not sent', 'pending') + '</span></li>';
    });
    return U.panel({ id: 'noticePanel', title: 'Terms change notice', sub: 'The email that gives clients 30 days before the ' + U.day(n.version + 'T12:00:00Z') + ' terms apply to them. A draft until you send it.',
      body: (wait.length ? '<h3 class="group-head">Waiting<span>' + wait.length + '</span></h3><ul class="items compact">' + wait.join('') + '</ul>' +
          '<p class="small muted">Sent today, the new terms would apply to them on ' + esc(U.day(n.effectiveIfSentToday + 'T12:00:00Z')) + '.</p>' +
          '<div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-notice="draft">Read the draft</button><button type="button" class="btn btn-sm" data-notice="send">Send the notice</button></div>'
        : U.emptyState('Nobody is waiting', sent.length ? 'Every client with an active plan has been sent this notice.' : 'There are no clients with an active plan.')) +
        (sent.length ? '<h3 class="group-head">Sent<span>' + sent.length + '</span></h3><ul class="items compact">' + sent.join('') + '</ul>' : '') });
  }

  async function noticeDraft(btn) {
    U.busy(btn, true, 'Loading…');
    var r = await SS.api('admin-client', { action: 'legal_notice_draft' });
    U.busy(btn, false);
    if (!r.ok) { fail(r, 'The draft didn\'t load. Try again in a moment.'); return; }
    var list = r.data.notice.emails || [];
    if (!list.length) { U.toast('Nobody is waiting for this notice.', 'ok'); return; }
    var body = list.map(function (e) {
      return '<details class="draft-mail"' + (e === list[0] ? ' open' : '') + '><summary>' + esc(e.business) + ' <span class="muted">' + esc(e.to) + '</span></summary>' +
        (e.ok ? '<p class="small"><b>Subject:</b> ' + esc(e.subject) + '</p><pre class="mail-text">' + esc(e.text) + '</pre>'
          : '<p class="notice warn small">This one can\'t be sent yet. Missing: ' + esc(e.missing.join(', ').replace(/_/g, ' ')) + '.</p>') + '</details>';
    }).join('');
    SS.openDialog('<h2>Terms change notice: draft</h2><p class="small muted" style="margin-right:2.75rem">Not sent. This is exactly what each client would get.</p>' + body +
      '<div class="actions" style="margin-top:1.125rem"><button type="button" class="btn btn-ghost btn-sm" data-close>Close</button></div>', function (dialog, close) {
      dialog.querySelector('[data-close]').addEventListener('click', close);
    });
  }
  async function noticeSend(btn) {
    var r = await U.intent(btn, 'admin-client', { action: 'legal_notice_send' }, { title: 'Send the terms change notice?', yes: 'Send it' });
    if (r.cancelled) return;
    if (!r.ok) { fail(r, 'Nothing was sent. Try again in a moment.'); return; }
    var o = r.data.result;
    U.toast(o.sent + (o.sent === 1 ? ' notice sent.' : ' notices sent.') + (o.held ? ' ' + o.held + ' held: see Emails on their page.' : '') + (o.failed ? ' ' + o.failed + ' failed.' : ''), o.failed || o.held ? 'warn' : 'ok');
    U.refresh();
  }

  function requirementPanel(s) {
    var r = s.requirement, me = r.me;
    var why = !me.enrolled ? 'Set up two-step sign-in for your own account first (above).'
      : me.aal !== 'aal2' ? 'Sign out and back in with your code, then come back here.'
      : me.backup_left < 1 ? 'Make new backup codes and save them first.' : '';
    var body = r.on
      ? '<p class="req-state"><span class="dot up" aria-hidden="true"></span>On. The owner view and every client\'s data need the code.</p>' +
        '<div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-req="off">Stop requiring it</button></div>'
      : '<p class="req-state"><span class="dot" aria-hidden="true"></span>Off. Owner accounts can sign in with a password alone.</p>' +
        (why ? '<p class="small muted">' + esc(why) + '</p>' : '<p class="small muted">Your two-step sign-in is on, this session used the code, and you have ' + me.backup_left + ' backup ' + (me.backup_left === 1 ? 'code' : 'codes') + ' left.</p>') +
        '<div class="actions"><button type="button" class="btn btn-sm" data-req="on"' + (r.canTurnOn ? '' : ' disabled') + '>Require two-step sign-in</button></div>';
    return U.panel({ id: 'reqPanel', title: 'Two-step sign-in for owner accounts', sub: 'When this is on, an owner account can\'t open the owner view or any client\'s data without the code.', body: body });
  }

  function locksPanel(s) {
    var rows = s.locks.map(function (l) {
      return '<li class="item"><div class="item-main"><b>' + esc(l.who) + '</b><span class="item-meta">' + esc((l.kind === 'ip' ? 'Connection' : 'Account') + ' paused until ' + U.when(l.until) + (l.level > 1 ? ' · pause ' + l.level + ' today' : '')) + '</span></div>' +
        '<span class="item-side"><button type="button" class="btn btn-ghost btn-sm" data-unlock="' + esc(l.key) + '">Clear</button></span></li>';
    });
    return U.panel({ id: 'lockPanel', title: 'Sign-in pauses', sub: 'Five wrong passwords or codes pause an account for 15 minutes, then 1 hour, then 4 hours in a day. The owner is emailed.',
      body: rows.length ? '<ul class="items compact">' + rows.join('') + '</ul>' : U.emptyState('Nothing is paused', 'A paused account or connection shows up here, with a button to clear it.') });
  }

  function legalPanel(s) {
    var list = s.legal || [];
    var t = U.day(s.current.terms), pv = U.day(s.current.privacy);
    var cur = t === pv ? 'the Terms and Privacy Policy of ' + t : 'the Terms of ' + t + ' and the Privacy Policy of ' + pv;
    var short = function (iso) { return new Date(Date.parse(iso) - 1).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
    var rows = list.map(function (p) {
      return '<li><a class="rrow is-link" href="#/clients/' + esc(p.id) + '">' + U.avatar(p.business || p.email) +
        '<span class="rrow-main"><b class="rrow-name">' + esc(p.business || p.email) + '</b><span class="rrow-meta">' + esc(p.email) + '</span>' +
        '<span class="rrow-meta">' + esc('Needs to accept the ' + docs(p) + (p.accepted.at ? '. Last accepted ' + U.day(p.accepted.at) : '. Never accepted')) + '</span></span>' +
        '<span class="rrow-right">' + U.pill(p.state.blocking ? 'Blocked now' : 'Due ' + short(p.state.blockFrom), p.state.blocking ? 'bad' : 'pending') + '</span></a></li>';
    });
    return U.panel({ id: 'legalPanel', title: 'Agreements not accepted', sub: 'Current: ' + cur + '. Clients see a banner first. After 30 days their portal shows only the agreement until they accept.',
      body: rows.length ? '<ul class="rlist">' + rows.join('') + '</ul>' : U.emptyState('Everyone has accepted', 'Every client has accepted the current Terms and Privacy Policy.') });
  }

  function deletionPanel(s) {
    var rows = s.deletions.map(function (d) {
      return '<li class="item"><div class="item-main"><b>' + esc(d.business_name || d.email) + '</b><span class="item-meta">' + esc('Plan ends ' + U.day(d.plan_ends_at) + ' · export until ' + U.day(d.export_until) + ' · deleted ' + U.day(d.delete_after)) + '</span>' +
        (d.detail ? '<span class="item-meta">' + esc(d.detail) + '</span>' : '') + '</div></li>';
    });
    return U.panel({ id: 'delPanel', title: 'Scheduled deletions', sub: 'The daily privacy run deletes each account on its date. Billing records stay for 7 years.',
      body: rows.length ? '<ul class="items compact">' + rows.join('') + '</ul>' : U.emptyState('No deletions scheduled', 'A client who asks to delete their account shows up here with the dates.') });
  }

  var NEEDS_UPDATE = '<div class="notice warn" role="status"><b>Not on yet.</b> Run <code>supabase/migration-finish-dec13.sql</code> in the Supabase SQL editor, then reload.</div>';

  function suspectPanel(a) {
    var rows = a.suspects.map(function (p) {
      var name = p.email || 'Account already removed';
      return '<li class="item item-stack"><div class="item-main"><b>' + esc(name) + '</b>' +
        '<span class="item-meta">' + esc((p.business ? p.business + ' · ' : '') + 'Appeared ' + U.when(p.created_at)) + '</span>' +
        (p.why ? '<span class="item-meta">' + esc(p.why) + '</span>' : '') + '</div>' +
        '<span class="item-acts">' + (p.gone ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-real="' + esc(p.id) + '" data-email="' + esc(p.email) + '">It\'s real</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-remove="' + esc(p.id) + '" data-email="' + esc(p.email) + '">Remove</button>') + '</span></li>';
    });
    return U.panel({ id: 'suspPanel', title: 'New accounts to check', sub: 'An account that appeared without a payment or an invite from you, and doesn\'t look like a real signup. It got no welcome email.',
      body: rows.length ? '<ul class="items compact">' + rows.join('') + '</ul>' : U.emptyState('Nothing to check', 'An account that appears without a payment or an invite from you shows up here.') });
  }

  function blockPanel(a) {
    var rows = a.blocks.map(function (b) {
      return '<li class="item"><div class="item-main"><b class="mono-ip">' + esc(b.ip) + '</b><span class="item-meta">' + esc('Blocked ' + U.when(b.blocked_at) + (b.blocked_by ? ' by ' + b.blocked_by : '')) + '</span>' +
        (b.reason ? '<span class="item-meta">' + esc(b.reason) + '</span>' : '') + '</div>' +
        '<span class="item-side"><button type="button" class="btn btn-ghost btn-sm" data-lift="' + esc(b.ip) + '">Lift</button></span></li>';
    });
    var form = '<form class="inline-form" id="blockForm" novalidate>' +
      '<div class="field" data-f="blkIp"><label for="blkIp">Address to block</label><input id="blkIp" name="ip" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="203.0.113.7" aria-describedby="blkIpErr"><span class="err" id="blkIpErr" role="alert" hidden></span></div>' +
      '<div class="field"><label for="blkWhy">Reason <span class="muted">(optional)</span></label><input id="blkWhy" name="reason" autocomplete="off" maxlength="300"></div>' +
      '<button type="submit" class="btn btn-sm">Block</button></form>';
    return U.panel({ id: 'blockPanel', title: 'Blocked connections', sub: 'A blocked connection can\'t sign in, ask for a password reset or use a preview link. Quote forms on client sites aren\'t affected.',
      body: !a.available ? NEEDS_UPDATE : (rows.length ? '<ul class="items compact">' + rows.join('') + '</ul>' : U.emptyState('Nothing is blocked', 'Block a connection that keeps hitting a limit. You can lift a block at any time.')) + form });
  }

  function limitPanel(a) {
    var labels = {}, blockedNow = {};
    a.limits.forEach(function (l) { labels[l.bucket] = l.label; });
    a.blocks.forEach(function (b) { blockedNow[b.ip] = true; });
    var hits = a.limited.map(function (h) {
      var cut = String(h.detail || '').indexOf(': ');
      var bucket = cut > 0 ? h.detail.slice(0, cut) : '', what = cut > 0 ? h.detail.slice(cut + 2) : String(h.detail || '');
      what = what.charAt(0).toUpperCase() + what.slice(1);
      return '<li class="item"><div class="item-main"><b>' + esc(labels[bucket] || bucket || 'A limit') + '</b>' +
        '<span class="item-meta">' + esc(what + ' · ' + U.when(h.at)) + '</span>' + (h.ip ? '<span class="item-meta mono-ip">' + esc(h.ip) + '</span>' : '') + '</div>' +
        '<span class="item-side">' + (h.ip && !blockedNow[h.ip] && a.available ? '<button type="button" class="btn btn-ghost btn-sm" data-block="' + esc(h.ip) + '" data-why="' + esc((labels[bucket] || bucket) + ': ' + what.toLowerCase()) + '">Block</button>' : h.ip && blockedNow[h.ip] ? U.pill('Blocked', 'none') : '') + '</span></li>';
    });
    var all = a.limits.map(function (l) {
      return '<li class="item"><div class="item-main"><b>' + esc(l.label) + '</b><span class="item-meta">' + esc(l.rules.join(' · ')) + '</span></div></li>';
    });
    return U.panel({ id: 'limitPanel', title: 'Limits', sub: 'How often each action that sends email may run. Past a limit, the request is refused with a wait time and written here once an hour.',
      body: (!a.available ? NEEDS_UPDATE : '') +
        '<h3 class="group-head">Hit in the last 24 hours<span>' + hits.length + '</span></h3>' +
        (hits.length ? '<ul class="items compact">' + hits.join('') + '</ul>' : '<p class="small muted">No limit has been hit.</p>') +
        '<details class="fix-hand"><summary>Every limit</summary><ul class="items compact">' + all.join('') + '</ul></details>' });
  }

  async function render() {
    window.SSShell.setSub(null);
    var root = $('securityRoot'), s = sec(), ab = s && s.abuse;
    var head = U.head('Security', 'Security', 'Your sign-in, sign-in pauses, blocked connections, limits, agreements and deletions.', null, 'secTitle');
    if (!s || !s.available) {
      root.innerHTML = head + '<div class="notice warn" role="alert"><b>This section isn\'t on yet.</b> Run <code>supabase/migration-trust-dec12.sql</code> in the Supabase SQL editor, then reload.</div>';
      return;
    }
    root.innerHTML = head +
      '<div class="grid-main">' +
        '<div class="col">' + U.panel({ id: 'mySecPanel', title: 'Your sign-in', body: '<div id="mySecBody">' + '<div class="skel-block" aria-hidden="true"><div class="skeleton" style="width:70%"></div><div class="skeleton" style="width:50%"></div></div>' + '</div>' }) + requirementPanel(s) + (ab ? limitPanel(ab) : '') + '</div>' +
        '<div class="col">' + (ab ? suspectPanel(ab) : '') + locksPanel(s) + (ab ? blockPanel(ab) : '') + legalPanel(s) + noticePanel(s) + documentsPanel(s) + deletionPanel(s) + '</div>' +
      '</div>';
    mine = await T.status();
    var body = $('mySecBody');
    if (!body) return;
    if (!mine) { body.innerHTML = '<div class="notice warn" role="alert">This didn\'t load. Reload the page to try again.</div>'; return; }
    T.security(body, mine, { onChange: function () { U.refresh(); } });
  }

  async function setRequirement(btn, on) {
    var yes = on
      ? await U.ask('Require two-step sign-in?', 'Every owner account will need the code to open the owner view or any client\'s data. Keep your backup codes somewhere you can reach without your phone.', 'Require it')
      : await U.ask('Stop requiring two-step sign-in?', 'Owner accounts will be able to sign in with a password alone again.', 'Stop requiring it');
    if (!yes) return;
    U.busy(btn, true, 'Saving…');
    var r = await SS.api('admin-account', { action: 'admin_mfa', value: on ? 'on' : 'off' });
    U.busy(btn, false);
    if (!r.ok) { U.toast((r.data && r.data.error) || 'That didn\'t save. Try again in a moment.', 'warn'); return; }
    U.toast(on ? 'Two-step sign-in is now required for owner accounts.' : 'Two-step sign-in is no longer required.', 'ok');
    U.refresh();
  }

  async function unlock(btn) {
    U.busy(btn, true, 'Clearing…');
    var r = await SS.api('admin-account', { action: 'clear_lock', lock_key: btn.getAttribute('data-unlock') });
    U.busy(btn, false);
    if (!r.ok) { U.toast((r.data && r.data.error) || 'That didn\'t clear. Try again in a moment.', 'warn'); return; }
    U.toast('Cleared. They can sign in again now.', 'ok');
    U.refresh();
  }

  function fail(r, fallback) { U.toast((r.data && r.data.error) || fallback, 'warn'); }

  async function blockIp(btn, ip, reason, field) {
    var yes = await U.ask('Block ' + ip + '?', 'This connection won\'t be able to sign in, ask for a password reset or use a preview link until you lift the block. If a client shares it, they are blocked too.', 'Block it', true);
    if (!yes) return false;
    U.busy(btn, true, 'Blocking…');
    var r = await SS.api('admin-account', { action: 'ip_block', ip: ip, reason: reason });
    U.busy(btn, false);
    if (!r.ok) {
      var msg = (r.data && r.data.error) || 'That didn\'t save. Try again in a moment.';
      if (field) { var err = field.querySelector('.err'); field.classList.add('bad'); err.textContent = msg; err.hidden = false; field.querySelector('input').setAttribute('aria-invalid', 'true'); field.querySelector('input').focus(); } else U.toast(msg, 'warn');
      return false;
    }
    U.toast(ip + ' is blocked.', 'ok');
    U.refresh();
    return true;
  }

  async function liftIp(btn) {
    var ip = btn.getAttribute('data-lift');
    U.busy(btn, true, 'Lifting…');
    var r = await SS.api('admin-account', { action: 'ip_unblock', ip: ip });
    U.busy(btn, false);
    if (!r.ok) { fail(r, 'That didn\'t lift. Try again in a moment.'); return; }
    U.toast('Lifted. ' + ip + ' can reach the portal again.', 'ok');
    U.refresh();
  }

  async function removeAccount(btn) {
    var email = btn.getAttribute('data-email');
    var yes = await U.ask('Remove the account for ' + email + '?', 'This deletes the sign-in for ' + email + ' and its empty profile. It has no plan and no payments. It can\'t be undone.', 'Remove ' + email, true);
    if (!yes) return;
    U.busy(btn, true, 'Removing…');
    var r = await SS.api('admin-account', { action: 'suspect_remove', account_id: btn.getAttribute('data-remove'), confirm_email: email });
    U.busy(btn, false);
    if (!r.ok) { fail(r, 'The account wasn\'t removed. Try again in a moment.'); return; }
    U.toast('Removed ' + email + '.', 'ok');
    U.refresh();
  }

  async function markReal(btn) {
    var email = btn.getAttribute('data-email');
    var yes = await U.ask('Mark ' + email + ' as a real account?', 'The check is closed and ' + email + ' gets the welcome email that was held.', 'It\'s real');
    if (!yes) return;
    U.busy(btn, true, 'Saving…');
    var r = await SS.api('admin-account', { action: 'suspect_real', account_id: btn.getAttribute('data-real') });
    U.busy(btn, false);
    if (!r.ok) { fail(r, 'That didn\'t save. Try again in a moment.'); return; }
    U.toast(r.data && r.data.welcome === 'sent' ? 'Marked as real. The welcome email has gone.' : 'Marked as real.', 'ok');
    U.refresh();
  }

  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'blockForm') return;
    e.preventDefault();
    var field = e.target.querySelector('[data-f="blkIp"]'), input = $('blkIp'), err = field.querySelector('.err');
    var ip = input.value.trim();
    field.classList.remove('bad'); err.hidden = true; input.removeAttribute('aria-invalid');
    if (!/^(\d{1,3}(\.\d{1,3}){3}|[0-9a-fA-F:]{3,45})$/.test(ip)) {
      field.classList.add('bad'); err.textContent = 'Enter one address, like 203.0.113.7.'; err.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); return;
    }
    blockIp(e.target.querySelector('button[type="submit"]'), ip, $('blkWhy').value.trim(), field);
  });

  document.addEventListener('click', function (e) {
    if (window.SSShell.current() !== 'security') return;
    var nt = e.target.closest('[data-notice]');
    if (nt) { if (nt.getAttribute('data-notice') === 'send') noticeSend(nt); else noticeDraft(nt); return; }
    var l = e.target.closest('[data-lift]');
    if (l) { liftIp(l); return; }
    var k = e.target.closest('[data-block]');
    if (k) { blockIp(k, k.getAttribute('data-block'), k.getAttribute('data-why')); return; }
    var rm = e.target.closest('[data-remove]');
    if (rm) { removeAccount(rm); return; }
    var re = e.target.closest('[data-real]');
    if (re) { markReal(re); return; }
    var b = e.target.closest('[data-req]');
    if (b) { setRequirement(b, b.getAttribute('data-req') === 'on'); return; }
    var u = e.target.closest('[data-unlock]');
    if (u) unlock(u);
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.security = { show: render };
})();
