/* Sunstead Studio — the public site's one script. Every page works without it: the menu shows open,
   and the quote form posts as plain HTML. With it: the phone menu opens and closes, the form fills in
   what the link asked for, shows the website field when there is one, and names a missing field
   next to that field before anything is sent. */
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

  // ---- Terms and Privacy: the "On this page" list is open in the side rail on a wide screen
  var wide = window.matchMedia('(min-width: 1024px)');
  Array.prototype.forEach.call(document.querySelectorAll('details[data-open-wide]'), function (d) {
    d.open = wide.matches;
    wide.addEventListener('change', function (m) { d.open = m.matches; });
  });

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
      location.assign(f.getAttribute('action') || '/contact/thanks/');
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
