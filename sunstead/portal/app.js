/* Sunstead client portal — shared helpers. Loaded by every portal page after config.js and the Supabase script. */
(function () {
  'use strict';

  var CFG = window.SUNSTEAD_CONFIG || {};
  var CONFIGURED = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);
  var client = CONFIGURED ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  }) : null;

  // Mirrors netlify/lib/catalog.js (names, prices, which products are sold). Payment links are NOT here:
  // the browser never needs them — start-checkout returns the link from the server's one Stripe ID list.
  var PLANS = {
    // The three plans sold today. Each includes everything in the plan before it. Email only, no texts.
    core: { key: 'core', name: 'Core', cents: 15000, offered: true, freeMonth: true, tagline: 'Built to be found.',
      perks: ['A daily automatic check of your site', 'Titles, descriptions and schema for each service and town; sitemap submitted', 'Google Business Profile set up correctly', 'An instant email alert for every quote request', 'Your lead count every month, real requests only', 'Up to 2 small updates a month', 'Hosting included'] },
    autopilot: { key: 'autopilot', name: 'Autopilot', cents: 25000, offered: true, freeMonth: true, tagline: 'Follow-up that runs itself.',
      perks: ['Everything in Core', 'A reply email to every new lead within a minute, in your name', 'Quote follow-ups on day 2 and day 7, until you mark the job won or lost', 'A review request when you mark a job done', 'Won and lost counts in your monthly report', 'A chat assistant on your website'] },
    front_desk: { key: 'front_desk', name: 'Front Desk', cents: 55000, offered: true, freeMonth: false, setupCents: 35000, tagline: 'Never miss a lead.',
      perks: ['Everything in Autopilot', 'An AI phone line that answers your missed calls: after hours, when you are busy, when nobody picks up', 'An email summary of every call it answers', 'You keep your number: unanswered calls forward to the line'] },
    // Legacy plans: grandfathered clients only, never sold.
    upkeep: { key: 'upkeep', name: 'Upkeep', cents: 7500, legacy: true,
      perks: ['Unlimited changes — one request at a time', 'Live in about 5 business days', 'Monthly site report', 'Housekeeping included', 'Hosting included', 'Your own dashboard for requests'] },
    upkeep_large: { key: 'upkeep_large', name: 'Priority', cents: 15000, legacy: true,
      perks: ['Unlimited changes — one request at a time', 'Live in 2–3 business days', 'Same-day urgent fixes', 'Monthly site report', 'Housekeeping included', 'Hosting included'] },
    managed: { key: 'managed', name: 'Managed', cents: 39900, legacy: true,
      perks: ['Unlimited changes — one request at a time', 'About 48-hour turnaround', 'Quarterly section refresh — planned by us', 'Monthly report: visits, submissions & fixes', 'Google Business Profile kept in sync', 'Housekeeping included', 'Hosting included'] }
  };
  var PLAN_ORDER = ['upkeep', 'core', 'upkeep_large', 'autopilot', 'managed', 'front_desk'];
  var OFFERED_PLANS = ['core', 'autopilot', 'front_desk'];
  var BUILDS = {
    one_pager_launch: { name: 'One-pager', cents: 95000 },
    website_launch: { name: 'Website', cents: 195000 },
    // Legacy names, so a grandfathered client's build still shows its name.
    preview_build: { name: 'Preview Build', cents: 15000, legacy: true },
    one_pager: { name: 'One-Pager', cents: 19900, legacy: true },
    standard: { name: 'Standard Site', cents: 44900, legacy: true },
    portal_build: { name: 'Client Portal', cents: 129900, legacy: true }
  };
  var OFFERED_BUILDS = ['one_pager_launch', 'website_launch'];
  var EXTRA_PAGE_CENTS = 20000;
  // The Ambitious Build has no fixed price: custom scope, quoted free (catalog.js QUOTED_BUILDS).
  var QUOTED_BUILDS = [{ key: 'ambitious', name: 'Ambitious Build', note: 'Custom scope, quoted free' }];

  // Same rule as the server: only offered plans ranked above the current one; a grandfathered
  // client keeps their plan (changes go through hello@ by email).
  function upgradeTargets(current) {
    if (PLANS[current] && PLANS[current].legacy) return [];
    var i = PLAN_ORDER.indexOf(current);
    return PLAN_ORDER.slice(i + 1).filter(function (k) { return OFFERED_PLANS.indexOf(k) !== -1; }).map(function (k) { return PLANS[k]; });
  }
  // Plans this client can start right now: an upgrade if active; otherwise an offered plan or
  // restarting their own grandfathered plan.
  function plansFor(profile) {
    var current = profile && profile.plan;
    if (current && profile.plan_status === 'active') return upgradeTargets(current);
    var keys = OFFERED_PLANS.slice();
    if (current && PLANS[current] && PLANS[current].legacy) keys.unshift(current);
    return keys.map(function (k) { return PLANS[k]; });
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

  // Simple modal. Returns { close }. Escape and the × both close it.
  // The open dialog's close function (Escape and a click outside always close the current one).
  var closeCurrent = null;
  function openDialog(html, onMount) {
    var scrim = document.getElementById('scrim');
    if (!scrim) {
      scrim = document.createElement('div');
      scrim.id = 'scrim'; scrim.className = 'scrim';
      document.body.appendChild(scrim);
    }
    // Pages ship the scrim in their HTML, so wire it on first use, not only when it is created here.
    if (!scrim.dataset.wired) {
      scrim.dataset.wired = '1';
      scrim.addEventListener('click', function (e) { if (e.target === scrim && closeCurrent) closeCurrent(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && closeCurrent && scrim.classList.contains('open')) closeCurrent(); });
    }
    var last = document.activeElement;
    scrim.innerHTML = '<div class="dialog" role="dialog" aria-modal="true"><button class="x" type="button" aria-label="Close">×</button>' + html + '</div>';
    scrim.classList.add('open');
    scrim.querySelector('.x').addEventListener('click', close);
    if (onMount) onMount(scrim.querySelector('.dialog'), close);
    var first = scrim.querySelector('.dialog a, .dialog button:not(.x)');
    if (first) first.focus();
    function close() {
      if (closeCurrent !== close) return;
      closeCurrent = null;
      scrim.classList.remove('open');
      scrim.innerHTML = '';
      if (last && last.focus) last.focus();
    }
    closeCurrent = close;
    return { close: close };
  }

  // The friendly pop-up for a locked action. Shows only plans the client can move to.
  function planPicker(profile, reason, opts) {
    opts = opts || {};
    var current = profile && profile.plan;
    var list = plansFor(profile);
    var title = opts.title || 'Pick your plan';
    var html = '<span class="eyebrow">Your plan</span><h2 style="margin-top:8px">' + esc(title) + '</h2>' +
      '<p style="margin-top:10px" class="muted">' + esc(reason || 'That needs an active plan.') + ' Month to month, cancel anytime.</p>' +
      '<div class="plans">' + list.map(function (p) {
        return '<div class="plan"><h3>' + esc(p.name) + '</h3><div class="price">' + money(p.cents) + '<small>per month</small></div>' +
          '<ul>' + p.perks.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
          '<button class="btn btn-block" type="button" data-start-plan="' + esc(p.key) + '">' + (current && profile.plan_status === 'active' ? 'Upgrade to ' : 'Activate ') + esc(p.name) + '</button></div>';
      }).join('') + '</div>' +
      (list.length ? '' : '<p style="margin-top:10px">To change your plan, email <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>. Your rate stays locked.</p>') +
      '<p class="small muted" style="margin-top:14px">Your payment goes through Stripe. Sunstead never sees your card.</p>';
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

  function statusLabel(s) {
    return { submitted: 'Submitted', in_progress: 'In progress', preview_ready: 'Preview ready', approved: 'Approved', done: 'Done' }[s] || s;
  }

  window.SS = {
    configured: CONFIGURED, client: client, PLANS: PLANS, PLAN_ORDER: PLAN_ORDER, BUILDS: BUILDS,
    OFFERED_PLANS: OFFERED_PLANS, OFFERED_BUILDS: OFFERED_BUILDS, EXTRA_PAGE_CENTS: EXTRA_PAGE_CENTS, QUOTED_BUILDS: QUOTED_BUILDS,
    upgradeTargets: upgradeTargets, plansFor: plansFor,
    esc: esc, money: money, fmtDate: fmtDate, fmtDateTime: fmtDateTime, checkoutUrl: checkoutUrl,
    setup: setup, session: session, requireSession: requireSession, loadProfile: loadProfile, api: api,
    openDialog: openDialog, planPicker: planPicker, startCheckout: startCheckout, statusLabel: statusLabel
  };
})();
