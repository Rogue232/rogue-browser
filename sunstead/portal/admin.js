/* Owner view, inside the same app shell as the client dashboard.
   This file: loading, the shared building blocks every owner view uses (window.SSA), and Billing.
   The views: Clients (home) and one client's page live in admin-clients.js, the exception queue in
   admin-exceptions.js, change requests in admin-requests.js, Messages in admin-messages.js, and the
   Sunstead Fleet (Nick's outbound operations) in admin-fleet.js.
   Reads: the client list and the exception queue come from the admin-console function (service role,
   counted in one place); the rest reads through Row Level Security (admin reads all). Every change goes
   through a server function that re-checks is_admin and writes an audit row. */
(function () {
  'use strict';
  var SS = window.SS, A = window.SSAdminCore, esc = SS.esc, money = A.money;
  var $ = function (id) { return document.getElementById(id); };
  var state = {
    me: null, clients: [], names: {}, requests: [], payments: [], conversations: [], clientMsgs: [], unread: {},
    vendorRun: null, teardowns: [], console: { month: null, clients: [], exceptions: [], unavailable: [] }, consoleError: null, loaded: false
  };

  /* ======================= building blocks ======================= */
  var I = {
    back: '<path d="M15 6l-6 6 6 6"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    mail: '<path d="M4 5h16v14H4z"/><path d="M4 7l8 6 8-6"/>',
    phone: '<path d="M6.6 3.5h2.6l1.5 4.2-2 1.3a11 11 0 0 0 6.3 6.3l1.3-2 4.2 1.5v2.6a2 2 0 0 1-2.2 2A17 17 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.1"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>'
  };
  function ic(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (I[name] || '') + '</svg>';
  }
  // Page head: title, one plain line under it, actions on the right. The first argument (an old section
  // label) is kept for the Fleet view's calls and not shown: the title says where you are.
  function head(eyebrow, title, desc, actions, id) {
    return '<header class="ph"><div class="ph-text"><h1 id="' + (id || 'pageTitle') + '">' + esc(title) + '</h1>' +
      (desc ? '<p class="ph-sub">' + esc(desc) + '</p>' : '') + '</div>' + (actions ? '<div class="ph-actions">' + actions + '</div>' : '') + '</header>';
  }
  function cardHead(eyebrow, title, desc, actions, id) {
    return '<div class="panel-head"><div><h2' + (id ? ' id="' + id + '"' : '') + '>' + esc(title) + '</h2>' +
      (desc ? '<p class="panel-sub">' + esc(desc) + '</p>' : '') + '</div>' + (actions || '') + '</div>';
  }
  // A section in the owner view: the same panel the client dashboard uses.
  function panel(o) {
    var hid = o.id ? o.id + 'H' : '';
    return '<section class="panel' + (o.cls ? ' ' + o.cls : '') + '"' + (o.id ? ' id="' + o.id + '" aria-labelledby="' + hid + '"' : '') + '>' +
      (o.title ? cardHead(null, o.title, o.sub, o.action, hid) : '') + (o.body || '') + '</section>';
  }
  function tile(label, value, change, opts) {
    opts = opts || {};
    return '<div class="tile' + (opts.route ? ' is-link' : '') + '"' + (opts.route ? ' data-go="' + esc(opts.route) + '" role="link" tabindex="0"' : '') + '>' +
      '<span class="tile-label">' + esc(label) + '</span><b class="tile-value">' + esc(value) + '</b>' +
      (change ? '<span class="chip ' + (change.dir || 'flat') + '">' + esc(change.text) + '</span>' : '') + (opts.sub ? '<span class="tile-sub">' + esc(opts.sub) + '</span>' : '') + '</div>';
  }
  function avatar(name, tone) { return '<span class="avatar' + (tone ? ' ' + tone : '') + '" aria-hidden="true">' + esc(A.initials(name)) + '</span>'; }
  function pill(text, cls) { return '<span class="pill ' + (cls || '') + '">' + esc(text) + '</span>'; }
  function row(o) {
    var tag = o.href ? 'a' : 'div';
    return '<li><' + tag + ' class="rrow' + (o.href ? ' is-link' : '') + '"' + (o.href ? ' href="' + esc(o.href) + '"' : '') + '>' + (o.avatarHtml != null ? o.avatarHtml : avatar(o.avatar || o.name, o.tone)) +
      '<span class="rrow-main"><b class="rrow-name">' + esc(o.name) + '</b>' + (o.meta ? '<span class="rrow-meta">' + esc(o.meta) + '</span>' : '') + '</span>' +
      (o.right ? '<span class="rrow-right">' + o.right + '</span>' : '') + '</' + tag + '>' + (o.after || '') + '</li>';
  }
  function list(rows, empty) { return rows.length ? '<ul class="rlist">' + rows.join('') + '</ul>' : emptyState(empty[0], empty[1]); }
  function emptyState(title, line) { return '<div class="empty"><p class="empty-title">' + esc(title) + '</p>' + (line ? '<p>' + esc(line) + '</p>' : '') + '</div>'; }
  // Billing and site states from admin-console, as a pill tone.
  var BILL_TONE = { failed: 'bad', pending: 'pending', ended: 'none', none: 'none', comp: 'comp', free_month: 'ok', active: 'ok', held: 'pending' };
  var SITE_TONE = { down: 'bad', warn: 'pending', up: 'ok', not_live: 'none', unknown: 'none' };
  function billingPill(b) { return b ? pill(b.label, BILL_TONE[b.key] || 'none') : ''; }
  function sitePill(s) { return s ? pill(s.label, SITE_TONE[s.key] || 'none') : ''; }
  function statusPill(c) {
    var row = consoleRow(c.id);
    if (row) return billingPill(row.billing);
    return pill(c.plan_status === 'active' ? 'Active' : c.plan_status === 'pending' ? 'Checkout not finished' : c.plan_status === 'inactive' ? 'Plan ended' : 'No plan', c.plan_status === 'active' ? 'ok' : 'none');
  }
  function consoleRow(id) { return state.console.clients.filter(function (r) { return r.id === id; })[0] || null; }
  function name(id) { var c = state.names[id]; return c ? (c.business_name || c.email) : 'Unknown client'; }
  function planName(key) { return A.PLAN_NAMES[key] || (key ? 'Older plan' : 'No plan'); }
  function planLine(c) {
    if (!c.plan) return 'No plan';
    var cents = c.locked_rate_cents || A.PLAN_CENTS[c.plan] || 0;
    return planName(c.plan) + (cents ? ' · ' + money(cents) + '/mo' : '');
  }
  function day(iso) { return iso ? new Date(String(iso).length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }
  function when(iso) { return iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; }
  function ago(iso) {
    if (!iso) return '';
    var d = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
    return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 60 ? d + ' days ago' : day(iso);
  }
  // A confirmation whose sentence the server wrote: it says exactly what will happen. Shown in full
  // ink (never muted) and focus starts on Cancel, so a held or doubled Enter can't answer yes.
  function restate(title, sentence, yes) {
    return new Promise(function (resolve) {
      var answered = false;
      SS.openDialog('<h2>' + esc(title) + '</h2><p class="restate">' + esc(sentence) + '</p><div class="actions" style="margin-top:1.125rem"><button type="button" class="btn btn-sm" data-yes>' + esc(yes) + '</button><button type="button" class="btn btn-ghost btn-sm" data-no>Cancel</button></div>', function (dialog, close) {
        dialog.querySelector('[data-yes]').addEventListener('click', function () { answered = true; close(); resolve(true); });
        dialog.querySelector('[data-no]').addEventListener('click', function () { close(); });
        dialog.querySelector('[data-no]').focus();
        var obs = new MutationObserver(function () { if (!document.getElementById('scrim').classList.contains('open')) { obs.disconnect(); if (!answered) resolve(false); } });
        obs.observe(document.getElementById('scrim'), { attributes: true, attributeFilter: ['class'] });
      });
    });
  }
  // Every button press is an intent: the button reads Pending while the server works, and the caller
  // shows Confirmed (or that it did not go through) from what comes back. When the server answers that
  // the action needs a second press, its own sentence is shown and only "yes" sends the request again,
  // carrying that sentence's token. Resolves like SS.api, or { cancelled: true } when the answer was no.
  async function intent(btn, fn, body, opts) {
    opts = opts || {};
    busy(btn, true, 'Pending…'); lines(true);
    var r = await SS.api(fn, body);
    if (r.status === 409 && r.data && r.data.needs_confirm) {
      busy(btn, false);
      var yes = await restate(opts.title || 'Check this first', r.data.restate, opts.yes || 'Yes, go ahead');
      if (!yes) { lines(false); if (btn && btn.focus) btn.focus(); return { ok: false, cancelled: true, status: 0, data: {} }; }
      busy(btn, true, 'Pending…');
      r = await SS.api(fn, Object.assign({}, body, { confirm: r.data.token }));
    }
    busy(btn, false);
    if (!r.ok) lines(false);
    return r;
  }
  // The view's status line says Pending while the server works. A no clears it (the view then says
  // why); on a yes the view re-renders and fills it with Confirmed.
  function lines(pending) {
    var els = document.querySelectorAll('.intent-line');
    for (var i = 0; i < els.length; i++) {
      els[i].className = 'intent-line' + (pending ? ' pending' : '');
      els[i].innerHTML = pending ? '<b>Pending.</b> <span>Sent. Waiting for the answer.</span>' : '';
    }
  }
  // The line under a screen's head that says what the last press did: "Confirmed. …" or "Did not go
  // through. …". It is put on the page empty and filled a moment later, so a screen reader reads it out.
  // flash: what confirmLine is about to put in it, so the line keeps its height and nothing jumps.
  function intentLine(id, flash) { return '<p class="intent-line' + (flash ? ' holding' : '') + '" id="' + id + '" role="status" aria-live="polite"></p>'; }
  function confirmLine(id, flash) {
    if (!flash) return;
    setTimeout(function () {
      var el = document.getElementById(id); if (!el) return;
      el.className = 'intent-line ' + (flash.kind === 'ok' ? 'ok' : 'bad');
      el.innerHTML = (flash.kind === 'ok' ? ic('check') + '<b>Confirmed.</b> ' : '<b>Did not go through.</b> ') + '<span>' + esc(flash.text) + '</span>';
    }, 60);
  }
  function busy(btn, on, text) { if (!btn) return; if (on) { btn.dataset.label = btn.innerHTML; btn.textContent = text || 'Working…'; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); } else { if (btn.dataset.label) btn.innerHTML = btn.dataset.label; btn.disabled = false; btn.removeAttribute('aria-busy'); } }
  function toast(t, k) { window.SSShell.toast(t, k); }
  // A yes/no question in the portal's own dialog. Resolves true only on the yes button.
  // careful: for an action that moves money. Focus starts on Cancel, so a held or doubled Enter can't answer yes.
  function ask(title, text, yes, careful) {
    return new Promise(function (resolve) {
      var answered = false;
      SS.openDialog('<h2>' + esc(title) + '</h2><p class="muted" style="margin-top:0.5rem">' + esc(text) + '</p><div class="actions" style="margin-top:1.125rem"><button type="button" class="btn btn-sm" data-yes>' + esc(yes) + '</button><button type="button" class="btn btn-ghost btn-sm" data-no>Cancel</button></div>', function (dialog, close) {
        dialog.querySelector('[data-yes]').addEventListener('click', function () { answered = true; close(); resolve(true); });
        dialog.querySelector('[data-no]').addEventListener('click', function () { close(); });
        if (careful) dialog.querySelector('[data-no]').focus();
        var obs = new MutationObserver(function () { if (!document.getElementById('scrim').classList.contains('open')) { obs.disconnect(); if (!answered) resolve(false); } });
        obs.observe(document.getElementById('scrim'), { attributes: true, attributeFilter: ['class'] });
      });
    });
  }
  function showMsg(el, text, cls) { if (!el) return; el.className = 'notice ' + (cls || ''); el.textContent = text; el.hidden = false; }

  /* ======================= data ======================= */
  async function load() {
    var q = await Promise.all([
      SS.client.from('profiles').select('id,email,business_name,owner_first_name,phone,domain,plan,plan_status,pending_plan,account_type,locked_rate_cents,build,is_admin,next_billing_date,trial_ends_at,stripe_customer_id,created_at').order('created_at', { ascending: false }),
      SS.client.from('requests').select('*').order('created_at', { ascending: false }).limit(1000),
      SS.client.from('unmatched_payments').select('*').is('resolved_account_id', null).order('created_at', { ascending: true }),
      SS.client.from('conversations').select('business_id,last_message_at,sunstead_read_at').order('last_message_at', { ascending: false }).limit(500),
      SS.client.from('messages').select('business_id,created_at,from_sunstead').eq('from_sunstead', false).order('created_at', { ascending: false }).limit(2000),
      // Per-client vendor costs (empty until supabase/migration-vendors-dec6.sql has run).
      SS.client.from('vendor_audit_runs').select('*').order('ran_at', { ascending: false }).limit(1),
      SS.client.from('vendor_teardowns').select('*').order('created_at', { ascending: false }).limit(50),
      SS.api('admin-console', null, 'GET')
    ]);
    if (q.slice(0, 5).some(function (r) { return r.error; })) throw new Error('load');
    state.clients = q[0].data; state.requests = q[1].data; state.payments = q[2].data; state.conversations = q[3].data; state.clientMsgs = q[4].data;
    state.vendorRun = (!q[5].error && q[5].data && q[5].data[0]) || null; state.teardowns = (!q[6].error && q[6].data) || [];
    var con = q[7];
    // The server's gate: a session without the code, or an owner account that must set two-step up first.
    if (!con.ok && con.data && (con.data.reason === 'mfa_challenge' || con.data.reason === 'mfa_enroll')) { var g = new Error('gate'); g.reason = con.data.reason; throw g; }
    if (con.ok) { state.console = con.data; state.consoleError = null; }
    else state.consoleError = (con.data && con.data.error) || 'The client list didn\'t load.';
    state.names = {}; state.clients.forEach(function (c) { state.names[c.id] = c; });
    state.unread = A.unreadByBusiness(state.conversations, state.clientMsgs);
    state.loaded = true;
    badges();
  }
  function badges() {
    var unread = Object.keys(state.unread).reduce(function (s, k) { return s + state.unread[k]; }, 0);
    window.SSShell.badge('messages', unread);
    window.SSShell.badge('requests', A.requestStats(state.requests, new Date()).overdue);
    window.SSShell.badge('exceptions', (state.console.exceptions || []).length);
    window.SSShell.badge('billing', state.payments.length);
  }
  async function refresh() {
    try { await load(); } catch (e) { toast('Some numbers didn\'t refresh. Reload the page to try again.', 'warn'); return; }
    var cur = window.SSShell.current(), v = window.SSViews[cur]; if (v && v.show) v.show();
  }

  /* ======================= Billing ======================= */
  // What needs sorting in billing: payments that didn't find their account, checkouts nobody finished,
  // plans that ended, and the phone-line check (Front Desk lines released, the monthly vendor audit).
  function renderBilling() {
    window.SSShell.setSub(null);
    var people = state.clients.filter(function (c) { return !c.is_admin; });
    var pending = people.filter(function (c) { return c.plan_status === 'pending'; });
    var ended = people.filter(function (c) { return c.plan_status === 'inactive'; });
    var options = people.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc((c.business_name || c.email) + ' (' + c.email + ')') + '</option>'; }).join('');
    $('billingRoot').innerHTML =
      head('Billing', 'Billing', 'Payments to match, checkouts nobody finished, plans that ended, and the phone-line check. Stripe stays the record; this is what needs you.', null, 'billTitle') +
      '<div class="grid-main">' +
        '<div class="col">' +
          panel({ id: 'umPanel', title: 'Payments that didn\'t match an account', sub: state.payments.length ? 'Pick the client it belongs to. Linking activates them exactly like a normal checkout.' : null,
            body: state.payments.length ? '<ul class="items">' + state.payments.map(function (p) {
              return '<li class="item item-col"><div class="item-main"><b>' + esc(money(p.amount_cents)) + ' ' + (p.mode === 'subscription' ? 'monthly plan' : 'one-time') + ' payment</b>' +
                '<span class="item-meta">Paid with ' + esc(p.email || 'an unknown email') + ' · ' + esc(day(p.created_at)) + '</span></div>' +
                '<form class="link-form" data-link-form="' + esc(p.id) + '" novalidate><label class="sr-only" for="lk' + esc(p.id) + '">Client for this payment</label>' +
                '<select id="lk' + esc(p.id) + '" required><option value="">Choose the client</option>' + options + '</select><button class="btn btn-sm" type="submit">Link and activate</button>' +
                '<div class="notice" hidden></div></form></li>';
            }).join('') + '</ul>' : emptyState('Every payment is matched', 'A payment whose email doesn\'t match an account shows up here.') }) +
          panel({ id: 'pendPanel', title: 'Checkouts not finished', sub: pending.length ? 'They started a plan but the payment didn\'t complete.' : null,
            body: list(pending.map(function (c) { return row({ href: '#/clients/' + c.id, name: c.business_name || c.email, meta: c.email + ' · signed up ' + day(c.created_at), right: pill('Not finished', 'pending') }); }),
              ['No unfinished checkouts', 'Anyone who starts a plan and doesn\'t pay shows up here.']) }) +
          panel({ id: 'endPanel', title: 'Plans that ended',
            body: list(ended.map(function (c) { return row({ href: '#/clients/' + c.id, name: c.business_name || c.email, meta: c.email + (c.plan ? ' · was on ' + planName(c.plan) : ''), right: pill('Ended', 'none') }); }),
              ['No plans have ended', 'Cancelled plans show up here.']) }) +
        '</div>' +
        '<div class="col">' + vendorPanel() + '</div>' +
      '</div>';
  }
  function vendorPanel() {
    var run = state.vendorRun, ex = (run && run.exceptions) || [];
    var status = !run ? 'The first monthly check runs with the next daily run.' : ex.length ? 'Last check ' + day(run.ran_at) + ': ' + ex.length + (ex.length === 1 ? ' thing' : ' things') + ' to fix.' : 'Last check ' + day(run.ran_at) + ': every phone line and domain matched an active client.';
    return panel({ id: 'vendPanel', title: 'Phone lines and domains', sub: 'Once a month every Retell line and Porkbun domain is checked against active clients. Lines are released the day Front Desk ends.',
      body: '<p class="rt-line"><span class="dot ' + (!run ? '' : ex.length ? 'down' : 'up') + '" aria-hidden="true"></span> ' + esc(status) + '</p>' +
        (ex.length ? '<ul class="items">' + ex.map(function (x) { return '<li class="item"><div class="item-main"><b>' + esc((x.client ? x.client + ': ' : '') + x.item) + '</b><span class="item-meta">' + esc(x.problem) + '</span></div></li>'; }).join('') + '</ul>' : '') +
        '<h3 class="group-head">Lines released<span>Last 50</span></h3>' +
        (state.teardowns.length ? '<ul class="items compact">' + state.teardowns.slice(0, 12).map(function (t) {
          return '<li class="item"><div class="item-main"><b>' + esc(t.business_name || name(t.account_id)) + '</b><span class="item-meta">' + esc(t.vendor + ' ' + (t.kind || 'item') + ' · ' + day(t.created_at)) + '</span></div>' +
            '<span class="item-side">' + pill(t.ok ? 'Released' : t.resolved_at ? 'Fixed by hand' : 'Still active', t.ok || t.resolved_at ? 'ok' : 'bad') + '</span></li>';
        }).join('') + '</ul>' : '<p class="muted small">No Front Desk line has been released yet.</p>') });
  }
  async function linkPayment(form) {
    var sel = form.querySelector('select'), btn = form.querySelector('button'), msg = form.querySelector('.notice'), acct = sel.value;
    if (!acct) { showMsg(msg, 'Choose the client first.', 'warn'); sel.focus(); return; }
    busy(btn, true, 'Linking…');
    var r = await SS.api('admin-account', { action: 'link', payment_id: form.getAttribute('data-link-form'), account_id: acct });
    busy(btn, false);
    if (!r.ok) { showMsg(msg, r.data.error || 'That didn\'t link. Please try again.', 'warn'); return; }
    toast('Linked. ' + name(acct) + ' is active.', 'ok');
    await refresh();
  }

  /* ======================= wiring ======================= */
  document.addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]'); if (go) { window.SSShell.go(go.getAttribute('data-go')); }
  });
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-go]')) { e.preventDefault(); window.SSShell.go(e.target.getAttribute('data-go')); }
  });
  document.addEventListener('submit', function (e) { var f = e.target.closest('[data-link-form]'); if (f) { e.preventDefault(); linkPayment(f); } });
  $('signOut').addEventListener('click', async function () { await SS.client.auth.signOut(); location.replace('/portal/index.html'); });

  window.SSViews = window.SSViews || {};
  window.SSViews.billing = { show: renderBilling };

  window.SSShell.addProvider(function () {
    if (!state.loaded) return [];
    var items = [
      { group: 'Actions', label: 'Add a complimentary client', keywords: 'comp friend invite free', run: function () { location.hash = '#/clients'; setTimeout(function () { var b = document.querySelector('[data-comp-open]'); if (b) b.click(); }, 80); } },
      { group: 'Actions', label: 'Open the exception queue', keywords: 'problems failed down missing', run: function () { location.hash = '#/exceptions'; } }
    ];
    state.clients.filter(function (c) { return !c.is_admin; }).slice(0, 300).forEach(function (c) {
      items.push({ group: 'Clients', label: c.business_name || c.email, hint: c.email, keywords: (c.domain || '') + ' ' + (c.owner_first_name || '') + ' ' + planName(c.plan), run: function () { location.hash = '#/clients/' + c.id; } });
    });
    state.requests.slice(0, 150).forEach(function (r) {
      items.push({ group: 'Change requests', label: r.title, hint: name(r.account_id) + ' · ' + window.SSRequestCore.statusLabel(r.status), keywords: r.type, run: function () { location.hash = '#/requests/' + r.id; } });
    });
    return items;
  });

  window.SSA = {
    state: state, head: head, cardHead: cardHead, panel: panel, tile: tile, avatar: avatar, pill: pill, row: row, list: list, emptyState: emptyState,
    statusPill: statusPill, billingPill: billingPill, sitePill: sitePill, consoleRow: consoleRow, name: name, planName: planName, planLine: planLine,
    ic: ic, day: day, when: when, ago: ago, ask: ask, restate: restate, intent: intent, intentLine: intentLine, confirmLine: confirmLine, busy: busy, toast: toast, showMsg: showMsg, refresh: refresh, BILL_TONE: BILL_TONE, SITE_TONE: SITE_TONE
  };

  // The requirement is on and this owner account hasn't set two-step sign-in up: nothing else loads.
  function mfaGate() {
    var el = $('mfaGate');
    el.hidden = false;
    el.innerHTML = '<div class="enroll-gate"></div>';
    window.SSTrust.enroll(el.querySelector('.enroll-gate'), { h: 'h1', required: true, done: function () { location.reload(); } });
  }

  /* ======================= start ======================= */
  async function init() {
    if (!SS.setup($('setup'))) { $('loading').hidden = true; return; }
    var s = await SS.requireSession(); if (!s) return;
    // Password in, code not yet: finish signing in on the sign-in page, then come back here.
    if (window.SSTrust && await window.SSTrust.needsCode()) { location.replace('/portal/index.html?next=' + encodeURIComponent('/portal/admin.html' + location.hash)); return; }
    var me = await SS.loadProfile(s.user.id);
    if (!me || !me.is_admin) { $('loading').hidden = true; $('gate').hidden = false; return; }
    state.me = me;
    // Emails link to admin.html#r-<request id>; send those to the request's page.
    var m = (location.hash || '').match(/^#r-([0-9a-f-]{36})$/i);
    if (m) history.replaceState(null, '', location.pathname + '#/requests/' + m[1]);
    try { await load(); } catch (e) {
      $('loading').hidden = true;
      if (e.reason === 'mfa_challenge') { location.replace('/portal/index.html?next=' + encodeURIComponent('/portal/admin.html' + location.hash)); return; }
      if (e.reason === 'mfa_enroll') { mfaGate(); return; }
      $('setup').innerHTML = '<div class="notice warn" role="alert">Some data didn\'t load. Refresh the page to try again.</div>';
      return;
    }
    $('loading').hidden = true; $('app').hidden = false;
    window.SSShell.start();
    document.dispatchEvent(new CustomEvent('ss:admin-ready'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
