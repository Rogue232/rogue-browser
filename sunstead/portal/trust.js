/* Sunstead portal: two-step sign-in and account safety in the browser (window.SSTrust).
   Loaded after app.js on the sign-in, password-reset, client and owner pages.

   - The sign-in code step (and the backup-code way in when the phone is lost).
   - Setting up an authenticator: a deep link and "Copy setup key" on phones, a QR code on desktop,
     the first code, then the ten one-time backup codes.
   - "Confirm it's you" before a sensitive change (password, email, billing, export, deletion): the code,
     or the password for accounts without two-step sign-in. The server decides; this only asks.
   - The dashboard banners: the updated Terms and Privacy Policy (blocking once the 30 days are up) and the
     two-step offer (once at the first sign-in, then a dismissible banner each month).
   - The Security panel (two-step on or off, backup codes, password, sign-in email).

   Every check happens on the server (auth-login, auth-mfa, account-security). Nothing here is a guard. */
(function () {
  'use strict';
  var SS = window.SS;
  if (!SS) return;
  var esc = SS.esc;
  var SUPPORT = (window.SUNSTEAD_CONFIG && window.SUNSTEAD_CONFIG.supportEmail) || 'hello@sunsteadstudio.com';
  var REACCEPT_TEXT = 'I agree to the updated Terms of Service and Privacy Policy';
  var uid = 0;
  function nid(p) { uid += 1; return p + uid; }

  /* ---------------- session ---------------- */
  async function adopt(s) {
    if (!s || !s.access_token) return;
    var r = await SS.client.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
    if (r.error) throw r.error;
  }
  async function level() {
    if (!SS.client) return {};
    try { var r = await SS.client.auth.mfa.getAuthenticatorAssuranceLevel(); return r.data || {}; } catch (e) { return {}; }
  }
  // True when the password is in but the code isn't yet: nothing loads until it is.
  async function needsCode() { var a = await level(); return a.currentLevel === 'aal1' && a.nextLevel === 'aal2'; }
  async function verifiedFactors() {
    try {
      var r = await SS.client.auth.mfa.listFactors();
      return ((r.data && r.data.totp) || []).filter(function (f) { return f.status === 'verified'; });
    } catch (e) { return []; }
  }
  function phoneLike() { return (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || window.innerWidth < 720; }

  /* ---------------- words ---------------- */
  function clock(iso) { return iso ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : 'a little while'; }
  function day(iso) { return iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }
  function triesLeft(n) { return n ? ' ' + n + (n === 1 ? ' try' : ' tries') + ' left before sign-in pauses for 15 minutes.' : ''; }
  // The server's own sentence when a limit or the block list stopped the request ("Try again in 12 minutes.").
  function limited(r) { var d = (r && r.data) || {}; return (d.error === 'rate_limited' || d.error === 'blocked' || d.error === 'try_later') && d.message ? String(d.message) : ''; }
  function errorText(r) {
    var d = (r && r.data) || {};
    if (limited(r)) return limited(r);
    if (d.error === 'paused') return 'Too many wrong tries, so sign-in is paused for ' + (d.wait || '15 minutes') + ' to protect the account. Try again after ' + clock(d.until) + '.';
    if (d.error === 'rate_limited') return 'Too many tries from this connection. Wait a minute, then try again.';
    if (d.error === 'bad_code') return 'That code didn\'t match. Type the newest code your app shows.' + triesLeft(d.remaining);
    if (d.error === 'bad_backup_code') return 'That backup code didn\'t match, or it was already used.' + triesLeft(d.remaining);
    if (d.error === 'bad_password') return 'That password isn\'t right.' + triesLeft(d.remaining);
    if (d.error === 'code_format') return 'Type the 6 digits your app shows.';
    if (d.error === 'signed_out') return 'Your sign-in has run out. Refresh the page and sign in again.';
    return 'We couldn\'t check that just now. Try again in a moment.';
  }
  function say(el, text, cls) { if (!el) return; el.className = 'notice ' + (cls || 'warn'); el.textContent = text; el.hidden = false; }

  /* ---------------- fields ---------------- */
  function codeForm(o) {
    var fid = nid('code');
    return '<form class="form code-form" novalidate>' +
      '<div class="field"><label for="' + fid + '">' + esc(o.label || '6-digit code') + '</label>' +
      '<input id="' + fid + '" class="code-input" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" spellcheck="false" required>' +
      (o.hint ? '<span class="hint">' + esc(o.hint) + '</span>' : '') + '</div>' +
      '<div class="notice warn" role="alert" hidden></div>' +
      '<button class="btn btn-block" type="submit">' + esc(o.button || 'Verify') + '</button></form>';
  }
  function textForm(o) {
    var fid = nid('f');
    return '<form class="form" novalidate>' +
      '<div class="field"><label for="' + fid + '">' + esc(o.label) + '</label>' +
      '<input id="' + fid + '" name="' + esc(o.name || 'value') + '" type="' + (o.type || 'text') + '" autocomplete="' + esc(o.autocomplete || 'off') + '"' + (o.extra || '') + ' spellcheck="false" required>' +
      (o.hint ? '<span class="hint">' + esc(o.hint) + '</span>' : '') + '</div>' +
      '<div class="notice warn" role="alert" hidden></div>' +
      '<button class="btn btn-block" type="submit">' + esc(o.button) + '</button></form>';
  }
  // submit(value) resolves to null when it worked, or the words to show under the field.
  function wire(form, submit, opts) {
    opts = opts || {};
    var input = form.querySelector('input'), btn = form.querySelector('button[type="submit"]'), msg = form.querySelector('.notice');
    var busy = false;
    async function go() {
      if (busy) return;
      var value = opts.code ? input.value.replace(/\D/g, '') : input.value;
      var problem = opts.check ? opts.check(value) : null;
      if (problem) { say(msg, problem); input.closest('.field').classList.add('bad'); input.focus(); return; }
      input.closest('.field').classList.remove('bad');
      busy = true; btn.disabled = true; btn.setAttribute('aria-busy', 'true');
      var label = btn.textContent; btn.textContent = opts.busy || 'Checking…'; msg.hidden = true;
      var err;
      try { err = await submit(value); } catch (e) { err = 'We couldn\'t check that just now. Try again in a moment.'; }
      busy = false; btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = label;
      if (err) { say(msg, err); input.closest('.field').classList.add('bad'); if (opts.code) input.value = ''; input.focus(); }
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); go(); });
    // A full code sends itself: one less tap with a thumb.
    if (opts.code) input.addEventListener('input', function () { if (input.value.replace(/\D/g, '').length === 6) go(); });
    return input;
  }
  function codeCheck(v) { return v.length === 6 ? null : 'Type the 6 digits your app shows.'; }

  /* ---------------- the code step after the password ---------------- */
  // el: where it renders. o.done(): signed in with the code. o.reenroll(): a backup code was used, so the
  // old authenticator is gone and a new one is set up next. o.signOut(): "Use a different account".
  async function signinStep(el, o) {
    o = o || {};
    var factors = await verifiedFactors();
    if (!factors.length) { if (o.done) o.done(); return; }
    var factor = factors[0], h = o.h || 'h1';
    function codeView() {
      el.innerHTML = '<' + h + ' class="auth-title" tabindex="-1">Enter your code</' + h + '>' +
        '<p class="muted auth-lead">Open your authenticator app and type the 6-digit code for Sunstead Studio.</p>' +
        codeForm({ button: 'Verify' }) +
        '<div class="auth-alt"><button type="button" class="linkbtn" data-backup>Lost your phone? Use a backup code</button>' +
        '<button type="button" class="linkbtn" data-out>Use a different account</button></div>';
      wire(el.querySelector('form'), async function (code) {
        var r = await SS.api('auth-mfa', { action: 'verify', factor_id: factor.id, code: code, purpose: 'signin' });
        if (!r.ok) return errorText(r);
        await adopt(r.data.session);
        if (o.done) o.done();
        return null;
      }, { code: true, check: codeCheck, busy: 'Checking…' });
      el.querySelector('[data-backup]').addEventListener('click', backupView);
      el.querySelector('[data-out]').addEventListener('click', out);
      el.querySelector('input').focus();
    }
    function backupView() {
      el.innerHTML = '<' + h + ' class="auth-title" tabindex="-1">Use a backup code</' + h + '>' +
        '<p class="muted auth-lead">Type one of the ten codes you saved when you set up two-step sign-in. Each code works once. It also removes your old authenticator, so you set up a new one right after.</p>' +
        textForm({ label: 'Backup code', name: 'backup_code', button: 'Sign in with backup code', extra: ' autocapitalize="none" maxlength="16"' }) +
        '<div class="auth-alt"><button type="button" class="linkbtn" data-back>Back to the 6-digit code</button></div>' +
        '<p class="small muted auth-help">Lost your codes too? Email <a class="link" href="mailto:' + esc(SUPPORT) + '">' + esc(SUPPORT) + '</a> from your account\'s email address.</p>';
      wire(el.querySelector('form'), async function (code) {
        var r = await SS.api('auth-mfa', { action: 'backup', code: code.trim() });
        if (!r.ok) return errorText(r);
        await SS.client.auth.refreshSession();
        if (o.reenroll) o.reenroll(); else if (o.done) o.done();
        return null;
      }, { check: function (v) { return v.replace(/[\s-]/g, '').length >= 10 ? null : 'Type the whole backup code, like abcde-12345.'; }, busy: 'Checking…' });
      el.querySelector('[data-back]').addEventListener('click', codeView);
      el.querySelector('input').focus();
    }
    async function out() {
      await SS.client.auth.signOut();
      if (o.signOut) o.signOut(); else location.replace('/portal/index.html');
    }
    codeView();
  }

  /* ---------------- setting up an authenticator ---------------- */
  function groups(key) { return String(key || '').replace(/(.{4})/g, '$1 ').trim(); }
  // Supabase sends the QR code as SVG markup (supabase-js may prefix it as a data URL without encoding
  // it). Re-encode it, so a "#" in a colour can't cut the image short.
  function svgSrc(qr) {
    if (!qr) return '';
    if (/^data:[^,]*;base64,/.test(qr)) return qr;
    var raw = String(qr).replace(/^data:image\/svg\+xml[^,]*,/, '');
    if (raw.charAt(0) !== '<') { try { raw = decodeURIComponent(raw); } catch (e) { /* keep it as it is */ } }
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(raw);
  }
  async function copy(text, btn) {
    var ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
    }
    if (btn) {
      var label = btn.dataset.label || btn.textContent; btn.dataset.label = label;
      btn.textContent = ok ? 'Copied' : 'Select and copy it by hand';
      setTimeout(function () { btn.textContent = label; }, 2200);
    }
    return ok;
  }
  function download(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  // Clears setups that were started and never finished, then starts a new one.
  async function startFactor() {
    try {
      var lf = await SS.client.auth.mfa.listFactors();
      var stale = ((lf.data && lf.data.all) || []).filter(function (f) { return f.status !== 'verified'; });
      for (var i = 0; i < stale.length; i++) await SS.client.auth.mfa.unenroll({ factorId: stale[i].id });
    } catch (e) { /* a leftover only matters if its name clashes; the retry below covers that */ }
    var opts = { factorType: 'totp', issuer: 'Sunstead Studio', friendlyName: 'Authenticator app' };
    var r = await SS.client.auth.mfa.enroll(opts);
    if (r.error && /friendly|exists/i.test(r.error.message || '')) {
      opts.friendlyName = 'Authenticator app ' + Date.now().toString(36);
      r = await SS.client.auth.mfa.enroll(opts);
    }
    if (r.error) throw r.error;
    return r.data;
  }

  // The ten backup codes, shown once. o.done() after "I saved them".
  function codesView(el, codes, o) {
    var h = o.h || 'h2', ck = nid('saved');
    el.innerHTML = '<' + h + ' class="auth-title" tabindex="-1">Save your backup codes</' + h + '>' +
      '<p class="muted auth-lead">If you lose your phone, each code signs you in once. Keep them somewhere private, like a password manager or a printed page. They won\'t be shown again.</p>' +
      '<ol class="backup-codes" aria-label="Backup codes">' + codes.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ol>' +
      '<div class="actions codes-actions"><button type="button" class="btn btn-ghost btn-sm" data-copy>Copy codes</button><button type="button" class="btn btn-ghost btn-sm" data-dl>Download as a file</button></div>' +
      '<label class="checkline saved-line" for="' + ck + '"><input type="checkbox" id="' + ck + '"><span>I saved my backup codes</span></label>' +
      '<button type="button" class="btn btn-block" data-finish disabled>Done</button>';
    var text = 'Sunstead Studio backup codes\nMade ' + day(new Date().toISOString()) + '. Each code signs in once.\n\n' + codes.join('\n') + '\n';
    el.querySelector('[data-copy]').addEventListener('click', function () { copy(codes.join('\n'), this); });
    el.querySelector('[data-dl]').addEventListener('click', function () { download('sunstead-backup-codes.txt', text); });
    var box = el.querySelector('#' + ck), finish = el.querySelector('[data-finish]');
    box.addEventListener('change', function () { finish.disabled = !box.checked; });
    finish.addEventListener('click', function () { if (o.done) o.done(); });
    var t = el.querySelector('.auth-title'); if (t) t.focus();
  }

  // el: where it renders. o.required: no "Not now" (a backup code was just used, or the owner view
  // requires it). o.h: heading tag. o.done(), o.cancel(). o.onStep(name): 'codes' once two-step is on.
  async function enroll(el, o) {
    o = o || {};
    var h = o.h || 'h2';
    el.innerHTML = '<' + h + ' class="auth-title">Set up two-step sign-in</' + h + '><div class="skel-block" aria-hidden="true"><div class="skeleton" style="width:80%"></div><div class="skeleton" style="width:60%"></div></div><p class="sr-only" role="status">Getting your setup key</p>';
    var f;
    try { f = await startFactor(); } catch (e) {
      el.innerHTML = '<' + h + ' class="auth-title">Set up two-step sign-in</' + h + '><div class="notice warn" role="alert">We couldn\'t start the setup just now. Refresh the page and try again' + (o.required ? '' : ', or come back to it later from Account') + '.</div>' +
        (o.required ? '' : '<div class="actions" style="margin-top:1rem"><button type="button" class="btn btn-ghost" data-cancel>Close</button></div>');
      var c = el.querySelector('[data-cancel]'); if (c) c.addEventListener('click', function () { if (o.cancel) o.cancel(); });
      return;
    }
    var phone = phoneLike(), key = f.totp.secret, uri = f.totp.uri;
    var sub = h === 'h1' ? 'h2' : 'h3';
    var connect = phone
      ? '<div class="actions enroll-actions"><a class="btn" href="' + esc(uri) + '">Open my authenticator app</a><button type="button" class="btn btn-ghost" data-copy-key>Copy setup key</button></div>' +
        '<p class="setup-key"><span class="small muted">If the button doesn\'t open your app, paste this setup key into it</span><code>' + esc(groups(key)) + '</code></p>'
      : '<div class="enroll-qr"><img src="' + esc(svgSrc(f.totp.qr_code)) + '" width="176" height="176" alt="QR code to add Sunstead Studio to your authenticator app">' +
        '<div><p>Scan this with your authenticator app.</p><p class="small muted">Can\'t scan it? Type this setup key into the app instead.</p>' +
        '<p class="setup-key"><code>' + esc(groups(key)) + '</code></p><button type="button" class="linkbtn" data-copy-key>Copy setup key</button></div></div>';
    el.innerHTML = '<' + h + ' class="auth-title" tabindex="-1">Set up two-step sign-in</' + h + '>' +
      '<p class="muted auth-lead">Each time you sign in, you\'ll also type a 6-digit code from an app on your phone. A stolen password alone won\'t open your account.</p>' +
      '<ol class="enroll-steps">' +
        '<li><' + sub + ' class="step-title">Add Sunstead to an authenticator app</' + sub + '><p class="small muted">Any authenticator app works, like Google Authenticator, Microsoft Authenticator or 1Password. No app yet? Install one first, then come back.</p>' + connect + '</li>' +
        '<li><' + sub + ' class="step-title">Type the code the app shows</' + sub + '>' + codeForm({ button: 'Turn on two-step sign-in' }) + '</li>' +
      '</ol>' +
      (o.required ? '' : '<div class="auth-alt"><button type="button" class="linkbtn" data-cancel>Not now</button></div>');
    el.querySelectorAll('[data-copy-key]').forEach(function (b) { b.addEventListener('click', function () { copy(key, b); }); });
    var cancel = el.querySelector('[data-cancel]');
    if (cancel) cancel.addEventListener('click', function () { abandon(f.id); if (o.cancel) o.cancel(); });
    wire(el.querySelector('form'), async function (code) {
      var r = await SS.api('auth-mfa', { action: 'verify', factor_id: f.id, code: code, purpose: 'enroll' });
      if (!r.ok) return errorText(r);
      await adopt(r.data.session);
      if (o.onStep) o.onStep('codes');
      codesView(el, r.data.backup_codes || [], { h: h, done: o.done });
      return null;
    }, { code: true, check: codeCheck, busy: 'Turning it on…' });
    var t = el.querySelector('.auth-title'); if (t) t.focus();
    return f.id;
  }
  function abandon(factorId) { if (factorId) SS.client.auth.mfa.unenroll({ factorId: factorId }).catch(function () {}); }

  // The setup in the portal's dialog. Resolves true once two-step sign-in is on.
  function enrollDialog(o) {
    o = o || {};
    return new Promise(function (resolve) {
      var on = false, finished = false, pending = null;
      SS.openDialog('<div class="enroll"></div>', function (dialog, close) {
        var el = dialog.querySelector('.enroll');
        if (o.intro) {
          el.innerHTML = '<h2 class="auth-title">' + esc(o.intro.title) + '</h2><p class="muted auth-lead">' + esc(o.intro.text) + '</p>' +
            '<div class="actions"><button type="button" class="btn" data-go>Set it up now</button><button type="button" class="btn btn-ghost" data-later>Not now</button></div>';
          el.querySelector('[data-go]').addEventListener('click', run);
          el.querySelector('[data-later]').addEventListener('click', function () { close(); });
        } else run();
        async function run() {
          pending = await enroll(el, {
            h: 'h2',
            onStep: function () { on = true; },
            done: function () { finished = true; close(); },
            cancel: function () { close(); }
          });
        }
      }, function () {
        if (!on) abandon(pending);
        if (on && !finished && window.SSShell) window.SSShell.toast('Two-step sign-in is on. If you didn\'t save the backup codes, make new ones in Account.', 'ok');
        resolve(on);
      });
    });
  }

  /* ---------------- "Confirm it's you" ---------------- */
  var freshUntil = 0;
  function noteFresh(until) { var t = Date.parse(until || ''); if (t) freshUntil = t; }
  // Asks for the code (or the password, for accounts without two-step). Resolves true once the server has it.
  function stepUp(method) {
    var totp = method === 'totp';
    return new Promise(function (resolve) {
      var done = false;
      var html = '<h2>Confirm it\'s you</h2><p class="muted dlg-lead">' + (totp ? 'Type the 6-digit code from your authenticator app.' : 'Type your password again.') + ' This covers changes for the next 10 minutes.</p>' +
        (totp ? codeForm({ button: 'Confirm' }) : textForm({ label: 'Password', name: 'password', type: 'password', autocomplete: 'current-password', button: 'Confirm' }));
      SS.openDialog(html, function (dialog, close) {
        var form = dialog.querySelector('form');
        var input = wire(form, async function (value) {
          var body = { action: 'step_up' };
          if (totp) { var fs = await verifiedFactors(); body.code = value; body.factor_id = fs[0] && fs[0].id; } else body.password = value;
          var r = await SS.api('account-security', body);
          if (!r.ok) return errorText(r);
          if (r.data.session) await adopt(r.data.session);
          noteFresh(r.data.until);
          done = true; close(); resolve(true);
          return null;
        }, totp ? { code: true, check: codeCheck } : { check: function (v) { return v ? null : 'Type your password.'; } });
        input.focus();
      }, function () { if (!done) resolve(false); });
    });
  }
  // Before opening a form for a sensitive change: ask now, not after they have typed it all.
  async function fresh(method) {
    if (freshUntil > Date.now() + 20000) return true;
    return stepUp(method || 'password');
  }
  // Runs a call; if the server asks for a fresh confirmation, asks once and runs it again.
  async function guarded(call) {
    var r = await call();
    if (r && r.status === 403 && r.data && r.data.step_up) {
      if (!(await stepUp(r.data.step_up))) return { ok: false, status: 0, data: { error: 'cancelled' }, cancelled: true };
      r = await call();
    }
    return r;
  }

  /* ---------------- status ---------------- */
  async function status() {
    var r = await SS.api('account-security', null, 'GET');
    if (!r.ok) return null;
    if (r.data && r.data.step_up) noteFresh(r.data.step_up.until);
    return r.data;
  }

  /* ---------------- dashboard banners ---------------- */
  function docsName(docs) {
    var t = docs.indexOf('terms') !== -1, p = docs.indexOf('privacy') !== -1;
    return t && p ? 'Terms of Service and Privacy Policy' : t ? 'Terms of Service' : 'Privacy Policy';
  }
  function lastDay(iso) { return day(new Date(Date.parse(iso) - 1).toISOString()); }
  function legalBody(st, blocking) {
    var ck = nid('agree');
    var lead = blocking
      ? 'Please read the updated ' + esc(docsName(st.legal.docs)) + ' and agree to keep using your dashboard. Your website and lead alerts keep running either way.'
      : 'They now spell out that your business and lead data are yours, which services process it, and when it\'s deleted. Please read them and agree by ' + esc(lastDay(st.legal.blockFrom)) + '.';
    return '<p class="tbanner-lead">' + lead + '</p>' +
      '<p class="tbanner-links"><a class="link" href="/terms.html" target="_blank" rel="noopener">Terms of Service<span class="sr-only"> (opens in a new tab)</span></a><a class="link" href="/privacy.html" target="_blank" rel="noopener">Privacy Policy<span class="sr-only"> (opens in a new tab)</span></a></p>' +
      '<form class="tbanner-form" novalidate><label class="checkline" for="' + ck + '"><input type="checkbox" id="' + ck + '" required><span>' + esc(REACCEPT_TEXT) + '</span></label>' +
      '<button class="btn btn-sm" type="submit">Accept</button><div class="notice warn" role="alert" hidden></div></form>';
  }
  function wireLegal(scope, onDone) {
    var form = scope.querySelector('.tbanner-form'), box = form.querySelector('input'), btn = form.querySelector('button'), msg = form.querySelector('.notice');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!box.checked) { say(msg, 'Tick the box to agree, then press Accept.'); box.focus(); return; }
      btn.disabled = true; btn.textContent = 'Saving…';
      var r = await SS.api('account-security', { action: 'legal_accept', agree: true });
      btn.disabled = false; btn.textContent = 'Accept';
      if (!r.ok) { say(msg, 'That didn\'t save. Try again in a moment.'); return; }
      onDone();
    });
  }
  // The portal shows only this once the 30 days are up, until they agree.
  function legalBlock(host, st, onDone) {
    var mark = document.getElementById('brandMark');
    host.innerHTML = '<p class="tblock-brand">' + (mark ? '<span class="brand-mark" aria-hidden="true">' + mark.innerHTML + '</span>' : '') + '<span>Sunstead Studio</span></p>' +
      '<section class="panel tblock" aria-labelledby="tblockH"><h1 id="tblockH">Our ' + esc(docsName(st.legal.docs)) + ' changed</h1>' + legalBody(st, true) +
      '<div class="tblock-foot"><p class="small muted">Questions first? Email <a class="link" href="mailto:' + esc(SUPPORT) + '">' + esc(SUPPORT) + '</a></p><button type="button" class="btn btn-ghost btn-sm" data-out>Sign out</button></div></section>' +
      '<p class="foot-note site-credit"><a class="link" href="https://sunsteadstudio.com">Site by Sunstead Studio</a></p>';
    // Only the agreement: no menu or tabs that lead nowhere.
    document.body.classList.add('trust-blocked');
    wireLegal(host, onDone);
    host.querySelector('[data-out]').addEventListener('click', async function () { await SS.client.auth.signOut(); location.replace('/portal/index.html'); });
  }
  function banners(host, st) {
    if (!host || !st) return;
    var out = [];
    if (st.legal && st.legal.needed && !st.legal.blocking) {
      out.push('<section class="tbanner" data-banner="legal" aria-labelledby="tbLegalH"><div class="tbanner-text"><h2 id="tbLegalH">We updated our ' + esc(docsName(st.legal.docs)) + '</h2>' + legalBody(st, false) + '</div></section>');
    }
    // One banner at a time: the agreement first; the two-step offer waits until it's accepted.
    if (!out.length && st.nudge === 'monthly') {
      out.push('<section class="tbanner is-quiet" data-banner="mfa" aria-labelledby="tbMfaH"><div class="tbanner-text"><h2 id="tbMfaH">Turn on two-step sign-in</h2>' +
        '<p class="tbanner-lead">A 6-digit code from your phone at each sign-in keeps your leads and billing safe if your password ever leaks. Setup takes about a minute.</p></div>' +
        '<div class="actions tbanner-actions"><button type="button" class="btn btn-sm" data-mfa-on>Turn it on</button><button type="button" class="btn btn-ghost btn-sm" data-mfa-later>Not now</button></div></section>');
    }
    host.innerHTML = out.join('');
    host.hidden = !out.length;
    var legal = host.querySelector('[data-banner="legal"]');
    if (legal) wireLegal(legal, function () {
      if (window.SSShell) window.SSShell.toast('Thanks. Your agreement is saved.', 'ok');
      st.legal = { needed: false, docs: [], blocking: false };
      banners(host, st);
    });
    var mfa = host.querySelector('[data-banner="mfa"]');
    if (mfa) {
      mfa.querySelector('[data-mfa-on]').addEventListener('click', async function () {
        if (await enrollDialog()) { mfa.remove(); host.hidden = !host.children.length; document.dispatchEvent(new CustomEvent('ss:security')); }
      });
      mfa.querySelector('[data-mfa-later]').addEventListener('click', function () {
        SS.api('account-security', { action: 'nudge_dismiss' });
        mfa.remove(); host.hidden = !host.children.length;
      });
    }
    // The first sign-in gets the offer as a sheet once (not over the agreement banner).
    if (st.nudge === 'first' && !out.length) {
      SS.api('account-security', { action: 'nudge_dismiss' });
      enrollDialog({ intro: { title: 'Protect your account with a code', text: 'Two-step sign-in asks for a 6-digit code from your phone each time you sign in, so a stolen password alone can\'t open your leads or billing. Setup takes about a minute. You can also do it later from Account.' } })
        .then(function (on) { if (on) document.dispatchEvent(new CustomEvent('ss:security')); });
    }
  }

  /* ---------------- Security panel ---------------- */
  // host: an element to fill. st: status(). o.onChange(): after anything changed (re-read the status).
  function security(host, st, o) {
    o = o || {};
    var m = st.mfa || {}, method = st.step_up && st.step_up.method;
    var adminLocked = st.admin && st.admin.is_admin && st.admin.mfa_required;
    var factor = (m.factors || [])[0];
    var mfaMeta = m.enrolled
      ? 'On. Authenticator app added ' + esc(day(factor && factor.created_at)) + '. ' + m.backup_left + ' backup ' + (m.backup_left === 1 ? 'code' : 'codes') + ' left.'
      : 'Off. Turn it on so a stolen password alone can\'t open your account.';
    host.innerHTML = '<ul class="sec-rows">' +
      '<li class="sec-row"><div class="sec-main"><b>Two-step sign-in</b><span class="sec-meta">' + mfaMeta + '</span>' +
        (adminLocked ? '<span class="sec-meta">Required for owner accounts, so it can\'t be turned off here.</span>' : '') + '</div>' +
        '<div class="sec-act">' + (m.enrolled
          ? '<button type="button" class="btn btn-ghost btn-sm" data-sec="codes">New backup codes</button>' + (adminLocked ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-sec="off">Turn off</button>')
          : '<button type="button" class="btn btn-sm" data-sec="on">Turn on</button>') + '</div></li>' +
      '<li class="sec-row"><div class="sec-main"><b>Password</b><span class="sec-meta">At least 8 characters. We email you when it changes.</span></div>' +
        '<div class="sec-act"><button type="button" class="btn btn-ghost btn-sm" data-sec="password">Change password</button></div></li>' +
      '<li class="sec-row"><div class="sec-main"><b>Sign-in email</b><span class="sec-meta sec-email">' + esc(st.email || '') + '</span></div>' +
        '<div class="sec-act"><button type="button" class="btn btn-ghost btn-sm" data-sec="email">Change email</button></div></li>' +
    '</ul>';
    host.querySelectorAll('[data-sec]').forEach(function (b) {
      b.addEventListener('click', function () { act(b.getAttribute('data-sec')); });
    });
    var changed = function () { if (o.onChange) o.onChange(); document.dispatchEvent(new CustomEvent('ss:security')); };
    function toast(t, k) { if (window.SSShell) window.SSShell.toast(t, k); }

    async function act(what) {
      if (what === 'on') { if (await enrollDialog()) changed(); return; }
      if (!(await fresh(method))) return;
      if (what === 'codes') {
        var r = await guarded(function () { return SS.api('account-security', { action: 'backup_regenerate' }); });
        if (r.cancelled) return;
        if (!r.ok) { toast(limited(r) || 'New codes weren\'t made. Try again in a moment.', 'warn'); return; }
        SS.openDialog('<div class="enroll"></div>', function (dialog, close) {
          codesView(dialog.querySelector('.enroll'), r.data.backup_codes || [], { h: 'h2', done: close });
        }, changed);
        return;
      }
      if (what === 'off') {
        SS.openDialog('<h2>Turn off two-step sign-in?</h2><p class="muted dlg-lead">Your account will be protected by your password alone, and your backup codes stop working.</p>' +
          '<div class="actions"><button type="button" class="btn btn-danger" data-yes>Turn it off</button><button type="button" class="btn btn-ghost" data-no>Keep it on</button></div><div class="notice warn" role="alert" hidden style="margin-top:0.75rem"></div>', function (dialog, close) {
          dialog.querySelector('[data-no]').addEventListener('click', function () { close(); });
          dialog.querySelector('[data-yes]').addEventListener('click', async function () {
            this.disabled = true;
            var yes = this;
            var r = await guarded(function () { return SS.api('account-security', { action: 'mfa_disable', factor_id: factor && factor.id }); });
            if (r.cancelled) { yes.disabled = false; return; }
            if (!r.ok) { yes.disabled = false; say(dialog.querySelector('.notice'), limited(r) ? limited(r) : r.data.error === 'admin_requires_mfa' ? 'Owner accounts need two-step sign-in while the requirement is on.' : 'It didn\'t turn off. Try again in a moment.'); return; }
            await SS.client.auth.refreshSession();
            close(); toast('Two-step sign-in is off. We emailed you to confirm.', 'ok'); changed();
          });
        });
        return;
      }
      if (what === 'password') {
        var a = nid('pw'), b2 = nid('pw');
        SS.openDialog('<h2>Change password</h2><form class="form dlg-form" novalidate>' +
          '<div class="field"><label for="' + a + '">New password</label><input id="' + a + '" name="new_password" type="password" autocomplete="new-password" minlength="8" required><span class="hint">At least 8 characters.</span></div>' +
          '<div class="field"><label for="' + b2 + '">Type it again</label><input id="' + b2 + '" name="new_password_again" type="password" autocomplete="new-password" minlength="8" required></div>' +
          '<div class="notice warn" role="alert" hidden></div><button class="btn btn-block" type="submit">Save password</button></form>', function (dialog, close) {
          var form = dialog.querySelector('form'), msg = form.querySelector('.notice'), btn = form.querySelector('button');
          dialog.querySelector('#' + a).focus();
          form.addEventListener('submit', async function (e) {
            e.preventDefault();
            var p1 = dialog.querySelector('#' + a).value, p2 = dialog.querySelector('#' + b2).value;
            dialog.querySelector('#' + a).closest('.field').classList.toggle('bad', p1.length < 8);
            dialog.querySelector('#' + b2).closest('.field').classList.toggle('bad', p1 !== p2);
            if (p1.length < 8) { say(msg, 'Use at least 8 characters.'); return; }
            if (p1 !== p2) { say(msg, 'The two passwords don\'t match. Type the same one twice.'); return; }
            btn.disabled = true; btn.textContent = 'Saving…';
            var r = await guarded(function () { return SS.api('account-security', { action: 'password', password: p1 }); });
            btn.disabled = false; btn.textContent = 'Save password';
            if (r.cancelled) return;
            if (!r.ok) { say(msg, limited(r) ? limited(r) : r.data.error === 'weak_password' ? 'That password is too easy to guess. Try a longer one.' : 'That didn\'t save. Try again in a moment.'); return; }
            close(); toast('Password changed. We emailed you to confirm.', 'ok');
          });
        });
        return;
      }
      if (what === 'email') {
        var e1 = nid('em');
        SS.openDialog('<h2>Change sign-in email</h2><p class="muted dlg-lead">We send a confirmation link to the new address. Your sign-in email changes once you open it.</p><form class="form dlg-form" novalidate>' +
          '<div class="field"><label for="' + e1 + '">New email</label><input id="' + e1 + '" name="email" type="email" autocomplete="email" spellcheck="false" required></div>' +
          '<div class="notice warn" role="alert" hidden></div><button class="btn btn-block" type="submit">Send confirmation link</button></form>', function (dialog, close) {
          var form = dialog.querySelector('form'), msg = form.querySelector('.notice'), btn = form.querySelector('button'), input = dialog.querySelector('#' + e1);
          input.focus();
          form.addEventListener('submit', async function (e) {
            e.preventDefault();
            var v = input.value.trim().toLowerCase();
            input.closest('.field').classList.toggle('bad', !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { say(msg, 'Type a full email address, like you@yourbusiness.com.'); return; }
            btn.disabled = true; btn.textContent = 'Sending…';
            var r = await guarded(function () { return SS.api('account-security', { action: 'email', email: v }); });
            btn.disabled = false; btn.textContent = 'Send confirmation link';
            if (r.cancelled) return;
            if (!r.ok) { say(msg, limited(r) ? limited(r) : r.data.error === 'email_taken' ? 'That email already has a Sunstead account.' : r.data.error === 'bad_email' ? 'Type a different address from the one you use now.' : 'That didn\'t send. Try again in a moment.'); return; }
            form.outerHTML = '<div class="notice ok" role="status">Check <b>' + esc(v) + '</b> for the confirmation link. If a link also comes to your current address, open both.</div><div class="actions" style="margin-top:1rem"><button type="button" class="btn" data-ok>Done</button></div>';
            var ok = dialog.querySelector('[data-ok]');
            ok.addEventListener('click', function () { close(); });
            ok.focus();
          });
        });
      }
    }
  }

  window.SSTrust = {
    adopt: adopt, needsCode: needsCode, verifiedFactors: verifiedFactors, signinStep: signinStep, enroll: enroll, enrollDialog: enrollDialog,
    codesView: codesView, stepUp: stepUp, fresh: fresh, guarded: guarded, limited: limited, status: status, banners: banners, legalBlock: legalBlock,
    security: security, errorText: errorText, day: day, download: download
  };
})();
