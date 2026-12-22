/* Sip and Story: small progressive enhancements. The site works without this file. */
(function () {
  'use strict';
  var root = document.documentElement;
  var data = {};
  try {
    data = JSON.parse(document.getElementById('shop-data').textContent);
  } catch (e) {}

  /* ---------- mobile menu ---------- */
  var menuBtn = document.querySelector('.menu-btn');
  var nav = document.getElementById('site-nav');
  if (menuBtn && nav) {
    var behind = document.querySelectorAll('main, .site-footer');
    var setOpen = function (open) {
      root.classList.toggle('nav-open', open);
      // while the menu covers the page, keep keyboard and screen readers inside it
      behind.forEach(function (el) {
        el.inert = open;
      });
      menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.textContent = open ? menuBtn.getAttribute('data-close') : menuBtn.getAttribute('data-open');
    };
    menuBtn.addEventListener('click', function () {
      setOpen(menuBtn.getAttribute('aria-expanded') !== 'true');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && root.classList.contains('nav-open')) {
        setOpen(false);
        menuBtn.focus();
      }
    });
    var wide = window.matchMedia('(min-width: 820px)');
    var onWide = function (e) {
      if (e.matches) setOpen(false);
    };
    if (wide.addEventListener) wide.addEventListener('change', onWide);
    else if (wide.addListener) wide.addListener(onWide);
  }

  /* ---------- is the shop open right now? ---------- */
  function fmt(hhmm) {
    var p = hhmm.split(':');
    var h = +p[0];
    var m = +p[1];
    return (h % 12 || 12) + (m ? ':' + (m < 10 ? '0' : '') + m : '') + (h >= 12 ? 'pm' : 'am');
  }
  function mins(hhmm) {
    var p = hhmm.split(':');
    return +p[0] * 60 + +p[1];
  }
  function shopClock(tz) {
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    var o = {};
    parts.forEach(function (p) {
      o[p.type] = p.value;
    });
    return { date: o.year + '-' + o.month + '-' + o.day, minutes: +o.hour * 60 + +o.minute };
  }
  function nextDate(iso) {
    var d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }
  function hoursFor(date) {
    var special = (data.holidayHours || []).filter(function (h) {
      return h.date === date;
    })[0];
    if (special) return special.closed ? { closed: true, name: special.name } : { open: special.open, close: special.close, name: special.name };
    return { open: data.hours.open, close: data.hours.close };
  }
  function fill(template, values) {
    return String(template || '').replace(/\{(\w+)\}/g, function (m, k) {
      return values[k] == null ? '' : values[k];
    });
  }
  function shopStatus() {
    var t = data.status || {};
    var now = shopClock(data.timeZone);
    var today = hoursFor(now.date);
    var tomorrow = hoursFor(nextDate(now.date));
    var tomorrowText = tomorrow.closed ? fill(t.closedTomorrow, { holiday: tomorrow.name }) : fill(t.backTomorrow, { open: fmt(tomorrow.open) });
    if (today.closed) return { open: false, text: fill(t.closedHoliday, { holiday: today.name }) + ' ' + tomorrowText };
    if (now.minutes < mins(today.open)) return { open: false, text: fill(t.beforeOpen, { open: fmt(today.open) }) };
    if (now.minutes >= mins(today.close)) return { open: false, text: fill(t.afterClose, {}) + ' ' + tomorrowText };
    return { open: true, text: fill(today.name ? t.openHoliday : t.open, { close: fmt(today.close), holiday: today.name }) };
  }
  function paintStatus() {
    if (!data.hours || !window.Intl) return;
    var s;
    try {
      s = shopStatus();
    } catch (e) {
      return;
    }
    root.classList.toggle('is-open', s.open);
    root.classList.toggle('is-closed', !s.open);
    document.querySelectorAll('[data-open-status]').forEach(function (el) {
      el.textContent = s.text;
    });
  }
  paintStatus();
  setInterval(paintStatus, 60000);

  /* ---------- gift-wrap banner retires itself after its last day ---------- */
  if (data.bannerThrough && window.Intl) {
    try {
      if (shopClock(data.timeZone).date > data.bannerThrough) {
        document.querySelectorAll('[data-banner]').forEach(function (el) {
          el.hidden = true;
        });
      }
    } catch (e) {}
  }

  /* ---------- marquee pause ---------- */
  document.querySelectorAll('.marquee__toggle').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var paused = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(paused));
      btn.textContent = paused ? btn.getAttribute('data-play') : btn.getAttribute('data-pause');
      btn.closest('.marquee').classList.toggle('is-paused', paused);
    });
  });

  /* ---------- the mural draws itself; text below the fold eases in ---------- */
  if (root.classList.contains('motion')) {
    var vh = window.innerHeight;
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          en.target.classList.add(en.target.classList.contains('ink') ? 'is-drawn' : 'is-in');
          io.unobserve(en.target);
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 }
    );
    // only hide text that starts below the first screen, so nothing visible ever blinks out.
    // measure everything first, then change classes, so the browser lays the page out once.
    var below = Array.prototype.filter.call(document.querySelectorAll('.reveal'), function (el) {
      return el.getBoundingClientRect().top > vh;
    });
    below.forEach(function (el) {
      el.classList.add('will-reveal');
      io.observe(el);
    });
    // a drawing at the very bottom of the page can never rise past the trigger line,
    // so it is drawn as soon as any of it shows
    var ioEnd = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          en.target.classList.add('is-drawn');
          ioEnd.unobserve(en.target);
        });
      },
      { threshold: 0.05 }
    );
    var docH = document.documentElement.scrollHeight;
    var inks = Array.prototype.map.call(document.querySelectorAll('.ink'), function (el) {
      return { el: el, nearEnd: el.getBoundingClientRect().bottom + window.scrollY > docH - vh * 0.25 };
    });
    inks.forEach(function (it) {
      it.el.classList.add('will-draw');
      (it.nearEnd ? ioEnd : io).observe(it.el);
    });
  }

  /* ---------- forms: validate, send, confirm ---------- */
  var msgs = data.forms || {};
  var emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function setError(input, text) {
    var err = document.getElementById(input.id + '-error');
    if (text) {
      input.setAttribute('aria-invalid', 'true');
      if (err) {
        err.textContent = text;
        err.hidden = false;
      }
    } else {
      input.removeAttribute('aria-invalid');
      if (err) {
        err.textContent = '';
        err.hidden = true;
      }
    }
  }
  function check(input) {
    var v = input.value.trim();
    if (input.required && !v) return msgs.errorRequired || 'Fill in this field.';
    if (input.type === 'email' && v && !emailRe.test(v)) return msgs.errorEmail || 'Enter a valid email address.';
    return '';
  }

  document.querySelectorAll('form[data-lead]').forEach(function (form) {
    form.setAttribute('novalidate', '');
    var status = form.querySelector('.form__status');
    var btn = form.querySelector('button[type="submit"]');
    var label = btn.textContent;
    var fields = Array.prototype.slice.call(form.querySelectorAll('.field input, .field textarea'));

    fields.forEach(function (input) {
      input.addEventListener('blur', function () {
        if (input.getAttribute('aria-invalid')) setError(input, check(input));
      });
      input.addEventListener('input', function () {
        if (input.getAttribute('aria-invalid') && !check(input)) setError(input, '');
      });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var firstBad = null;
      fields.forEach(function (input) {
        var problem = check(input);
        setError(input, problem);
        if (problem && !firstBad) firstBad = input;
      });
      if (firstBad) {
        firstBad.focus();
        return;
      }
      status.className = 'form__status';
      status.textContent = '';
      btn.disabled = true;
      btn.textContent = msgs.sending || 'sending…';

      var body = new FormData(form);
      body.append('page', location.pathname);
      // give up after 20 seconds so a dead connection never leaves the button stuck on "sending"
      var ctrl = window.AbortController ? new AbortController() : null;
      var timer = ctrl
        ? setTimeout(function () {
            ctrl.abort();
          }, 20000)
        : 0;
      fetch(form.action, { method: 'POST', body: body, headers: { Accept: 'application/json' }, signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) {
          return res
            .json()
            .catch(function () {
              return {};
            })
            .then(function (json) {
              if (!res.ok || !json.ok) throw new Error(json.error || 'send failed');
            });
        })
        .then(function () {
          clearTimeout(timer);
          form.classList.add('is-done');
          status.textContent = form.getAttribute('data-success');
          status.setAttribute('tabindex', '-1');
          status.focus();
          if (window.gtag) window.gtag('event', 'generate_lead', { form_type: body.get('type') });
        })
        .catch(function () {
          clearTimeout(timer);
          btn.disabled = false;
          btn.textContent = label;
          status.className = 'form__status is-error';
          status.textContent = msgs.errorGeneric || 'That did not go through. Try again.';
        });
    });
  });
})();
