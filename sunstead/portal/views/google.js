/* Google profile: the client's Google Business Profile, in three steps.
     1  Confirm your details     the form (portal/lib/gbp-form.js), started from what we already have
     2  Verify with Google       the pack: every field with a copy button, Google's own pages, and the
                                 two things only the client can do (verify, then add Sunstead as Manager)
     3  Done, we're managing it  shown only once Sunstead has confirmed its Manager access on its own
                                 Google account. Nothing a client presses here can reach this step.
   Home shows the card (SSGoogle.card); the page itself is #/home/google (SSGoogle.show).
   Everything comes from the gbp-profile function; the server checks every rule again. */
(function () {
  'use strict';
  var SS = window.SS, C = window.SSC, G = window.SSGbpCore, F = window.SSGbpForm, esc = SS.esc;
  var ROUTE = '#/home/google';
  var st = { data: null, editing: false };

  /* ---------------- the three steps, drawn the same way on Home and on the page ---------------- */
  function stepper(card) {
    return '<ol class="gsteps" aria-label="Google profile steps">' + G.STEPS.map(function (t, i) {
      var n = i + 1, done = card.done || n < card.step, cur = !card.done && n === card.step;
      return '<li class="' + (done ? 'is-done' : cur ? 'is-current' : '') + '"' + (cur ? ' aria-current="step"' : '') + '><span class="gsteps-mark" aria-hidden="true">' + (done ? C.icon('check') : n) + '</span>' +
        '<span class="gsteps-text">' + esc(t) + '</span><span class="sr-only">' + (done ? ' (done)' : cur ? ' (you are here)' : ' (not yet)') + '</span></li>';
    }).join('') + '</ol>';
  }

  // The card on Home. g is what portal-data sends with the home view.
  function card(g) {
    if (!g || !g.available || !g.card) return '';
    var c = g.card;
    return C.panel({ id: 'homeGoogle', title: 'Google profile', cls: 'gcard' + (c.done ? ' is-done' : '') + (c.bad ? ' is-bad' : ''),
      body: stepper(c) + '<p class="gcard-line">' + esc(c.line) + '</p>' +
        '<div class="actions"><a class="btn btn-sm' + (c.done || c.status === 'manager_invited' ? ' btn-ghost' : '') + '" href="' + ROUTE + '">' + esc(c.action) + '</a></div>' });
  }

  /* ---------------- reads and writes ---------------- */
  async function load() {
    var as = C.state.viewAs ? '?as=' + encodeURIComponent(C.state.viewAs) : '';
    var r = await SS.api('gbp-profile' + as, null, 'GET');
    if (!r.ok) { var e = new Error((r.data && r.data.error) || 'We couldn\'t load this just now.'); e.status = r.status; e.data = r.data; throw e; }
    return r.data;
  }
  async function send(body, btn) {
    var was = btn && !btn.children.length ? btn.textContent : null;
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); if (was) btn.textContent = 'Saving…'; }
    var r = await SS.api('gbp-profile', body);
    if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); if (was) btn.textContent = was; }
    if (r.ok) { st.data = r.data; C.forget('home'); }
    return r;
  }

  /* ---------------- step 1: the details ---------------- */
  function formPanel(d) {
    var first = !d.confirmedAt;
    return C.panel({ id: 'gForm1', title: first ? 'Confirm your details' : 'Change your details',
      sub: 'This is what Google will show for your business.' + (d.prefilled ? ' We filled in what your website already says: check each one and fix anything that is wrong.' : ' We started from what we already have.'),
      body: '<form class="form" id="gbpForm" data-gbp-form novalidate>' + F.html(d.details) +
        '<div class="notice warn" id="gbpMsg" role="alert" hidden></div>' +
        '<div class="actions"><button class="btn" type="submit">' + (first ? 'Confirm these details' : 'Save these details') + '</button>' +
        (first ? '' : '<button class="btn btn-ghost" type="button" data-gbp-cancel>Cancel</button>') + '</div></form>' });
  }

  /* ---------------- step 2: the pack ---------------- */
  function packPanel(d) {
    var ro = C.state.readOnly, s = d.state || {}, invited = d.status === 'manager_invited';
    var top = invited
      ? '<div class="notice ok gp-wait"><b>Thanks. We are checking the Manager invite on our end.</b> This page changes to done once we have confirmed it. There is nothing more for you to do.' +
        (ro ? '' : ' <button type="button" class="linkbtn" data-gbp-undo="manager_added">I pressed that by mistake</button>') + '</div>'
      : '';
    return C.panel({ id: 'gPack', title: 'Verify with Google', sub: 'Five steps, on your own Google account. Google asks the owner to verify, so this part is yours. Everything to type is below.',
      body: top + G.packHtml(d.pack, esc, { state: s, buttons: !ro }) +
        (s.verifying && !invited && !ro ? '<p class="small muted gp-undo">Pressed "started verification" by mistake? <button type="button" class="linkbtn" data-gbp-undo="verifying">Take it back</button></p>' : '') });
  }
  function whyPanel(d) {
    return C.panel({ id: 'gWhy', title: 'How this works',
      body: '<ul class="gp-why"><li><b>You own the profile.</b> It is made on your Google account and stays yours if you ever leave.</li>' +
        '<li><b>Sunstead is a Manager.</b> That lets us keep your hours, services and links accurate. ' + esc(G.MANAGER_RULE) + '</li>' +
        '<li><b>Real reviews only.</b> ' + esc(G.REVIEWS_RULE) + '</li></ul>' +
        '<p class="small muted gp-expect">' + esc(d.expect) + '</p>' +
        (C.state.readOnly ? '' : '<div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-gbp-edit>Change your details</button></div>') });
  }

  /* ---------------- step 3: done ---------------- */
  function summary(details) {
    var x = G.validate(details, {}).clean, rows = [
      ['Business name', [x.name]], ['Primary category', [G.categoryOf(x)]],
      [x.location_type === 'storefront' ? 'Address' : 'Location', x.location_type === 'storefront' ? G.addressLines(x.address) : ['You go to your customers. No address is shown.']],
      ['Service areas', x.service_areas], ['Phone', [x.phone]], ['Website', [String(x.website || '').replace(/^https?:\/\//, '')]],
      ['Hours', G.hoursLines(x)], ['Services', x.services]
    ];
    return '<dl class="kv gp-kv">' + rows.filter(function (r) { return r[1].filter(Boolean).length; }).map(function (r) {
      return '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1].filter(Boolean).map(esc).join('<br>') + '</dd></div>';
    }).join('') + '</dl>';
  }
  function donePanel(d) {
    var c = d.card, l = d.links || {}, links = '';
    if (l.maps) links += '<a class="btn btn-ghost btn-sm" href="' + esc(l.maps) + '" target="_blank" rel="noopener">See it on Google' + C.icon('ext') + '<span class="sr-only"> (opens in a new tab)</span></a>';
    if (l.review) links += '<button type="button" class="btn btn-ghost btn-sm gp-copy" data-copy="' + esc(l.review) + '"><span data-copy-label>Copy your review link</span></button>';
    return C.panel({ id: 'gDone', title: c.title, cls: 'gdone' + (c.bad ? ' is-bad' : ''),
      body: '<p class="gdone-line">' + (c.bad ? '' : '<span class="gdone-mark" aria-hidden="true">' + C.icon('check') + '</span>') + '<span>' + esc(c.line) + '</span></p>' +
        (links ? '<div class="actions">' + links + '</div>' : '') +
        (l.review ? '<p class="small muted">Send the review link only to people you have done work for. ' + esc(G.REVIEWS_RULE) + '</p>' : '<p class="small muted">' + esc(G.REVIEWS_RULE) + '</p>') +
        '<h3 class="group-head">What to expect</h3><p class="gp-expect">' + esc(d.expect) + '</p>' });
  }
  function detailsPanel(d) {
    var canAsk = C.state.ent.changes && !C.state.readOnly;
    return C.panel({ id: 'gDetails', title: 'What Google shows', sub: 'As you confirmed it.',
      body: summary(d.details) + (canAsk ? '<p class="small muted">Something changed? Send it as a website change and we update Google and your website together.</p><div class="actions"><a class="btn btn-ghost btn-sm" href="#/changes/new">Request a change</a></div>' : '') });
  }

  /* ---------------- the page ---------------- */
  function draw(el) {
    var d = st.data, c = d.card;
    var top = '<a class="back-link" href="#/home">' + C.icon('back') + 'Home</a>' +
      C.head({ title: 'Google profile', sub: 'How your business appears on Google Search and Maps. You own the profile. Sunstead sets it up correctly and keeps it accurate.' }) +
      '<div class="gsteps-wrap">' + stepper(c) + '</div>';
    var body;
    if (c.step === 3) body = '<div class="grid-main"><div class="col">' + donePanel(d) + '</div><div class="col">' + detailsPanel(d) + '</div></div>';
    else if (c.step === 1 || st.editing) body = C.state.readOnly && c.step === 1
      ? C.panel({ title: 'Confirm your details', body: '<p class="muted">The client hasn\'t confirmed their details yet. This is what they would start from.</p>' + summary(d.details) })
      : '<div class="grid-main gp-form-grid"><div class="col">' + formPanel(d) + '</div><div class="col">' + C.panel({ id: 'gNext', title: 'What happens next',
        body: '<ol class="gp-next"><li>You confirm these details here.</li><li>We give you each one ready to copy into Google, with the steps.</li><li>You verify with Google and add Sunstead as a Manager. ' + esc(G.MANAGER_RULE) + '</li></ol><p class="small muted">' + esc(G.VERIFY_RULE) + '</p>' }) + '</div></div>';
    else body = '<div class="grid-main"><div class="col">' + packPanel(d) + '</div><div class="col">' + whyPanel(d) + '</div></div>';
    el.innerHTML = top + body;
    var form = el.querySelector('[data-gbp-form]');
    if (form) F.sync(form);
    window.SSShell.setSub('Google profile');
  }

  async function show(el) {
    document.title = 'Google profile · Sunstead';
    if (!st.data) el.innerHTML = '<a class="back-link" href="#/home">' + C.icon('back') + 'Home</a>' + C.head({ title: 'Google profile' }) + '<div class="panel">' + C.skeleton(3) + '</div>';
    try { st.data = await load(); } catch (e) {
      el.innerHTML = '<a class="back-link" href="#/home">' + C.icon('back') + 'Home</a>' + C.head({ title: 'Google profile' }) + C.failed(e);
      return;
    }
    if (!st.data.available) {
      el.innerHTML = '<a class="back-link" href="#/home">' + C.icon('back') + 'Home</a>' + C.head({ title: 'Google profile' }) + C.empty('Not open yet', 'Google profile setup isn\'t switched on for your account yet. Nothing is needed from you.');
      return;
    }
    draw(el);
  }
  function here() { return (location.hash || '').indexOf(ROUTE) === 0; }
  function root() { return C.root('home'); }

  async function copy(text, btn) {
    var ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
    }
    var label = btn.querySelector('[data-copy-label]') || btn, was = btn.dataset.was || label.textContent;
    btn.dataset.was = was;
    label.textContent = ok ? 'Copied' : 'Select and copy it by hand';
    if (ok && window.SSShell && window.SSShell.toast) window.SSShell.toast('Copied');
    clearTimeout(btn._t);
    btn._t = setTimeout(function () { label.textContent = was; }, 2200);
  }

  // The profile form is long: typing marks it unsaved, and Cancel or closing the tab asks first.
  function unsaved() { var f = document.getElementById('gbpForm'); return !!(f && f.dataset.dirty); }
  document.addEventListener('input', function (e) { var f = e.target.closest && e.target.closest('#gbpForm'); if (f) f.dataset.dirty = '1'; });
  window.addEventListener('beforeunload', function (e) { if (unsaved()) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('click', async function (e) {
    var b = e.target.closest('.gp-copy[data-copy]');
    if (b) { copy(b.getAttribute('data-copy'), b); return; }
    if (!here() || C.state.readOnly) return;
    if (e.target.closest('[data-gbp-edit]')) { st.editing = true; draw(root()); root().querySelector('#gForm1').scrollIntoView({ block: 'start' }); return; }
    if (e.target.closest('[data-gbp-cancel]')) { if (unsaved() && !window.confirm('Leave without saving your changes?')) return; st.editing = false; draw(root()); return; }
    if ((b = e.target.closest('[data-gbp-act]'))) {
      var r = await send({ action: b.getAttribute('data-gbp-act') }, b);
      if (!r.ok) { window.SSShell.toast((r.data && r.data.error) || 'That didn\'t save. Please try again.', 'warn'); return; }
      draw(root());
      window.SSShell.toast(b.getAttribute('data-gbp-act') === 'manager_added' ? 'Thanks. We\'ll confirm the invite on our end.' : 'Noted.', 'ok');
      return;
    }
    if ((b = e.target.closest('[data-gbp-undo]'))) {
      var u = await send({ action: 'undo', what: b.getAttribute('data-gbp-undo') }, b);
      if (!u.ok) { window.SSShell.toast((u.data && u.data.error) || 'That didn\'t save. Please try again.', 'warn'); return; }
      draw(root());
    }
  });
  document.addEventListener('submit', async function (e) {
    var form = e.target.closest && e.target.closest('#gbpForm');
    if (!form) return;
    e.preventDefault();
    if (C.state.readOnly) return;
    var msg = form.querySelector('#gbpMsg'), details = F.read(form);
    // The same check the server runs, first here so the answer is instant.
    var v = G.validate(details, { final: true, managerEmail: st.data.managerEmail });
    var errors = v.errors, text = 'Please fix the highlighted fields.';
    if (v.ok) {
      var r = await send({ action: 'confirm', details: details }, form.querySelector('button[type="submit"]'));
      if (r.ok) { st.editing = false; draw(root()); window.scrollTo(0, 0); window.SSShell.toast('Details saved. Next: verify with Google.', 'ok'); return; }
      errors = (r.data && r.data.fields) || {}; text = (r.data && r.data.error) || 'That didn\'t save. Please try again.';
    }
    var first = F.showErrors(form, errors);
    msg.textContent = text; msg.hidden = false;
    var target = first ? first.closest('.field, .hrs-day') : msg;
    if (target) { target.scrollIntoView({ block: 'center' }); var input = target.querySelector('input, select, textarea'); if (input) input.focus({ preventScroll: true }); }
  });

  window.SSGoogle = { card: card, show: show, here: here, stepper: stepper };
})();
