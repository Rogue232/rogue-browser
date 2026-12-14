/* Account: the business details, where setup stands (site live, domain, Google access, the phone
   line on Front Desk, the plan), Security (two-step sign-in, password, sign-in email), Your data
   (download every lead, delete the account) and the files library. A missing Google grant shows here as
   not done instead of quietly leaving the reports empty. Security and Your data are left out of an
   admin's read-only "view as" (they change how the owner signs in). */
(function () {
  'use strict';
  var SS = window.SS, C = window.SSC, esc = SS.esc;

  function checklist(c) {
    return '<ol class="checklist">' + c.steps.map(function (x) {
      return '<li class="ck-' + x.state + '"><span class="ck-mark" aria-hidden="true">' + (x.state === 'done' ? C.icon('check') : x.state === 'missing' ? '!' : '') + '</span><span><b>' + esc(x.label) + '</b><span class="ck-detail">' + esc(x.detail) + '</span></span><span class="sr-only">' + (x.state === 'done' ? 'Done' : x.state === 'missing' ? 'Needs attention' : 'Not done yet') + '</span></li>';
    }).join('') + '</ol>';
  }

  function form(p, ro) {
    var dis = ro ? ' disabled' : '';
    return '<form class="form" id="profForm" novalidate>' +
      '<div class="row two"><div class="field"><label for="pBiz">Business name</label><input id="pBiz" name="business_name" value="' + esc(p.business_name || '') + '" autocomplete="organization" required' + dis + '></div>' +
      '<div class="field"><label for="pFirst">Your first name</label><input id="pFirst" name="first_name" value="' + esc(p.owner_first_name || '') + '" autocomplete="given-name" required' + dis + '></div></div>' +
      '<div class="row two"><div class="field"><label for="pEmail">Sign-in email</label><input id="pEmail" type="email" autocomplete="email" spellcheck="false" value="' + esc(p.email || '') + '" disabled><span class="hint">' + (ro ? 'The owner changes it under Security.' : 'Change it under Security, below.') + '</span></div>' +
      '<div class="field"><label for="pPhone">Phone</label><input id="pPhone" name="phone" type="tel" value="' + esc(p.phone || '') + '" autocomplete="tel"' + dis + '></div></div>' +
      '<div class="field"><label for="pDomain">Website</label><input id="pDomain" name="website" inputmode="url" value="' + esc(p.domain || '') + '" placeholder="yourbusiness.com" autocomplete="url" spellcheck="false"' + dis + '></div>' +
      '<div class="notice" id="profMsg" role="status" hidden></div>' +
      (ro ? '' : '<div class="actions"><button class="btn" type="submit" id="profBtn">Save details</button></div>') + '</form>';
  }

  async function save(e) {
    e.preventDefault();
    if (C.state.readOnly) return;
    var msg = document.getElementById('profMsg'), btn = document.getElementById('profBtn');
    var say = function (t, cls) { msg.className = 'notice ' + (cls || ''); msg.textContent = t; msg.hidden = false; };
    var patch = { business_name: document.getElementById('pBiz').value.trim(), owner_first_name: document.getElementById('pFirst').value.trim(), phone: document.getElementById('pPhone').value.trim() || null, domain: document.getElementById('pDomain').value.trim() || null };
    ['pBiz', 'pFirst'].forEach(function (id) { document.getElementById(id).removeAttribute('aria-invalid'); });
    if (!patch.business_name || !patch.owner_first_name) {
      say('Add your business name and your first name.', 'warn');
      var miss = document.getElementById(patch.business_name ? 'pFirst' : 'pBiz'); miss.setAttribute('aria-invalid', 'true'); miss.focus();
      return;
    }
    btn.disabled = true; btn.textContent = 'Saving…';
    var r = await SS.client.from('profiles').update(patch).eq('id', C.state.profile.id).select().maybeSingle();
    btn.disabled = false; btn.textContent = 'Save details';
    if (r.error) { say('That didn\'t save. Please try again in a moment.', 'warn'); return; }
    Object.assign(C.state.profile, patch);
    var bn = document.getElementById('brandName'); if (bn) bn.textContent = patch.business_name;
    say('Saved', 'ok');
  }

  /* ---------------- Your data ---------------- */
  function dataRows(st) {
    var calls = C.state.ent && C.state.ent.calls;
    var del = st.deletion;
    var rows = '<li class="sec-row"><div class="sec-main"><b>Download your leads</b><span class="sec-meta">Every form lead' + (calls ? ' and answered call' : '') + ' we hold for your business, as a spreadsheet file (CSV).</span></div>' +
      '<div class="sec-act"><button type="button" class="btn btn-ghost btn-sm" data-export>' + C.icon('down') + 'Download CSV</button></div></li>';
    if (st.admin && st.admin.is_admin) {
      rows += '<li class="sec-row"><div class="sec-main"><b>Delete your account</b><span class="sec-meta">Owner accounts can\'t be deleted from the portal.</span></div></li>';
    } else if (del) {
      rows += '<li class="sec-row is-due"><div class="sec-main"><b>Deletion scheduled</b><span class="sec-meta">Your plan ends ' + esc(C.day(del.plan_ends_at)) + '. You can download your leads until ' + esc(C.day(del.export_until)) + '. Your account is deleted on ' + esc(C.day(del.delete_after)) + '.</span></div>' +
        '<div class="sec-act"><button type="button" class="btn btn-sm" data-keep>Keep my account</button></div></li>';
    } else {
      rows += '<li class="sec-row"><div class="sec-main"><b>Delete your account</b><span class="sec-meta">Cancels your plan at the end of the period you\'ve paid for. You can still download your leads for 30 days after that. By day 60 your account and its data are deleted, except billing records kept for taxes.</span></div>' +
        '<div class="sec-act"><button type="button" class="btn btn-ghost btn-sm" data-delete>Delete account</button></div></li>';
    }
    return '<ul class="sec-rows">' + rows + '</ul>';
  }

  async function exportCsv(btn, st) {
    var T = window.SSTrust;
    if (!(await T.fresh(st.step_up && st.step_up.method))) return;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    var label = btn.innerHTML; btn.textContent = 'Preparing…';
    var get = async function () { var s = await SS.session(); return fetch('/.netlify/functions/account-export', { headers: { Authorization: 'Bearer ' + (s ? s.access_token : '') } }); };
    try {
      var res = await get();
      if (res.status === 403) {
        var j = await res.json().catch(function () { return {}; });
        if (!j.step_up || !(await T.stepUp(j.step_up))) return;
        res = await get();
      }
      if (res.status === 429 || res.status === 503) {
        var lim = await res.json().catch(function () { return {}; });
        window.SSShell.toast(lim.message || 'The download didn\'t start. Try again in a moment.', 'warn');
        return;
      }
      if (!res.ok) throw new Error('export');
      var name = ((res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/) || [])[1] || 'sunstead-leads.csv';
      var blob = await res.blob(), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      window.SSShell.toast('Downloaded ' + name, 'ok');
    } catch (e) {
      window.SSShell.toast('The download didn\'t start. Try again in a moment.', 'warn');
    } finally {
      btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = label;
    }
  }

  async function askDelete(st, reload) {
    var T = window.SSTrust;
    if (!(await T.fresh(st.step_up && st.step_up.method))) return;
    SS.openDialog('<h2>Delete your account?</h2>' +
      '<ul class="dlg-list"><li>Your plan stops at the end of the period you\'ve already paid for. Nothing more is charged.</li>' +
      '<li>You can still sign in and download your leads for 30 days after that.</li>' +
      '<li>By day 60, your account, leads, call records and uploaded files are deleted. Billing records are kept for 7 years for taxes.</li>' +
      '<li>Your domain stays yours. Sunstead contacts you to transfer it.</li>' +
      '<li>Until the deletion date, you can stop it from this page.</li></ul>' +
      '<form class="form" novalidate><div class="field"><label for="delConfirm">Type DELETE to confirm</label><input id="delConfirm" name="confirm" autocomplete="off" autocapitalize="characters" spellcheck="false" required></div>' +
      '<div class="notice warn" role="alert" hidden></div>' +
      '<div class="actions"><button class="btn btn-danger" type="submit">Schedule deletion</button><button class="btn btn-ghost" type="button" data-no>Cancel</button></div></form>', function (dialog, close) {
      var form = dialog.querySelector('form'), input = dialog.querySelector('#delConfirm'), msg = form.querySelector('.notice'), btn = form.querySelector('[type="submit"]');
      var say = function (t) { msg.textContent = t; msg.hidden = false; };
      dialog.querySelector('[data-no]').addEventListener('click', function () { close(); });
      input.focus();
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var ok = input.value.trim().toUpperCase() === 'DELETE';
        input.closest('.field').classList.toggle('bad', !ok);
        if (!ok) { say('Type DELETE in the box to confirm.'); input.focus(); return; }
        btn.disabled = true; btn.textContent = 'Scheduling…';
        var r = await T.guarded(function () { return SS.api('account-delete', { action: 'request', confirm: 'DELETE' }); });
        btn.disabled = false; btn.textContent = 'Schedule deletion';
        if (r.cancelled) return;
        if (!r.ok) { say(T.limited(r) ? T.limited(r) : r.data.error === 'billing_unavailable' ? 'We couldn\'t reach billing to stop your plan, so nothing changed. Try again in a few minutes.' : 'That didn\'t go through, so nothing changed. Try again in a moment.'); return; }
        close();
        window.SSShell.toast('Deletion scheduled. We emailed you the dates.', 'ok');
        reload();
      });
    });
  }

  async function keepAccount(btn, reload) {
    btn.disabled = true; btn.textContent = 'Keeping it…';
    var r = await SS.api('account-delete', { action: 'cancel' });
    if (!r.ok) { btn.disabled = false; btn.textContent = 'Keep my account'; window.SSShell.toast(window.SSTrust.limited(r) || 'That didn\'t go through. Try again in a moment.', 'warn'); return; }
    window.SSShell.toast('Your account stays. We emailed you to confirm.', 'ok');
    reload();
  }

  async function trust() {
    var T = window.SSTrust, sec = document.getElementById('accSecBody'), dat = document.getElementById('accDataBody');
    if (!T || !sec) return;
    var st = await T.status();
    if (!st) {
      var fail = '<div class="notice warn" role="alert"><b>This didn\'t load.</b> Refresh the page to try again.</div>';
      sec.innerHTML = fail; dat.innerHTML = fail; return;
    }
    C.state.security = st;
    T.security(sec, st, { onChange: trust });
    dat.innerHTML = dataRows(st);
    var x = dat.querySelector('[data-export]'), d = dat.querySelector('[data-delete]'), k = dat.querySelector('[data-keep]');
    if (x) x.addEventListener('click', function () { exportCsv(x, st); });
    if (d) d.addEventListener('click', function () { askDelete(st, trust); });
    if (k) k.addEventListener('click', function () { keepAccount(k, trust); });
  }

  async function show() {
    var el = C.root('account'), st = C.state, p = st.profile;
    if (!el.dataset.ready) {
      el.innerHTML = C.head({ title: 'Account', sub: 'Your details, setup, sign-in security, your data and your files.' }) +
        '<div class="grid-main"><div class="col">' + C.panel({ id: 'accDetails', title: 'Your details', body: form(p, st.readOnly) }) + '</div>' +
        '<div class="col">' + C.panel({ id: 'accSetup', title: 'Getting set up', body: '<div id="accSetupBody">' + C.skeleton(4) + '</div>' }) + '</div></div>' +
        (st.readOnly ? '' : '<div class="grid-main acc-trust"><div class="col">' + C.panel({ id: 'accSecurity', title: 'Security', sub: 'How you sign in.', body: '<div id="accSecBody">' + C.skeleton(3) + '</div>' }) + '</div>' +
          '<div class="col">' + C.panel({ id: 'accData', title: 'Your data', sub: 'Your leads belong to your business.', body: '<div id="accDataBody">' + C.skeleton(2) + '</div>' }) + '</div></div>') +
        '<div id="filesRoot"></div>';
      el.dataset.ready = '1';
      var f = document.getElementById('profForm'); if (f) f.addEventListener('submit', save);
      if (!st.readOnly) document.addEventListener('ss:security', function () { if (window.SSShell.current() === 'account') trust(); });
    }
    window.SSViews.files.show();
    // An email's "Open them in your dashboard" link (#/files) lands on Files, at the foot of this page.
    var want = window.SSShell.takeAnchor && window.SSShell.takeAnchor();
    if (want) setTimeout(function () { var t = document.getElementById(want); if (t) t.scrollIntoView({ block: 'start' }); }, 60);
    if (!st.readOnly) trust();
    try {
      var d = await C.data('home');
      var c = d.setup.checklist;
      document.getElementById('accSetupBody').innerHTML = '<p class="setup-count"><b>' + c.done + ' of ' + c.total + '</b> done</p>' + checklist(c) +
        (c.complete ? '' : '<p class="small muted setup-why">Until Google access is granted, your visitor and review numbers stay empty. Sunstead never estimates them.</p>');
    } catch (e) { document.getElementById('accSetupBody').innerHTML = C.failed(e, 'account'); }
  }

  window.SSViews.account = { show: show };
})();
