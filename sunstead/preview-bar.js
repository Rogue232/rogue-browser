/* Sunstead Studio: the free-preview bar.

   On a client's preview:   <script src="https://sunsteadstudio.com/preview-bar.js" data-preview="TOKEN" async></script>
   On sunsteadstudio.com:   /preview/?p=TOKEN  (the page loads this file with data-preview-page)

   The bar sits at the bottom of the preview with two buttons. "Approve & launch" opens one Stripe
   checkout with the client's address filled in (no signup first); the charge, and the Terms box,
   happen on Stripe's page. "Request changes" opens a text box that goes to the studio inbox with
   reply-to set to the client. The preview is free: nothing on this bar charges anything.

   The bar asks the server what the token is for and draws nothing unless that preview is open, so a
   leftover script tag does nothing after the site is paid for or the preview is withdrawn. It lives in
   a shadow root, so the preview's own styles can't change it and its styles can't leak out. Sizes are
   in em on a root size that grows with the window (the preview's own font size is unknown).
   No cookies, no tracking, no storage beyond "hidden for this tab". */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script || window.__sunsteadPreviewBar) return;
  window.__sunsteadPreviewBar = true;

  var pageMode = script.hasAttribute('data-preview-page');
  var token = pageMode ? (new URLSearchParams(location.search).get('p') || '') : (script.getAttribute('data-preview') || '');
  token = String(token).trim().toLowerCase();
  var origin;
  try { origin = new URL(script.src, location.href).origin; } catch (e) { origin = 'https://sunsteadstudio.com'; }
  var API = origin + '/.netlify/functions/preview';
  var SITE = 'https://sunsteadstudio.com';

  var card = pageMode ? document.querySelector('[data-preview-card]') : null;
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k]; else if (k === 'class') n.className = attrs[k]; else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function cardSay(title, text, link) {
    if (!card) return;
    card.textContent = '';
    card.appendChild(el('h2', { class: 'pv-card__h', text: title }));
    if (text) card.appendChild(el('p', { text: text }));
    if (link) card.appendChild(el('p', { class: 'btn-row' }, [el('a', { class: 'btn btn--primary', href: link[0], text: link[1] })]));
  }
  if (!/^[a-f0-9]{32}$/.test(token)) {
    cardSay('This preview link isn’t complete', 'Open the link from our email again. If it still doesn’t work, reply to that email and we’ll send a new one.');
    return;
  }

  function call(method, body) {
    var opts = { method: method, headers: {}, credentials: 'omit', cache: 'no-store' };
    if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(method === 'GET' ? API + '?p=' + encodeURIComponent(token) : API, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, status: res.status, data: data || {} }; });
    }, function () { return { ok: false, status: 0, data: { error: 'That didn’t go through. Check your connection and try again.' } }; });
  }

  var CSS = [
    ':host{all:initial;position:fixed;left:0;right:0;bottom:0;z-index:2147483000;display:block;font-size:clamp(16px,calc(9.5px + .42vw),22px);font-family:"Hanken Grotesk",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;line-height:1.45;color:#292420;-webkit-text-size-adjust:100%;text-size-adjust:100%}',
    '*,*::before,*::after{box-sizing:border-box}',
    '[hidden]{display:none!important}',
    '.bar{background:#faf3e3;border-top:1px solid #dccfb3;box-shadow:0 -.5em 1.6em rgba(41,36,32,.13);padding-bottom:env(safe-area-inset-bottom,0px);transform:translateY(0);opacity:1;transition:transform .26s cubic-bezier(.23,1,.32,1),opacity .2s ease}',
    '.bar.is-in{transform:translateY(100%);opacity:0}',
    '.stripe{height:4px;background:linear-gradient(90deg,#2ca6be 0 25%,#2fb3a1 25% 50%,#f2c230 50% 75%,#e86a2c 75% 100%)}',
    '.in{display:flex;align-items:center;gap:1em 1.6em;padding:.9em max(clamp(20px,3vw,6em),env(safe-area-inset-right,0px)) .9em max(clamp(20px,3vw,6em),env(safe-area-inset-left,0px))}',
    '.txt{flex:1 1 auto;min-width:0;display:grid;gap:.1em}',
    '.top{display:flex;flex-wrap:wrap;align-items:center;gap:0 1.4em}',
    'p{margin:0}',
    '.t1{font-size:1em}',
    '.t1 b{font-weight:600}',
    '.t2{font-size:.9em;color:#57504a;max-width:86ch}',
    '.more{flex:none;appearance:none;background:none;border:0;padding:0;margin:0;min-height:44px;font:inherit;font-size:.9em;font-weight:500;color:#165f55;text-decoration:underline;text-underline-offset:.2em;cursor:pointer;display:inline-flex;align-items:center;gap:.4em;border-radius:.3em}',
    '.more svg{width:.8em;height:.8em;transition:transform .2s cubic-bezier(.23,1,.32,1)}',
    '.more[aria-expanded="true"] svg{transform:rotate(180deg)}',
    '.acts{flex:none;display:flex;gap:.6em;align-items:center}',
    '.btn{appearance:none;font:inherit;font-weight:600;font-size:1em;line-height:1.2;min-height:max(44px,2.9em);padding:.55em 1.25em;border-radius:.6em;border:1px solid #1d7f71;background:#1d7f71;color:#fff;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:.5em;text-decoration:none;transition:background-color .15s ease,border-color .15s ease,transform .14s cubic-bezier(.23,1,.32,1)}',
    '.btn.ghost{background:#fffdf7;color:#292420;border-color:#c9bb9c}',
    '.btn:active{transform:scale(.97)}',
    '.btn,.x,.more{touch-action:manipulation;-webkit-tap-highlight-color:transparent}',
    '@media (hover:hover) and (pointer:fine){.btn:not([disabled]):hover{background:#165f55;border-color:#165f55}.btn.ghost:not([disabled]):hover{background:#f4ecd8;border-color:#a8977a}.x:hover{background:#efe6d0}.more:hover{text-decoration-thickness:2px}}',
    '.btn[disabled]{opacity:.62;cursor:default;transform:none}',
    '.x{appearance:none;flex:none;width:44px;height:44px;min-width:2.4em;min-height:2.4em;border-radius:50%;border:1px solid transparent;background:none;color:#57504a;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font:inherit}',
    '.x svg{width:1.05em;height:1.05em}',
    ':focus{outline:none}',
    ':focus-visible{outline:3px solid #165f55;outline-offset:2px}',
    '.panel{border-bottom:1px solid #e6dcc3;padding:1em clamp(20px,3vw,6em) .9em;display:grid;gap:.45em;font-size:.94em;color:#3f3934;max-height:50vh;overflow:auto;overscroll-behavior:contain}',
    '.panel p{max-width:92ch}',
    '.panel .lead{color:#292420;font-weight:600}',
    '.panel .fine{font-size:.92em;color:#57504a}',
    '.panel a{color:#165f55;text-underline-offset:.2em}',
    '.msg{margin:0;padding:.7em clamp(20px,3vw,6em);background:#fbe7db;color:#6b2d10;border-bottom:1px solid #edc5ad;font-size:.94em;font-weight:500}',
    '.msg.ok{background:#e3f2ee;color:#14524a;border-bottom-color:#b9dcd4}',
    '.sheet{padding:1em clamp(20px,3vw,6em) 1em;display:grid;gap:.7em}',
    '.sheet-head{display:flex;align-items:flex-start;justify-content:space-between;gap:1em}',
    '.sheet h2{margin:0;font-size:1.15em;font-weight:600;line-height:1.25}',
    '.sheet .help{font-size:.92em;color:#57504a;margin-top:.2em}',
    '.due{font-size:1.05em;line-height:1.4;color:#292420;max-width:66ch}',
    '.due.lead{font-weight:600}',
    '.sheet h2:focus{outline:none}',
    '.sheet label{font-size:.92em;font-weight:500}',
    'textarea{display:block;width:100%;max-width:60em;min-height:7.2em;max-height:34vh;resize:vertical;font:inherit;font-size:max(16px,1em);line-height:1.45;color:#292420;background:#fff;border:1px solid #b9ab8c;border-radius:.5em;padding:.65em .8em}',
    'textarea:focus-visible{outline-offset:0}',
    '.field{display:grid;gap:.35em}',
    '.field.bad textarea{border-color:#b4501c}',
    '.err{font-size:.9em;font-weight:500;color:#9a3d10}',
    '.count{font-size:.85em;color:#57504a;font-variant-numeric:tabular-nums}',
    '.hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}',
    '.pill{position:fixed;right:clamp(12px,2vw,3em);bottom:calc(clamp(12px,2vw,2em) + env(safe-area-inset-bottom,0px));box-shadow:0 .4em 1.4em rgba(41,36,32,.22)}',
    '@media (max-width:899px){.in{flex-wrap:wrap;padding:.8em 20px .85em;gap:.6em}.txt{flex-basis:calc(100% - 52px)}.t2{display:none}.acts{order:3;flex:1 1 100%}.acts .btn{flex:1 1 0;padding-left:.6em;padding-right:.6em;min-width:0}.x{order:2;margin:-.3em -.5em 0 0}.panel,.sheet{padding-left:20px;padding-right:20px}.msg{padding-left:20px;padding-right:20px}.sheet .acts{flex:none}.sheet .acts .btn{flex:1 1 0}}',
    '@media (min-width:900px){.panel .dup{display:none}}',
    '@media (max-width:380px){.acts .btn{font-size:.94em;white-space:normal}}',
    '@media (prefers-reduced-motion:reduce){.bar,.btn,.more svg{transition:none}}',
    '@media (forced-colors:active){.btn{border:1px solid ButtonText}.stripe{forced-color-adjust:none}}'
  ].join('');
  var SVG = 'http://www.w3.org/2000/svg';
  function icon(d, width) {
    var svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', width);
    svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', d); svg.appendChild(path);
    return svg;
  }
  var ICON_X = 'M6 6l12 12M18 6L6 18', ICON_UP = 'M6 15l6-6 6 6';

  var host, root, bar, view, basePad = null, ro = null;
  var HIDE_KEY = 'sunstead-preview-bar-hidden';
  function remember(v) { try { if (v) sessionStorage.setItem(HIDE_KEY, '1'); else sessionStorage.removeItem(HIDE_KEY); } catch (e) { /* private mode */ } }
  function wasHidden() { try { return sessionStorage.getItem(HIDE_KEY) === '1'; } catch (e) { return false; } }

  // Keeps the preview's own last lines clear of the bar.
  function spacer() {
    if (!document.body) return;
    if (basePad === null) basePad = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
    var h = bar && !bar.hidden ? Math.ceil(bar.getBoundingClientRect().height) : 0;
    document.body.style.paddingBottom = (basePad + h) + 'px';
    // a link focused at the foot of the page scrolls clear of the bar
    document.documentElement.style.scrollPaddingBottom = h ? h + 'px' : '';
  }

  function mount() {
    host = document.createElement('div');
    host.setAttribute('data-sunstead-preview-bar', '');
    root = host.attachShadow({ mode: 'open' });
    root.appendChild(el('style', { text: CSS }));
    document.body.appendChild(host);
  }

  function costLines(w, dup) {
    return [
      el('p', { class: 'lead' + (dup ? ' dup' : ''), text: w.today }), el('p', { class: dup ? 'dup' : '', text: w.then }),
      el('p', { text: w.after }),
      el('p', { class: 'fine', text: 'Approving opens Stripe’s secure checkout. You see the total there and accept the Terms before anything is charged.' })
    ];
  }

  function draw(v) {
    view = v;
    var w = v.words || {};
    var approveLabel = v.filesOnly ? 'Approve & pay' : 'Approve & launch';
    var msg = el('p', { class: 'msg', role: 'alert', hidden: true });
    var panel = el('div', { class: 'panel', id: 'ssMore', hidden: true }, costLines(w, true).concat([
      el('p', { class: 'fine' }, [el('a', { href: SITE, target: '_blank', rel: 'noopener', text: 'Site by Sunstead Studio' })])
    ]));
    var more = el('button', { class: 'more', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'ssMore' }, ['Price and what happens next', icon(ICON_UP, '2.4')]);
    var note = v.status === 'changes_requested' ? 'We have your changes. We’ll email you when the new version is ready.'
      : v.status === 'approved' ? 'Checkout was opened but not finished. Nothing was charged.' : 'Nothing is charged until you approve it.';
    var changesBtn = el('button', { class: 'btn ghost', type: 'button', text: 'Request changes' });
    var approveBtn = el('button', { class: 'btn', type: 'button', text: approveLabel });
    var hideBtn = pageMode ? null : el('button', { class: 'x', type: 'button', 'aria-label': 'Hide this bar' }, [icon(ICON_X, '2')]);
    var row = el('div', { class: 'in' }, [
      el('div', { class: 'txt' }, [
        el('div', { class: 'top' }, [el('p', { class: 't1' }, [el('b', { text: 'Your free preview. ' }), note]), more]),
        el('p', { class: 't2', text: (w.today || '') + ' ' + (w.then || '') })
      ]),
      el('div', { class: 'acts' }, [changesBtn, approveBtn]),
      hideBtn
    ]);

    // The change-request form takes the bar's place while it is open.
    var ta = el('textarea', { id: 'ssChanges', name: 'message', rows: '4', maxlength: '2000', 'aria-describedby': 'ssHelp ssErr ssCount', required: true });
    var hp = el('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    var err = el('span', { class: 'err', id: 'ssErr', hidden: true });
    var count = el('span', { class: 'count', id: 'ssCount', text: '0 of 2,000' });
    var sendBtn = el('button', { class: 'btn', type: 'submit', text: 'Send changes' });
    var cancelBtn = el('button', { class: 'btn ghost', type: 'button', text: 'Cancel' });
    var fieldEl = el('div', { class: 'field' }, [el('label', { for: 'ssChanges', text: 'Your changes' }), ta, err, count]);
    var sheet = el('form', { class: 'sheet', novalidate: true, hidden: true, 'aria-labelledby': 'ssSheetH' }, [
      el('div', { class: 'sheet-head' }, [
        el('div', {}, [el('h2', { id: 'ssSheetH', text: 'What should we change?' }), el('p', { class: 'help', id: 'ssHelp', text: 'Tell us in your own words. We reply by email, and your preview stays free.' })])
      ]),
      fieldEl,
      el('div', { class: 'hp', 'aria-hidden': 'true' }, [el('label', {}, ['Leave this empty', hp])]),
      el('div', { class: 'acts' }, [cancelBtn, sendBtn])
    ]);

    // The approve step: what is due today and how the plan renews, the same size, right above the button that opens checkout.
    var goBtn = el('button', { class: 'btn', type: 'button', text: 'Continue to checkout' });
    var backBtn = el('button', { class: 'btn ghost', type: 'button', text: 'Back' });
    var confirmH = el('h2', { id: 'ssConfirmH', tabindex: '-1', text: 'Before you pay' });
    var confirm = el('div', { class: 'sheet', role: 'group', hidden: true, 'aria-labelledby': 'ssConfirmH' }, [
      confirmH,
      el('p', { class: 'due lead', text: w.today }),
      el('p', { class: 'due', text: w.renew }),
      el('p', { class: 'help', text: 'Next is Stripe’s secure checkout. You accept the Terms there before anything is charged.' }),
      el('div', { class: 'acts' }, [backBtn, goBtn])
    ]);

    bar = el('div', { class: 'bar is-in', role: 'region', 'aria-label': 'Your free preview from Sunstead Studio' }, [el('div', { class: 'stripe' }), msg, panel, row, sheet, confirm]);
    var pill = el('button', { class: 'btn pill', type: 'button', hidden: true, text: 'Approve or request changes' });
    root.appendChild(bar); root.appendChild(pill);

    function say(text, ok) { msg.textContent = text || ''; msg.className = 'msg' + (ok ? ' ok' : ''); msg.hidden = !text; spacer(); }
    function busy(btn, on, label) {
      if (on) { btn.setAttribute('data-label', btn.textContent); btn.textContent = label; btn.disabled = true; }
      else { btn.textContent = btn.getAttribute('data-label') || btn.textContent; btn.disabled = false; }
    }
    function fieldError(text) { err.textContent = text || ''; err.hidden = !text; fieldEl.className = 'field' + (text ? ' bad' : ''); if (text) ta.setAttribute('aria-invalid', 'true'); else ta.removeAttribute('aria-invalid'); }

    more.addEventListener('click', function () {
      var open = more.getAttribute('aria-expanded') !== 'true';
      more.setAttribute('aria-expanded', String(open)); panel.hidden = !open; spacer();
    });
    function openSheet() { say(''); row.hidden = true; panel.hidden = true; more.setAttribute('aria-expanded', 'false'); sheet.hidden = false; spacer(); ta.focus(); }
    function closeSheet(focusBack) { sheet.hidden = true; row.hidden = false; fieldError(''); spacer(); if (focusBack) changesBtn.focus(); }
    changesBtn.addEventListener('click', openSheet);
    cancelBtn.addEventListener('click', function () { closeSheet(true); });
    sheet.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); closeSheet(true); } });
    ta.addEventListener('input', function () { count.textContent = ta.value.length.toLocaleString('en-US') + ' of 2,000'; if (!err.hidden) fieldError(''); });

    sheet.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = ta.value.trim();
      if (text.length < 10) { fieldError('Tell us what to change, in a sentence or two.'); ta.focus(); return; }
      busy(sendBtn, true, 'Sending…'); cancelBtn.disabled = true;
      call('POST', { p: token, action: 'changes', message: text, website: hp.value }).then(function (r) {
        busy(sendBtn, false); cancelBtn.disabled = false;
        if (!r.ok) {
          if (r.data.fields && r.data.fields.message) { fieldError(r.data.error); ta.focus(); } else say(r.data.error || 'That didn’t send. Please try again in a moment.');
          return;
        }
        ta.value = ''; count.textContent = '0 of 2,000';
        closeSheet(false);
        row.querySelector('.t1').lastChild.textContent = 'We have your changes. We’ll email you when the new version is ready.';
        say('Sent. We’ll email you when the new version is ready. Your preview stays free.', true);
        changesBtn.focus();
        if (card) fillCard(Object.assign({}, v, { status: 'changes_requested' }));
      });
    });

    function openConfirm() { say(''); row.hidden = true; panel.hidden = true; more.setAttribute('aria-expanded', 'false'); confirm.hidden = false; spacer(); confirmH.focus(); }
    function closeConfirm(focusBack) { confirm.hidden = true; row.hidden = false; spacer(); if (focusBack) approveBtn.focus(); }
    function goPay(btn) {
      say(''); busy(btn, true, 'Opening checkout…'); backBtn.disabled = true; changesBtn.disabled = true;
      call('POST', { p: token, action: 'approve' }).then(function (r) {
        if (r.ok && r.data.url && /^https:\/\//.test(r.data.url)) { location.assign(r.data.url); return; }
        busy(btn, false); backBtn.disabled = false; changesBtn.disabled = false;
        say(r.data.error || 'Checkout couldn’t be opened, and nothing was charged. Please try again in a moment.');
      });
    }
    approveBtn.addEventListener('click', function () { if (w.renew) openConfirm(); else goPay(approveBtn); });
    goBtn.addEventListener('click', function () { goPay(goBtn); });
    backBtn.addEventListener('click', function () { closeConfirm(true); });
    confirm.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); closeConfirm(true); } });
    // Coming back from Stripe with the back button restores the page from memory: wake the buttons.
    window.addEventListener('pageshow', function (e) { if (e.persisted) { busy(goBtn, false); busy(approveBtn, false); backBtn.disabled = false; changesBtn.disabled = false; } });

    function setHidden(on, focus) {
      bar.hidden = on; pill.hidden = !on; remember(on); spacer();
      if (focus) (on ? pill : (hideBtn || approveBtn)).focus();
    }
    if (hideBtn) hideBtn.addEventListener('click', function () { setHidden(true, true); });
    pill.addEventListener('click', function () { setHidden(false, true); });

    if ('ResizeObserver' in window) { ro = new ResizeObserver(spacer); ro.observe(bar); }
    window.addEventListener('resize', spacer);
    if (!pageMode && wasHidden()) { bar.classList.remove('is-in'); setHidden(true, false); }
    else requestAnimationFrame(function () { requestAnimationFrame(function () { bar.classList.remove('is-in'); spacer(); }); });
    spacer();
  }

  // The summary on sunsteadstudio.com/preview/.
  function fillCard(v) {
    if (!card) return;
    var w = v.words || {}, title = document.querySelector('[data-preview-title]');
    if (title && v.business) title.textContent = 'Your free preview, ' + v.business;
    card.textContent = '';
    var safe = /^https:\/\//.test(v.previewUrl || '');
    if (safe) card.appendChild(el('p', { class: 'btn-row' }, [el('a', { class: 'btn btn--primary', href: v.previewUrl, target: '_blank', rel: 'noopener', text: 'Open your preview' })]));
    if (v.status === 'changes_requested') card.appendChild(el('p', { class: 'pv-card__note', text: 'We have your changes. We’ll email you when the new version is ready.' }));
    card.appendChild(el('h2', { class: 'pv-card__h', text: 'What approving costs' }));
    var list = el('ul', { class: 'pv-card__list' });
    [w.today, w.then, w.after].forEach(function (t) { if (t) list.appendChild(el('li', { text: t })); });
    card.appendChild(list);
    card.appendChild(el('p', { class: 'pv-card__fine', text: 'Ready? Use the buttons at the bottom of this page. Approving opens Stripe’s secure checkout, where you accept the Terms before anything is charged.' }));
  }

  function start() {
    call('GET').then(function (r) {
      if (!r.ok) {
        if (r.status === 404) cardSay('This preview link isn’t active', 'It may have been replaced by a newer one. Reply to our email and we’ll send you the current link, or ask for a new one here.', [SITE + '/contact/', 'Ask for a new link']);
        else cardSay('Your preview didn’t load', r.data.error || 'Please refresh the page in a moment.');
        return; // on a client's preview: draw nothing
      }
      var v = r.data;
      if (!v.open) {
        if (v.status === 'paid') cardSay('This preview is approved and paid', 'Check your inbox for your one-time sign-in link, or sign in to your dashboard.', [SITE + '/portal/', 'Go to sign-in']);
        else cardSay('This preview link isn’t active', 'Reply to our email and we’ll send you the current link, or ask for a new one here.', [SITE + '/contact/', 'Ask for a new link']);
        return;
      }
      fillCard(v);
      mount(); draw(v);
    });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
