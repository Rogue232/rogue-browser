/* Lead Catch, in the browser: sends the quote form, and reports two things to the client's own GA4
   when there is a tag on the page (live sites only): phone_click and generate_lead.
   A request with TEST-SWEEP in it is a probe: it is sent like any other and never reported as a lead. */
(function () {
  'use strict';
  var root = document.documentElement;
  function track(name, params) {
    if (typeof window.gtag === 'function') window.gtag('event', name, params || {});
  }

  // Tap-to-call: one event per tap on any phone link.
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="tel:"]') : null;
    if (a) track('phone_click', { page_path: location.pathname, link_area: a.getAttribute('data-area') || 'page' });
  });

  function isProbe(form) {
    var hit = false;
    Array.prototype.forEach.call(form.elements, function (el) {
      if (el.value && String(el.value).indexOf('TEST-SWEEP') !== -1) hit = true;
    });
    return hit;
  }

  // The template checks the fields, then calls this. Resolves once the request is stored; the page
  // then moves to the form's own thanks page. Rejects if the request did not go through.
  function send(form) {
    var body = new URLSearchParams(new FormData(form)).toString();
    var probe = isProbe(form);
    /* A stalled connection must not leave the button on "Sending…" for ever: give up after 15 seconds. */
    var stop = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = stop ? setTimeout(function () { stop.abort(); }, 15000) : null;
    return fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body, signal: stop ? stop.signal : undefined })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new Error('form ' + res.status);
        try { sessionStorage.setItem('kit_lead', probe ? 'probe' : 'real'); } catch (err) { /* private mode */ }
        location.href = form.getAttribute('action') || '/thanks/';
      });
  }
  /* What the visitor reads when a request didn't go through: what happened, and the number to call,
     as a link. Puts the keyboard back on the send button, which was switched off while sending. */
  function failed(status, button) {
    var tel = root.getAttribute('data-kit-tel');
    var shown = root.getAttribute('data-kit-phone');
    status.textContent = 'The request didn’t go through. ';
    if (tel && shown) {
      status.appendChild(document.createTextNode('Call '));
      var a = document.createElement('a');
      a.href = tel; a.textContent = shown; a.setAttribute('data-area', 'form-error');
      status.appendChild(a);
      status.appendChild(document.createTextNode(', or try again in a minute.'));
    } else status.appendChild(document.createTextNode('Try again in a minute.'));
    if (button) { button.disabled = false; button.focus(); }
  }
  window.SunsteadKit = { send: send, track: track, failed: failed };

  // The thanks page reports the lead once, and only when a real request brought the visitor here.
  if (root.hasAttribute('data-kit-thanks')) {
    var flag = null;
    try { flag = sessionStorage.getItem('kit_lead'); sessionStorage.removeItem('kit_lead'); } catch (err) { /* private mode */ }
    if (flag === 'real') track('generate_lead', { form_name: root.getAttribute('data-kit-form') || '' });
  }
})();
