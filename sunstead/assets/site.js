/* Sunstead Studio — the public site's one script. Every page works without it: the menu shows open,
   and the quote form posts as plain HTML. With it: the phone menu opens and closes, the form fills in
   what the link asked for, shows the website field when there is one, and names a missing field
   next to that field before anything is sent. It also reports five plain events to Google Analytics
   (which button was pressed, how far down the page, the form started, the form sent, the demo line
   called) and runs the phone's bottom button bar. No event carries anything a visitor typed. */
(function () {
  'use strict';

  // ---- old single-page links (/?page=pricing and so on), in case one reaches the home page
  var old = { pricing: '/plans/', work: '/about/', faq: '/faq/', quote: '/contact/' };
  var params = new URLSearchParams(location.search), page = params.get('page');
  if (location.pathname === '/' && page && old[page]) {
    params.delete('page');
    location.replace(old[page] + (params.toString() ? '?' + params.toString() : '') + location.hash);
    return;
  }

  // ---- phone menu
  var btn = document.querySelector('.menu-btn');
  var nav = document.getElementById('site-menu');
  if (btn && nav) {
    var setOpen = function (open) {
      nav.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.querySelector('.menu-btn__label').textContent = open ? 'Close' : 'Menu';
      document.documentElement.classList.toggle('menu-open', open);
      document.dispatchEvent(new Event('sunstead:menu'));
    };
    btn.addEventListener('click', function () { setOpen(btn.getAttribute('aria-expanded') !== 'true'); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') { setOpen(false); btn.focus(); }
    });
    document.addEventListener('click', function (e) {
      if (btn.getAttribute('aria-expanded') === 'true' && !nav.contains(e.target) && !btn.contains(e.target)) setOpen(false);
    });
    window.matchMedia('(min-width: 1200px)').addEventListener('change', function (m) { if (m.matches) setOpen(false); });
  }

  // ---- a link to one question (/faq/#q-...) opens that answer
  var openHash = function () {
    var t = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (t && t.tagName === 'DETAILS') t.open = true;
  };
  openHash();
  window.addEventListener('hashchange', openHash);

  // ---- Terms and Privacy: the "On this page" list is open in the side rail on a wide screen
  var wide = window.matchMedia('(min-width: 1024px)');
  Array.prototype.forEach.call(document.querySelectorAll('details[data-open-wide]'), function (d) {
    d.open = wide.matches;
    wide.addEventListener('change', function (m) { d.open = m.matches; });
  });

  // ---- Google Analytics events. gtag is in the page head; with it blocked, nothing here runs.
  // Add ?ga_debug=1 to any address and every event from that page shows in GA4's DebugView.
  var debug = /[?&]ga_debug=1/.test(location.search);
  var track = function (name, data, done) {
    if (typeof window.gtag !== 'function') { if (done) done(); return; }
    data = data || {};
    if (debug) data.debug_mode = true;
    if (done) {
      // The page is about to change: go on as soon as the hit has left, or after 700ms at the latest.
      var gone = false, go = function () { if (!gone) { gone = true; done(); } };
      data.event_callback = go;
      data.transport_type = 'beacon';
      setTimeout(go, 700);
    }
    window.gtag('event', name, data);
  };
  var device = function () { var w = window.innerWidth; return w < 700 ? 'mobile' : w < 1100 ? 'tablet' : 'desktop'; };
  var isTest = function (f) {
    return Array.prototype.some.call(f.elements, function (el) { return /TEST-SWEEP/i.test(String(el.value || '')); });
  };

  // generate_lead: reported once, on the thanks page, for the request that was just sent. Opening or
  // reloading a thanks page by hand reports nothing.
  var LEAD_KEY = 'sunstead-lead-sent';
  try {
    var sent = sessionStorage.getItem(LEAD_KEY);
    if (sent && /\/thanks\/$/.test(location.pathname)) {
      sessionStorage.removeItem(LEAD_KEY);
      sent = JSON.parse(sent);
      debug = debug || !!sent.debug;
      track('generate_lead', sent.lead);
    }
  } catch (e) { /* no storage: the form reports it before leaving */ }

  // cta_click: every "See your free preview" button says where it sits (hero, pain, steps, pricing, sticky…).
  // demo_call_click: any link that calls the demo line.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a');
    if (!a) return;
    if (a.hasAttribute('data-cta')) track('cta_click', { location: a.getAttribute('data-cta') });
    else if (a.hasAttribute('data-card-cta')) track('cta_click', { location: 'card', item: a.getAttribute('data-card-cta') });
    else if (/^tel:/i.test(a.getAttribute('href') || '')) track('demo_call_click', { location: a.closest('.site-head') ? 'header' : a.closest('.dawn') ? 'hero' : a.closest('.tier') ? 'pricing' : 'page' });
  });

  // scroll_depth: 25, 50, 75 and 90 percent of the page, once each.
  var marks = [25, 50, 75, 90], waiting = false;
  var depth = function () {
    waiting = false;
    var doc = document.documentElement;
    var pct = (window.scrollY + window.innerHeight) / Math.max(doc.scrollHeight, 1) * 100;
    while (marks.length && pct >= marks[0]) track('scroll_depth', { percent_scrolled: marks.shift(), device: device() });
    if (!marks.length) window.removeEventListener('scroll', onScroll);
  };
  var onScroll = function () { if (!waiting) { waiting = true; requestAnimationFrame(depth); } };
  window.addEventListener('scroll', onScroll, { passive: true });

  // preview_form_start: the first time a visitor touches a field of a quote form.
  Array.prototype.forEach.call(document.querySelectorAll('form[name="sunstead-inquiry"]:not([hidden])'), function (f) {
    var started = false;
    var start = function () {
      if (started) return;
      started = true;
      track('preview_form_start', { form_need: (f.elements.need && f.elements.need.value) || 'short-form' });
    };
    f.addEventListener('focusin', start);
    f.addEventListener('change', start);
  });

  // ---- the phone's bottom button: it comes up once the first block has scrolled away, and goes away
  // again over any button with the same words, over a form and over the footer. CSS keeps it off wider screens.
  var bar = document.querySelector('[data-sticky-cta]');
  var first = document.querySelector('main > section');
  if (bar && first && 'IntersectionObserver' in window) {
    var past = false, inView = [];
    var update = function () { bar.classList.toggle('is-on', past && !inView.length && !document.documentElement.classList.contains('menu-open')); };
    new IntersectionObserver(function (entries) {
      var last = entries[entries.length - 1];
      past = !last.isIntersecting && last.boundingClientRect.bottom <= 0;
      update();
    }).observe(first);
    var watch = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var i = inView.indexOf(en.target);
        if (en.isIntersecting && i === -1) inView.push(en.target);
        if (!en.isIntersecting && i !== -1) inView.splice(i, 1);
      });
      update();
    });
    Array.prototype.forEach.call(document.querySelectorAll('main a[data-cta], main a[data-card-cta], form[name="sunstead-inquiry"]:not([hidden]), .site-foot'), function (el) { watch.observe(el); });
    bar.hidden = false;
    document.addEventListener('sunstead:menu', update);
  }

  // ---- sending any quote form
  // A plain POST here gets Netlify's generic "Thank you!" page, so the script sends the form the way
  // Netlify documents for scripts (a POST to "/") and then opens the form's own thanks page (its
  // action). Without the script the form still posts normally and Netlify's page confirms it.
  var send = function (f) {
    var submit = f.querySelector('button[type="submit"]');
    var label = submit && submit.querySelector('.btn__label');
    var err = f.querySelector('[data-send-error]');
    if (submit) { submit.disabled = true; if (label) label.textContent = 'Sending…'; }
    if (err) { err.hidden = true; err.textContent = ''; }
    fetch('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(new FormData(f)).toString()
    }).then(function (r) {
      if (!r.ok) throw new Error('status ' + r.status);
      var thanks = function () { location.assign(f.getAttribute('action') || '/contact/thanks/'); };
      // generate_lead: a real request only; a TEST-SWEEP probe is never counted. The thanks page reports it
      // (see below), because a hit queued here would have to leave while this page is closing.
      if (isTest(f)) return thanks();
      var lead = { form_need: (f.elements.need && f.elements.need.value) || 'short-form' };
      try { sessionStorage.setItem(LEAD_KEY, JSON.stringify({ lead: lead, debug: debug })); thanks(); }
      catch (e) { track('generate_lead', lead, thanks); }
    }).catch(function () {
      if (submit) { submit.disabled = false; if (label) label.textContent = submit.getAttribute('data-label'); }
      if (err) { err.textContent = 'Not sent: the connection dropped. Your answers are still here, so try again or email hello@sunsteadstudio.com.'; err.hidden = false; }
    });
  };
  // The short forms (Instagram and trade pages) rely on the browser's own checks: submit only fires once they pass.
  Array.prototype.forEach.call(document.querySelectorAll('form[name="sunstead-inquiry"]:not([hidden]):not([data-quote])'), function (f) {
    f.addEventListener('submit', function (e) { e.preventDefault(); send(f); });
  });

  // Back from the thanks page with the button still disabled: enable it again.
  window.addEventListener('pageshow', function () {
    Array.prototype.forEach.call(document.querySelectorAll('form[name="sunstead-inquiry"]:not([hidden]) button[type="submit"]'), function (b) {
      var l = b.querySelector('.btn__label');
      b.disabled = false; if (l) l.textContent = b.getAttribute('data-label');
    });
  });

  // ---- Home hero: the sky's slow loops (rays, glow, chrome shine) pause while the hero is off screen; on a
  // desktop with a mouse the sun and the street drift a few pixels with the pointer, the street a little more
  // (it is nearer). Nothing moves for a visitor who asks for reduced motion.
  var dawn = document.querySelector('.dawn');
  if (dawn) {
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        dawn.classList.toggle('is-off', !entries[0].isIntersecting);
      }).observe(dawn);
    }
    var drift = dawn.querySelector('.dawn__drift');
    var streets = dawn.querySelectorAll('.dawn__street');
    var fine = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 56.25em) and (prefers-reduced-motion: no-preference)');
    if (drift && streets.length) {
      var aimX = 0, aimY = 0, atX = 0, atY = 0, frame = 0;
      var step = function () {
        atX += (aimX - atX) * 0.08;
        atY += (aimY - atY) * 0.08;
        drift.style.transform = 'translate3d(' + (atX * -4).toFixed(2) + 'px,' + (atY * -2).toFixed(2) + 'px,0)';
        for (var i = 0; i < streets.length; i++) streets[i].style.transform = 'translate3d(' + (atX * -9).toFixed(2) + 'px,0,0)';
        frame = Math.abs(aimX - atX) > 0.002 || Math.abs(aimY - atY) > 0.002 ? requestAnimationFrame(step) : 0;
      };
      var aim = function (x, y) {
        aimX = x; aimY = y;
        if (!frame) frame = requestAnimationFrame(step);
      };
      dawn.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse' || !fine.matches) return;
        var r = dawn.getBoundingClientRect();
        aim((e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1);
      });
      dawn.addEventListener('pointerleave', function () { aim(0, 0); });
    }
  }

  // ---- quote form
  var form = document.querySelector('form[data-quote]');
  if (!form) return;

  // Fill in what the link asked for: /contact/?need=build-website preselects the website build.
  var params = new URLSearchParams(location.search);
  var need = params.get('need') || params.get('build');
  var map = { website: 'build-website', 'one-pager': 'build-onepager', onepager: 'build-onepager', ambitious: 'build-ambitious' };
  if (need) {
    need = map[need] || need;
    var sel = form.elements.need;
    if (sel && Array.prototype.some.call(sel.options, function (o) { return o.value === need; })) sel.value = need;
  }
  // ...and the plan a price card's button named: /contact/?need=preview&plan=front-desk picks Front Desk.
  var plan = params.get('plan') || (need === 'revenue-recovery' ? need : '');
  var planSel = form.elements.plan;
  if (plan && planSel && Array.prototype.some.call(planSel.options, function (o) { return o.value === plan; })) planSel.value = plan;

  // The website address field shows when they own a domain.
  var reveal = function () {
    var yes = form.querySelector('input[name="domain"][value="yes"]');
    var box = form.querySelector('[data-reveal="domain"]');
    if (yes && box) box.hidden = !yes.checked;
  };
  form.addEventListener('change', reveal);
  reveal();

  var messages = {
    need: 'Choose what you would like.',
    business: 'Add your business name.',
    name: 'Add your name.',
    email: 'Add an email address we can reply to, like you@yourbusiness.com.',
    services: 'Add the services you offer.',
    industry: 'Choose your trade, or Other.',
    towns: 'Add the towns you serve.',
    domain: 'Choose yes or no.',
    gbp: 'Choose yes or no.',
    link: 'Add your web address, like yourbusiness.com, or leave it empty.',
    phone: 'Add a phone number with its area code, or leave it empty.'
  };

  var errorFor = function (name) { return form.querySelector('[data-error-for="' + name + '"]'); };
  var groupFor = function (name) { return form.querySelector('[data-group="' + name + '"]'); };

  var check = function (name) {
    var el = form.elements[name];
    if (!el) return true;
    var isGroup = el instanceof RadioNodeList && !(el instanceof HTMLSelectElement);
    var ok;
    if (isGroup) {
      ok = Array.prototype.some.call(el, function (r) { return r.checked; }) || !el[0].required;
    } else {
      if (el.closest('[hidden]')) return true;
      ok = el.checkValidity();
    }
    var err = errorFor(name);
    var target = isGroup ? groupFor(name) : el;
    if (target) target.setAttribute('aria-invalid', ok ? 'false' : 'true');
    if (err) { err.hidden = ok; if (!ok) err.querySelector('span').textContent = messages[name] || 'Check this field.'; }
    return ok;
  };

  var names = ['need', 'business', 'name', 'email', 'phone', 'services', 'industry', 'towns', 'domain', 'link', 'gbp'];
  form.setAttribute('novalidate', '');
  form.addEventListener('submit', function (e) {
    var first = null;
    names.forEach(function (n) { if (!check(n) && !first) first = n; });
    if (first) {
      e.preventDefault();
      var el = form.elements[first];
      var focusEl = el instanceof RadioNodeList && !(el instanceof HTMLSelectElement) ? el[0] : el;
      focusEl.focus();
      var box = focusEl.closest('.field');
      if (box) box.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return;
    }
    e.preventDefault();
    send(form);
  });
  // Once a field has been flagged, clear the flag as soon as it is fixed.
  form.addEventListener('input', function (e) {
    var n = e.target.name;
    if (n && e.target.getAttribute('aria-invalid') === 'true') check(n);
  });
  form.addEventListener('change', function (e) {
    var n = e.target.name;
    var g = n && groupFor(n);
    if ((g && g.getAttribute('aria-invalid') === 'true') || (e.target.getAttribute && e.target.getAttribute('aria-invalid') === 'true')) check(n);
  });

})();
