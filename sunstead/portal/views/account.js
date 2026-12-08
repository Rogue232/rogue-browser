/* Account: the business details, where setup stands (site live, domain, Google access, the phone
   line on Front Desk, the plan), and the files library. A missing Google grant shows here as not done
   instead of quietly leaving the reports empty. */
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
      '<div class="row two"><div class="field"><label for="pBiz">Business name</label><input id="pBiz" value="' + esc(p.business_name || '') + '" autocomplete="organization" required' + dis + '></div>' +
      '<div class="field"><label for="pFirst">Your first name</label><input id="pFirst" value="' + esc(p.owner_first_name || '') + '" autocomplete="given-name" required' + dis + '></div></div>' +
      '<div class="row two"><div class="field"><label for="pEmail">Sign-in email</label><input id="pEmail" type="email" autocomplete="email" spellcheck="false" value="' + esc(p.email || '') + '" disabled><span class="hint">To change it, email hello@sunsteadstudio.com.</span></div>' +
      '<div class="field"><label for="pPhone">Phone</label><input id="pPhone" type="tel" value="' + esc(p.phone || '') + '" autocomplete="tel"' + dis + '></div></div>' +
      '<div class="field"><label for="pDomain">Website</label><input id="pDomain" value="' + esc(p.domain || '') + '" placeholder="yourbusiness.com" autocomplete="url" spellcheck="false"' + dis + '></div>' +
      '<div class="notice" id="profMsg" role="status" hidden></div>' +
      (ro ? '' : '<div class="actions"><button class="btn" type="submit" id="profBtn">Save details</button></div>') + '</form>';
  }

  async function save(e) {
    e.preventDefault();
    if (C.state.readOnly) return;
    var msg = document.getElementById('profMsg'), btn = document.getElementById('profBtn');
    var say = function (t, cls) { msg.className = 'notice ' + (cls || ''); msg.textContent = t; msg.hidden = false; };
    var patch = { business_name: document.getElementById('pBiz').value.trim(), owner_first_name: document.getElementById('pFirst').value.trim(), phone: document.getElementById('pPhone').value.trim() || null, domain: document.getElementById('pDomain').value.trim() || null };
    if (!patch.business_name || !patch.owner_first_name) { say('Add your business name and your first name.', 'warn'); return; }
    btn.disabled = true; btn.textContent = 'Saving…';
    var r = await SS.client.from('profiles').update(patch).eq('id', C.state.profile.id).select().maybeSingle();
    btn.disabled = false; btn.textContent = 'Save details';
    if (r.error) { say('That didn\'t save. Please try again in a moment.', 'warn'); return; }
    Object.assign(C.state.profile, patch);
    var bn = document.getElementById('brandName'); if (bn) bn.textContent = patch.business_name;
    say('Saved', 'ok');
  }

  async function show() {
    var el = C.root('account'), st = C.state, p = st.profile;
    if (!el.dataset.ready) {
      el.innerHTML = C.head({ title: 'Account', sub: 'Your details, where setup stands, and your files.' }) +
        '<div class="grid-main"><div class="col">' + C.panel({ id: 'accDetails', title: 'Your details', body: form(p, st.readOnly) }) + '</div>' +
        '<div class="col">' + C.panel({ id: 'accSetup', title: 'Setup', body: '<div id="accSetupBody">' + C.skeleton(4) + '</div>' }) + '</div></div>' +
        '<div id="filesRoot"></div>';
      el.dataset.ready = '1';
      var f = document.getElementById('profForm'); if (f) f.addEventListener('submit', save);
    }
    window.SSViews.files.show();
    try {
      var d = await C.data('home');
      var c = d.setup.checklist;
      document.getElementById('accSetupBody').innerHTML = '<p class="setup-count"><b>' + c.done + ' of ' + c.total + '</b> done</p>' + checklist(c) +
        (c.complete ? '' : '<p class="small muted setup-why">Until Google access is granted, your visitor and review numbers stay empty. Sunstead never estimates them.</p>');
    } catch (e) { document.getElementById('accSetupBody').innerHTML = C.failed(e, 'account'); }
  }

  window.SSViews.account = { show: show };
})();
