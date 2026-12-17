/* Sunstead client portal — shared helpers. Loaded by every portal page after config.js and the Supabase script. */
(function () {
  'use strict';

  var CFG = window.SUNSTEAD_CONFIG || {};
  var CONFIGURED = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);
  var client = CONFIGURED ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  }) : null;

  // The offer, as netlify/lib/catalog.js has it (names, prices, what each plan includes). Generated, never
  // typed. Payment links are NOT here: start-checkout returns the link from the server's one Stripe ID list.
  /* offer:start (generated from netlify/lib/catalog.js by `npm run build`; never edit by hand) */
  var OFFER = {"planOrder":["core","front_desk"],"offeredPlans":["core","front_desk"],"shownPlans":["core","front_desk","revenue_recovery"],"yearlyPlans":["core"],"plans":{"core":{"key":"core","name":"Lead Catch","cents":15000,"freeMonth":true,"yearly":true,"tagline":"A website that catches the people already trying to reach you.","scope":"A website plan. No phone answering.","perks":["Your website, with hosting included","A daily automatic check that the site is up and its forms work","SEO basics: titles and descriptions for each service and town, schema, sitemap submitted","Google Business Profile set up","Quote requests emailed to you as they come in","A monthly report of the leads your site caught","Up to 2 small updates a month"]},"front_desk":{"key":"front_desk","name":"Front Desk","cents":55000,"freeMonth":false,"yearly":false,"tagline":"Answers the calls you miss.","label":"Pilot","setupCents":35000,"perks":["Everything in Lead Catch","Maya, an AI that answers your missed and after-hours calls","An email summary of every call she answers","You keep your number: calls you don’t answer forward to the line"]},"revenue_recovery":{"key":"revenue_recovery","name":"Revenue Recovery","cents":105000,"freeMonth":false,"yearly":false,"tagline":"Chase the quotes you already gave, bring past customers back, and turn one-time jobs into yearly plans.","label":"Limited pilot","setupCents":75000,"priceNote":"while in pilot","askOnly":true,"perks":["Everything in Front Desk","Follow-up emails on the estimates you already sent","Seasonal and past-customer reminder emails","A maintenance-plan signup page, billed through your own Stripe","A monthly report of jobs you mark as won from those emails","Email only"]},"autopilot":{"key":"autopilot","name":"Autopilot","cents":25000,"freeMonth":true,"yearly":false,"perks":[]}},"legacyTo":{"upkeep":"core","upkeep_large":"core","managed":"core"},"builds":{"one_pager_launch":{"name":"One-pager","cents":95000,"noPlanCents":195000},"website_launch":{"name":"Website","cents":195000,"noPlanCents":335000}},"offeredBuilds":["one_pager_launch","website_launch"],"extraPageCents":20000,"phoneSetupCents":35000,"annualMultiple":10,"filesWindowDays":60,"filesTable":[{"plan":"core","name":"Lead Catch","onePager":7,"website":10},{"plan":"front_desk","name":"Front Desk","onePager":2,"website":3},{"plan":"revenue_recovery","name":"Revenue Recovery","onePager":1,"website":2}],"quotedBuilds":[{"key":"ambitious","name":"Ambitious Build","note":"Custom scope, quoted free"}]};
  /* offer:end */
  var PLANS = OFFER.plans;
  var PLAN_ORDER = OFFER.planOrder;
  var OFFERED_PLANS = OFFER.offeredPlans;
  // Plan keys from before the Dec 6 ladder: the account keeps its locked rate and gets Lead Catch's rules.
  var LEGACY_PLANS = OFFER.legacyTo;
  var BUILDS = OFFER.builds;
  var OFFERED_BUILDS = OFFER.offeredBuilds;
  var EXTRA_PAGE_CENTS = OFFER.extraPageCents;
  // The Ambitious Build has no fixed price: custom scope, quoted free (catalog.js QUOTED_BUILDS).
  var QUOTED_BUILDS = OFFER.quotedBuilds;

  // The plan an account is on, as the portal shows it (a legacy key reads as Lead Catch), or null.
  function planOf(key) { return PLANS[key] || (LEGACY_PLANS[key] ? PLANS[LEGACY_PLANS[key]] : null); }
  function buildName(key) { return BUILDS[key] ? BUILDS[key].name : key ? 'Website build' : null; }

  // Same rule as the server: only offered plans ranked above the current one; an account still on an
  // older plan key keeps its locked rate, and a plan change for it goes through hello@ by email.
  function upgradeTargets(current) {
    if (LEGACY_PLANS[current]) return [];
    var i = PLAN_ORDER.indexOf(current);
    if (i === -1) return [];
    return PLAN_ORDER.slice(i + 1).map(function (k) { return PLANS[k]; });
  }
  // Plans this client can start right now: an upgrade if active, otherwise any plan sold today.
  function plansFor(profile) {
    var current = profile && profile.plan;
    if (current && profile.plan_status === 'active') return upgradeTargets(current);
    return OFFERED_PLANS.map(function (k) { return PLANS[k]; });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(cents) {
    if (cents == null) return '—';
    var d = cents / 100;
    // Thousands separated, as the public pages print them: $1,950, not $1950.
    return '$' + (Number.isInteger(d) ? d.toLocaleString('en-US') : d.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  }
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(String(iso).length === 10 ? iso + 'T12:00:00' : iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function fmtDateTime(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  // Stripe payment link with the account id and email attached, so the webhook matches the payment.
  function checkoutUrl(link, profile) {
    var u = new URL(link);
    if (profile && profile.id) u.searchParams.set('client_reference_id', profile.id);
    if (profile && profile.email) u.searchParams.set('prefilled_email', profile.email);
    return u.toString();
  }

  function setup(el) {
    if (CONFIGURED) return true;
    if (el) {
      el.innerHTML = '<div class="setup"><b>The portal isn\'t connected yet.</b> Add the Supabase URL and anon key in <code>portal/config.js</code>, then redeploy. See the README, step 2.</div>';
    }
    return false;
  }

  async function session() {
    if (!client) return null;
    var r = await client.auth.getSession();
    return r.data && r.data.session ? r.data.session : null;
  }

  async function requireSession() {
    var s = await session();
    if (!s) { location.replace('/portal/index.html'); return null; }
    return s;
  }

  async function loadProfile(userId) {
    var r = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }

  // Calls a Netlify function with the signed-in client's token.
  async function api(name, body, method) {
    var s = await session();
    var res = await fetch('/.netlify/functions/' + name, {
      method: method || 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: s ? 'Bearer ' + s.access_token : '' },
      body: body ? JSON.stringify(body) : undefined
    });
    var data = await res.json().catch(function () { return {}; });
    return { ok: res.ok, status: res.status, data: data };
  }

  // A filter row that scrolls sideways on a phone fades at its right edge until it is scrolled to the end
  // (or fits), so a cut-off option reads as "there is more".
  var segQueued = false;
  function segEdges() {
    segQueued = false;
    [].forEach.call(document.querySelectorAll('.seg-filter'), function (el) { el.classList.toggle('at-end', el.scrollLeft + el.clientWidth >= el.scrollWidth - 2); });
  }
  function queueSeg() { if (!segQueued) { segQueued = true; requestAnimationFrame(segEdges); } }
  document.addEventListener('scroll', function (e) { if (e.target && e.target.classList && e.target.classList.contains('seg-filter')) queueSeg(); }, true);
  window.addEventListener('resize', queueSeg);
  if (window.MutationObserver) new MutationObserver(queueSeg).observe(document.documentElement, { childList: true, subtree: true });

  // Simple modal. Returns { close }. Escape, a click outside and the × all close it; onClose (optional)
  // runs once it has closed, however that happened. A field the mount focuses keeps the focus.
  var closeCurrent = null, atOpen = {};
  // Typed something into the dialog? Escape and a stray click outside ask before they throw it away.
  function typed() {
    var d = document.querySelector('#scrim .dialog'); if (!d) return false;
    return [].some.call(d.querySelectorAll('textarea, input:not([type=checkbox]):not([type=radio]):not([type=password]):not([type=hidden])'), function (f) {
      var k = f.id || f.name; return f.value !== '' && f.value !== (k && k in atOpen ? atOpen[k] : f.defaultValue);
    });
  }
  function sure() { return !typed() || window.confirm('Close this and lose what you typed?'); }
  function openDialog(html, onMount, onClose) {
    var scrim = document.getElementById('scrim');
    if (!scrim) {
      scrim = document.createElement('div');
      scrim.id = 'scrim'; scrim.className = 'scrim';
      document.body.appendChild(scrim);
    }
    // Pages ship the scrim in their HTML, so wire it on first use, not only when it is created here.
    if (!scrim.dataset.wired) {
      scrim.dataset.wired = '1';
      scrim.addEventListener('click', function (e) { if (e.target === scrim && closeCurrent && sure()) closeCurrent(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && closeCurrent && scrim.classList.contains('open') && sure()) closeCurrent(); });
    }
    // Opening a dialog over another one closes the first (its onClose runs).
    if (closeCurrent) closeCurrent(true);
    var last = document.activeElement;
    scrim.innerHTML = '<div class="dialog" role="dialog" aria-modal="true"><button class="x" type="button" aria-label="Close">×</button>' + html + '</div>';
    scrim.classList.add('open');
    var dialog = scrim.querySelector('.dialog'), title = dialog.querySelector('h2');
    if (title) { title.id = title.id || 'dlgTitle'; dialog.setAttribute('aria-labelledby', title.id); }
    scrim.querySelector('.x').addEventListener('click', function () { close(); });
    closeCurrent = close;
    if (onMount) onMount(dialog, close);
    if (!dialog.contains(document.activeElement)) {
      var first = dialog.querySelector('a, button:not(.x), input, select, textarea');
      if (first) first.focus();
    }
    atOpen = {};
    [].forEach.call(dialog.querySelectorAll('textarea, input'), function (f) { var k = f.id || f.name; if (k) atOpen[k] = f.value; });
    // Tab stays inside the dialog, and the page behind it can't be reached or read out while it is open.
    dialog.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var f = [].filter.call(dialog.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'), function (n) { return !n.disabled && n.offsetParent !== null; });
      if (!f.length) return;
      if (e.shiftKey && (document.activeElement === f[0] || !dialog.contains(document.activeElement))) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    });
    var behind = [].filter.call(document.body.children, function (n) { return n !== scrim && !n.contains(scrim) && n.id !== 'toasts' && !n.inert && !/^(SCRIPT|STYLE)$/.test(n.tagName); });
    behind.forEach(function (n) { n.inert = true; });
    function close(replaced) {
      if (closeCurrent !== close) return;
      closeCurrent = null;
      behind.forEach(function (n) { n.inert = false; });
      if (replaced !== true) {
        scrim.classList.remove('open');
        scrim.innerHTML = '';
        if (last && last.focus && document.contains(last)) last.focus();
      }
      if (onClose) onClose();
    }
    return { close: close };
  }

  // The friendly pop-up for a locked action. Shows only plans the client can move to.
  function planPicker(profile, reason, opts) {
    opts = opts || {};
    var current = profile && profile.plan;
    var list = plansFor(profile);
    var title = opts.title || 'Pick your plan';
    var html = '<h2>' + esc(title) + '</h2>' +
      '<p style="margin-top:0.625rem" class="muted">' + esc(reason || 'That needs an active plan.') + ' Month to month, cancel anytime.</p>' +
      '<div class="plans">' + list.map(function (p) {
        return '<div class="plan"><h3>' + esc(p.name) + '</h3><div class="price">' + money(p.cents) + '<small>per month</small></div>' +
          '<ul>' + p.perks.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
          '<button class="btn btn-block" type="button" data-start-plan="' + esc(p.key) + '">' + (current && profile.plan_status === 'active' ? 'Upgrade to ' : 'Activate ') + esc(p.name) + '</button></div>';
      }).join('') + '</div>' +
      (list.length ? '' : '<p style="margin-top:0.625rem">To change your plan, email <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>. Your rate stays locked.</p>') +
      '<p class="small muted" style="margin-top:0.875rem">Your payment goes through Stripe. Sunstead never sees your card.</p>';
    return openDialog(html, function (dialog, close) {
      dialog.addEventListener('click', function (e) {
        var b = e.target.closest('[data-start-plan]');
        if (b) startCheckout(b.getAttribute('data-start-plan'), b);
      });
    });
  }

  // Records the checkout intent on the server, then sends the client to the Stripe payment link.
  async function startCheckout(planKey, button) {
    if (button) { button.disabled = true; button.textContent = 'Opening checkout…'; }
    var r = await api('start-checkout', { plan: planKey });
    if (!r.ok || !r.data.url) {
      if (button) { button.disabled = false; button.textContent = 'Try again'; }
      var note = document.createElement('p');
      note.className = 'notice warn'; note.style.marginTop = '12px';
      note.textContent = (r.data && r.data.error) || 'We couldn\'t open checkout just now. Please try again in a moment.';
      if (button && button.parentNode) button.parentNode.appendChild(note);
      return;
    }
    location.href = r.data.url;
  }

  // The words a client reads for each step (the backend's state machine, portal/lib/plan-core.js).
  function statusLabel(s) {
    return { submitted: 'Received', in_progress: 'In progress', preview_ready: 'Preview ready', approved: 'Approved', done: 'Live' }[s] || s;
  }

  window.SS = {
    configured: CONFIGURED, client: client, OFFER: OFFER, PLANS: PLANS, PLAN_ORDER: PLAN_ORDER, BUILDS: BUILDS, LEGACY_PLANS: LEGACY_PLANS,
    OFFERED_PLANS: OFFERED_PLANS, OFFERED_BUILDS: OFFERED_BUILDS, EXTRA_PAGE_CENTS: EXTRA_PAGE_CENTS, QUOTED_BUILDS: QUOTED_BUILDS,
    upgradeTargets: upgradeTargets, plansFor: plansFor, planOf: planOf, buildName: buildName,
    esc: esc, money: money, fmtDate: fmtDate, fmtDateTime: fmtDateTime, checkoutUrl: checkoutUrl,
    setup: setup, session: session, requireSession: requireSession, loadProfile: loadProfile, api: api,
    openDialog: openDialog, planPicker: planPicker, startCheckout: startCheckout, statusLabel: statusLabel
  };
})();
