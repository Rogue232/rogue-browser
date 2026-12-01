/* Sunstead website analytics — one line on a client's site:
   <script async src="https://sunsteadstudio.com/ss.js" data-site="ss_…"></script>
   Records page views and call / email / quote clicks. No cookies, no storage, no fingerprinting,
   path only (never the query string), and nothing at all when Do Not Track or Global Privacy
   Control is on. Mark any button or form to count it: data-ss-event="quote" (letters, numbers, - _). */
(function (w, d) {
  'use strict';
  var s = d.currentScript;
  var key = s && s.getAttribute('data-site');
  var nav = w.navigator || {};
  if (!key || !w.JSON) return;
  if (nav.doNotTrack === '1' || w.doNotTrack === '1' || nav.msDoNotTrack === '1' || nav.globalPrivacyControl) return;
  if (nav.webdriver || /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|pingdom|uptime/i.test(nav.userAgent || '')) return;
  var loc = w.location;
  if (loc.protocol === 'file:' || /^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.)/.test(loc.hostname)) return;
  if (/^\/portal(\/|$)/.test(loc.pathname) && !s.hasAttribute('data-track-portal')) return;
  var api;
  try { api = s.getAttribute('data-api') || new URL(s.src).origin + '/.netlify/functions/collect'; } catch (e) { return; }

  function send(o) {
    o.k = key; o.p = loc.pathname; o.w = w.innerWidth || 0;
    var body = JSON.stringify(o);
    try {
      if (w.fetch) { w.fetch(api, { method: 'POST', body: body, keepalive: true, credentials: 'omit', mode: 'no-cors' }).catch(function () {}); return; }
    } catch (e) {}
    try { if (nav.sendBeacon) nav.sendBeacon(api, body); } catch (e) {}
  }

  var last = null;
  function pageview() {
    if (loc.pathname === last) return;
    var ref = last === null ? d.referrer || '' : '';
    last = loc.pathname;
    send({ t: 'pv', r: ref });
  }
  function clean(name) { return String(name || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40); }

  d.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('a,button,[data-ss-event]') : null;
    if (!el || el.tagName === 'FORM') return;
    var name = el.getAttribute('data-ss-event');
    if (!name && el.tagName === 'A') {
      var href = (el.getAttribute('href') || '').toLowerCase();
      if (href.indexOf('tel:') === 0) name = 'call';
      else if (href.indexOf('mailto:') === 0) name = 'email';
      else if (href.indexOf('sms:') === 0) name = 'text';
    }
    name = clean(name);
    if (name) send({ t: 'ev', n: name });
  }, true);

  d.addEventListener('submit', function (e) {
    var f = e.target;
    var name = f && f.getAttribute && clean(f.getAttribute('data-ss-event'));
    if (name) send({ t: 'ev', n: name });
  }, true);

  // Single-page sites: count a new page view when the path changes.
  var hist = w.history;
  if (hist && hist.pushState) {
    var push = hist.pushState;
    hist.pushState = function () { var r = push.apply(this, arguments); setTimeout(pageview, 0); return r; };
    w.addEventListener('popstate', pageview);
  }
  if (d.visibilityState === 'prerender') d.addEventListener('visibilitychange', function once() { if (d.visibilityState !== 'prerender') { d.removeEventListener('visibilitychange', once); pageview(); } });
  else pageview();
})(window, document);
