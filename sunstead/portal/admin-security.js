/* Owner view -> Security. One page for sign-in safety and agreements:
   - Your sign-in: two-step on or off, backup codes, password, sign-in email (the same panel clients use).
   - The admin requirement: owner accounts must use two-step sign-in. It can only be turned on once your
     own two-step is on, this session signed in with the code, and backup codes are saved.
   - Sign-in pauses running now, each with Clear (written to the audit log).
   - Clients who haven't accepted the current Terms and Privacy Policy, and when their portal blocks.
   - Accounts scheduled for deletion, with their dates.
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

  async function render() {
    window.SSShell.setSub(null);
    var root = $('securityRoot'), s = sec();
    var head = U.head('Security', 'Security', 'Your sign-in, the owner two-step requirement, sign-in pauses, agreements and deletions.', null, 'secTitle');
    if (!s || !s.available) {
      root.innerHTML = head + '<div class="notice warn" role="alert"><b>This section isn\'t on yet.</b> Run <code>supabase/migration-trust-dec12.sql</code> in the Supabase SQL editor, then reload.</div>';
      return;
    }
    root.innerHTML = head +
      '<div class="grid-main">' +
        '<div class="col">' + U.panel({ id: 'mySecPanel', title: 'Your sign-in', body: '<div id="mySecBody">' + '<div class="skel-block" aria-hidden="true"><div class="skeleton" style="width:70%"></div><div class="skeleton" style="width:50%"></div></div>' + '</div>' }) + requirementPanel(s) + '</div>' +
        '<div class="col">' + locksPanel(s) + legalPanel(s) + deletionPanel(s) + '</div>' +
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

  document.addEventListener('click', function (e) {
    if (window.SSShell.current() !== 'security') return;
    var b = e.target.closest('[data-req]');
    if (b) { setRequirement(b, b.getAttribute('data-req') === 'on'); return; }
    var u = e.target.closest('[data-unlock]');
    if (u) unlock(u);
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.security = { show: render };
})();
