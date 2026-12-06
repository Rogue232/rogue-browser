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
    window.matchMedia('(min-width: 1024px)').addEventListener('change', function (m) { if (m.matches) setOpen(false); });
  }

  // ---- quote form
  var form = document.querySelector('form[data-quote]');
  if (!form) return;

  // Fill in what the link asked for: /contact/?need=build-website preselects the website build.
  var params = new URLSearchParams(location.search);
  var need = params.get('need') || params.get('build');
  var map = { website: 'build-website', 'one-pager': 'build-onepager', onepager: 'build-onepager' };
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
    link: 'Add the full address, like https://yourbusiness.com, or leave it empty.',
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
    var submit = form.querySelector('button[type="submit"]');
    if (submit) { submit.disabled = true; submit.querySelector('.btn__label').textContent = 'Sending…'; }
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
  // Back from the thanks page with the button still disabled: enable it again.
  window.addEventListener('pageshow', function () {
    var submit = form.querySelector('button[type="submit"]');
    if (submit) { submit.disabled = false; submit.querySelector('.btn__label').textContent = submit.getAttribute('data-label'); }
  });
})();
