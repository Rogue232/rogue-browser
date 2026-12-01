/* Sunstead client portal — shared helpers. Loaded by every portal page after config.js and the Supabase script. */
(function () {
  'use strict';

  var CFG = window.SUNSTEAD_CONFIG || {};
  var CONFIGURED = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);
  var client = CONFIGURED ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  }) : null;

  // Mirrors netlify/lib/catalog.js. Keep the two in step when prices change.
  var PLANS = {
    upkeep: { key: 'upkeep', name: 'Upkeep', cents: 7500, link: 'https://buy.stripe.com/eVq4gs9Mfdm6b2X4LV9Zm07',
      perks: ['Unlimited changes — one request at a time', 'Live in about 5 business days', 'Monthly site health check & report', 'Housekeeping included', 'Hosting included', 'Your own dashboard for requests'] },
    upkeep_large: { key: 'upkeep_large', name: 'Priority', cents: 15000, link: 'https://buy.stripe.com/7sY14g3nRgyidb50vF9Zm08',
      perks: ['Unlimited changes — one request at a time', 'Live in 2–3 business days', 'Same-day urgent fixes', 'Monthly site health check & report', 'Housekeeping included', 'Hosting included'] },
    managed: { key: 'managed', name: 'Managed', cents: 39900, link: 'https://buy.stripe.com/00w8wI0bF81Mdb592b9Zm09',
      perks: ['Unlimited changes — one request at a time', 'About 48-hour turnaround', 'Quarterly section refresh — planned by us', 'Monthly report: visits, submissions & fixes', 'Google Business Profile kept in sync', 'Monthly site health check & report', 'Housekeeping included', 'Hosting included'] }
  };
  var PLAN_ORDER = ['upkeep', 'upkeep_large', 'managed'];
  var BUILDS = {
    one_pager: { name: 'One-Pager', cents: 19900, link: 'https://buy.stripe.com/aFa5kwcYr0zk8UPfqz9Zm00' },
    standard: { name: 'Standard Site', cents: 44900, link: 'https://buy.stripe.com/fZudR2bUn1Do0ojfqz9Zm01' },
    preview_build: { name: 'Preview Build', cents: 15000, link: 'https://buy.stripe.com/7sYaEQ2jN5TEgnh0vF9Zm03' },
    portal_build: { name: 'Client Portal', cents: 129900, link: 'https://buy.stripe.com/3cIdR29Mfeqa4EzguD9Zm0c' }
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(cents) {
    if (cents == null) return '—';
    var d = cents / 100;
    return '$' + (Number.isInteger(d) ? d.toString() : d.toFixed(2));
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
    var list = PLAN_ORDER.filter(function (k) {
      if (!current || profile.plan_status !== 'active') return true;
      return PLAN_ORDER.indexOf(k) > PLAN_ORDER.indexOf(current);
    }).map(function (k) { return PLANS[k]; });
    var title = opts.title || 'Pick a plan and you\'re live';
    var html = '<span class="eyebrow">Your plan</span><h2 style="margin-top:8px">' + esc(title) + '</h2>' +
      '<p style="margin-top:10px" class="muted">' + esc(reason || 'That needs an active plan.') + ' Plans are month-to-month, and you can cancel anytime.</p>' +
      '<div class="plans">' + list.map(function (p) {
        return '<div class="plan"><h3>' + esc(p.name) + '</h3><div class="price">' + money(p.cents) + '<small>per month</small></div>' +
          '<ul>' + p.perks.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
          '<button class="btn btn-block" type="button" data-start-plan="' + esc(p.key) + '">' + (current && profile.plan_status === 'active' ? 'Upgrade to ' : 'Activate ') + esc(p.name) + '</button></div>';
      }).join('') + '</div>' +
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
    esc: esc, money: money, fmtDate: fmtDate, fmtDateTime: fmtDateTime, checkoutUrl: checkoutUrl,
    setup: setup, session: session, requireSession: requireSession, loadProfile: loadProfile, api: api,
    openDialog: openDialog, planPicker: planPicker, startCheckout: startCheckout, statusLabel: statusLabel
  };
})();
