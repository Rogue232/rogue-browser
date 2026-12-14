/* Owner view: Fleet (#/fleet). Reads what the owner's HQ app pushes in (fleet_* tables, filled only by the
   signed fleet-sync function) through Row Level Security, and updates live while it is open (Supabase
   realtime, with a 60-second refresh as a fallback). Controls holds the Fleet Pause switch: any admin can
   pause, only the owner can resume (the fleet-control function decides). Nothing here is sample data:
   until HQ pushes, each section says so. */
(function () {
  'use strict';
  var SS = window.SS, U = window.SSA, A = window.SSAdminCore, esc = SS.esc, money = A.money;
  var $ = function (id) { return document.getElementById(id); };
  var TABLES = ['fleet_clients', 'fleet_pods', 'fleet_queue', 'fleet_money', 'fleet_risks', 'fleet_controls', 'fleet_sync_runs', 'outbox'];
  var F = { loaded: false, error: null, clients: [], pods: [], queue: [], money: [], risks: [], controls: null, runs: [], held: 0, canResume: null };
  var live = null, timer = null, pending = null;

  function ago(iso) {
    if (!iso) return 'never';
    var s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' d ago';
  }
  function at(iso) { return iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; }
  function tone(s) {
    s = String(s || '').toLowerCase();
    if (/^(ok|live|active|healthy|up|sent|running)$/.test(s)) return 'active';
    if (/^(warn|degraded|queued|pending|held|setup|building|medium)$/.test(s)) return 'pending';
    if (/^(down|failed|error|offline|paused|high|critical|cancelled)$/.test(s)) return 'inactive';
    return '';
  }
  function label(s) { s = String(s || '').replace(/_/g, ' '); return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Unknown'; }
  var KIND = { lead_reply: 'Instant reply to a new lead', followup_day2: 'Quote follow-up, day 2', followup_day7: 'Quote follow-up, day 7', review_request: 'Review request', report: 'Monthly report' };
  var SEV = { critical: 0, high: 1, medium: 2, low: 3 };
  function sev(r) { var v = SEV[String(r.severity || '').toLowerCase()]; return v == null ? 9 : v; }
  function clientName(id) {
    for (var i = 0; i < F.clients.length; i++) if (F.clients[i].id === id) return F.clients[i].business_name || id;
    return id || 'Fleet-wide';
  }

  async function load() {
    var db = SS.client;
    var res = await Promise.all([
      db.from('fleet_clients').select('*').order('business_name', { ascending: true }).limit(500),
      db.from('fleet_pods').select('*').order('name', { ascending: true }).limit(200),
      db.from('fleet_queue').select('*').in('status', ['queued', 'held', 'failed']).order('scheduled_for', { ascending: true, nullsFirst: false }).limit(200),
      db.from('fleet_money').select('*').order('day', { ascending: false }).limit(60),
      db.from('fleet_risks').select('*').order('opened_at', { ascending: false }).limit(200),
      db.from('fleet_controls').select('*').eq('id', 1).maybeSingle(),
      db.from('fleet_sync_runs').select('*').order('received_at', { ascending: false }).limit(5),
      db.from('outbox').select('id', { count: 'exact', head: true }).in('status', ['held', 'sending'])
    ]);
    var failed = res.filter(function (r) { return r.error; })[0];
    if (failed) { F.error = failed.error.message || 'The fleet tables could not be read.'; F.loaded = true; return; }
    F.error = null;
    F.clients = res[0].data || []; F.pods = res[1].data || []; F.queue = res[2].data || []; F.money = res[3].data || [];
    F.risks = res[4].data || []; F.controls = res[5].data || { paused: false }; F.runs = res[6].data || []; F.held = res[7].count || 0;
    F.loaded = true;
  }
  async function resumeRight() {
    if (F.canResume !== null) return;
    var r = await SS.api('fleet-control', { action: 'status' });
    F.canResume = !!(r.ok && r.data && r.data.can_resume);
  }

  function controlsCard() {
    var c = F.controls || { paused: false }, paused = !!c.paused;
    var hqHeld = F.queue.filter(function (q) { return q.status === 'held'; }).length;
    var waiting = F.held + hqHeld;
    var btn = paused
      ? (F.canResume ? '<button type="button" class="btn" data-fleet="resume">Resume sends</button>' : '<button type="button" class="btn btn-ghost" disabled>Only the owner can resume</button>')
      : '<button type="button" class="btn btn-danger" data-fleet="pause">Pause all sends</button>';
    var line = paused
      ? 'Paused ' + ago(c.paused_at) + (c.paused_by ? ' by ' + c.paused_by : '') + '. ' + (waiting ? waiting + (waiting === 1 ? ' send is' : ' sends are') + ' waiting and will go out in order when sends resume.' : 'Nothing is waiting yet.')
      : 'Everything is sending normally.' + (c.resumed_at ? ' Last resumed ' + ago(c.resumed_at) + (c.resumed_by ? ' by ' + c.resumed_by : '') + '.' : '');
    return '<section class="card fleet-controls' + (paused ? ' is-paused' : '') + '" aria-labelledby="fcTitle">' +
      U.cardHead('Controls', 'Fleet Pause', null, U.pill(paused ? 'Paused' : 'Sending', paused ? 'inactive' : 'active'), 'fcTitle') +
      '<p class="fleet-line" role="status">' + esc(line) + '</p>' +
      '<p class="small muted">Pausing holds every outbound send across the fleet: lead replies, follow-ups, review requests and client emails. Site checks, lead alerts and syncing keep running. Only the owner can resume.</p>' +
      '<div class="actions" style="margin-top:0.875rem">' + btn + '</div><p class="notice warn" id="fleetErr" hidden></p></section>';
  }

  function tiles() {
    var live = F.clients.filter(function (c) { return tone(c.status) === 'active'; }).length;
    var podsOk = F.pods.filter(function (p) { return tone(p.status) === 'active'; }).length;
    var queued = F.queue.filter(function (q) { return q.status === 'queued'; }).length;
    var openRisks = F.risks.filter(function (r) { return !r.resolved_at; });
    var m = F.money[0];
    return '<section class="kpis adm-tiles" aria-label="Fleet numbers">' +
      U.tile('Clients', String(F.clients.length), { text: live + ' live', dir: 'flat' }) +
      U.tile('Pods', String(F.pods.length), { text: F.pods.length ? podsOk + ' of ' + F.pods.length + ' OK' : 'None reported', dir: F.pods.length && podsOk < F.pods.length ? 'down' : 'flat' }) +
      U.tile('Queued sends', String(queued), { text: F.queue.filter(function (q) { return q.status === 'failed'; }).length + ' failed', dir: 'flat' }) +
      U.tile('Open risks', String(openRisks.length), { text: openRisks.filter(function (r) { return sev(r) <= 1; }).length + ' high', dir: openRisks.length ? 'down' : 'flat' }) +
      U.tile('MRR from HQ', m ? money(m.mrr_cents) : '—', { text: m ? SS.fmtDate(m.day) : 'No numbers yet', dir: 'flat' }) +
      '</section>';
  }

  function clientsCard() {
    return '<section class="card" aria-labelledby="fClTitle">' + U.cardHead('Clients', 'Every client site', 'Form leads and phone leads are counted separately, last 30 days.', null, 'fClTitle') +
      U.list(F.clients.map(function (c) {
        var meta = [c.plan ? (A.PLAN_NAMES[c.plan] || label(c.plan)) : null, c.pod ? 'Pod ' + c.pod : null,
          (c.leads_30d != null ? c.leads_30d + ' form ' + (c.leads_30d === 1 ? 'lead' : 'leads') : null),
          (c.phone_leads_30d ? c.phone_leads_30d + ' phone ' + (c.phone_leads_30d === 1 ? 'lead' : 'leads') : null),
          c.last_check_at ? 'checked ' + ago(c.last_check_at) : null].filter(Boolean).join(' · ');
        var right = (c.health ? U.pill(label(c.health), tone(c.health)) + ' ' : '') + U.pill(label(c.status), tone(c.status));
        return U.row({ name: c.business_name || c.id, meta: meta, right: right, href: c.profile_id ? '#/clients/' + c.profile_id : null });
      }), ['No clients synced yet', 'They appear here after HQ\'s first push.']) + '</section>';
  }

  function podsCard() {
    return '<section class="card" aria-labelledby="fPoTitle">' + U.cardHead('Pods', 'Pods', 'The machines that run client automations.', null, 'fPoTitle') +
      U.list(F.pods.map(function (p) {
        var stale = p.last_heartbeat_at && Date.now() - Date.parse(p.last_heartbeat_at) > 15 * 60000;
        var meta = [p.kind ? label(p.kind) : null, p.client_count != null ? p.client_count + (p.capacity ? ' of ' + p.capacity : '') + ' clients' : null, 'heartbeat ' + ago(p.last_heartbeat_at)].filter(Boolean).join(' · ');
        return U.row({ name: p.name || p.id, meta: meta, right: U.pill(stale ? 'No heartbeat' : label(p.status), stale ? 'inactive' : tone(p.status)) });
      }), ['No pods synced yet', 'They appear here after HQ\'s first push.']) + '</section>';
  }

  function queueCard() {
    var items = F.queue.slice().sort(function (a, b) { var o = { failed: 0, held: 1, queued: 2 }; return (o[a.status] - o[b.status]) || String(a.scheduled_for || '').localeCompare(String(b.scheduled_for || '')); }).slice(0, 25);
    return '<section class="card" aria-labelledby="fQuTitle">' + U.cardHead('Queue', 'Scheduled sends', 'Failed and held first, then what goes out next.' + (F.held ? ' ' + F.held + ' portal ' + (F.held === 1 ? 'email is' : 'emails are') + ' held in the outbox.' : ''), null, 'fQuTitle') +
      U.list(items.map(function (q) {
        var meta = [clientName(q.client_id), q.scheduled_for ? at(q.scheduled_for) : null, q.attempts ? q.attempts + (q.attempts === 1 ? ' try' : ' tries') : null, q.last_error || null].filter(Boolean).join(' · ');
        return U.row({ name: KIND[q.kind] || label(q.kind), meta: meta, right: U.pill(label(q.status), tone(q.status)), avatar: clientName(q.client_id) });
      }), ['Nothing scheduled', 'Sends HQ has queued show up here.']) + '</section>';
  }

  function moneyCard() {
    var days = F.money.slice(0, 14);
    var m = days[0];
    var sum = function (k) { return F.money.slice(0, 30).reduce(function (t, d) { return t + (d[k] || 0); }, 0); };
    var body = m
      ? '<dl class="fleet-dl"><div><dt>MRR</dt><dd>' + esc(money(m.mrr_cents)) + '</dd></div><div><dt>Collected, last 30 days</dt><dd>' + esc(money(sum('collected_cents'))) + '</dd></div>' +
        '<div><dt>Costs, last 30 days</dt><dd>' + esc(money(sum('costs_cents'))) + '</dd></div><div><dt>Failed payments, last 30 days</dt><dd>' + esc(String(sum('failed_payments'))) + '</dd></div></dl>' +
        '<div class="table-wrap"><table class="fleet-table"><caption class="sr-only">Daily money from HQ</caption><thead><tr><th scope="col">Day</th><th scope="col">MRR</th><th scope="col">Collected</th><th scope="col">Costs</th></tr></thead><tbody>' +
        days.map(function (d) { return '<tr><th scope="row">' + esc(SS.fmtDate(d.day)) + '</th><td>' + esc(money(d.mrr_cents)) + '</td><td>' + esc(money(d.collected_cents)) + '</td><td>' + esc(money(d.costs_cents)) + '</td></tr>'; }).join('') +
        '</tbody></table></div>'
      : U.emptyState('No money numbers yet', 'HQ sends one row per day.');
    return '<section class="card" aria-labelledby="fMoTitle">' + U.cardHead('Money', 'Money', 'As HQ reports it. Each client\'s own billing history from Stripe is on their page under Clients.', null, 'fMoTitle') + body + '</section>';
  }

  function risksCard() {
    var open = F.risks.filter(function (r) { return !r.resolved_at; }).sort(function (a, b) { return sev(a) - sev(b); });
    var closed = F.risks.length - open.length;
    return '<section class="card" aria-labelledby="fRiTitle">' + U.cardHead('Risks', 'Open risks', closed ? closed + ' resolved recently.' : null, null, 'fRiTitle') +
      U.list(open.map(function (r) {
        return U.row({ name: r.title || 'Untitled risk', meta: [clientName(r.client_id), 'opened ' + ago(r.opened_at), r.detail].filter(Boolean).join(' · '), right: U.pill(label(r.severity), tone(r.severity)), avatar: clientName(r.client_id) });
      }), ['No open risks', 'Anything HQ flags shows up here.']) + '</section>';
  }

  function render() {
    var root = $('fleetRoot'); if (!root) return;
    var last = F.runs[0];
    var synced = last ? 'Last synced from HQ ' + ago(last.received_at) + (last.ok ? '.' : ', and that sync failed: ' + (last.error || 'see the function log') + '.') : 'Nothing has synced from HQ yet.';
    var headHtml = U.head('Fleet', 'Fleet', synced + ' Updates live while this page is open.', '<button type="button" class="btn btn-ghost btn-sm" data-fleet="refresh">Refresh</button>', 'fleetTitle');
    if (!F.loaded) { root.innerHTML = headHtml + '<div class="card"><p class="muted">Loading the fleet…</p></div>'; return; }
    if (F.error) {
      root.innerHTML = headHtml + '<div class="card">' + U.emptyState('The fleet tables aren\'t readable yet', 'Run supabase/migration-fleet-dec6.sql in Supabase, then refresh. (' + F.error + ')') + '</div>';
      return;
    }
    root.innerHTML = headHtml + controlsCard() + tiles() +
      '<div class="grid-2 even-2">' + clientsCard() + risksCard() + '</div>' +
      '<div class="grid-2 even-2">' + queueCard() + podsCard() + '</div>' + moneyCard();
    var held = F.held + F.queue.filter(function (q) { return q.status === 'held'; }).length;
    window.SSShell.badge('fleet', F.controls && F.controls.paused ? (held || 1) : 0);
  }

  async function show() {
    render();
    if (window.SSAutopilot) window.SSAutopilot.show();   // Fleet → Autopilot, in its own root below this one
    try { await Promise.all([load(), resumeRight()]); } catch (e) { F.error = e.message; F.loaded = true; }
    if (window.SSShell.current() === 'fleet') render();
    watch();
  }
  function soon() {
    clearTimeout(pending);
    pending = setTimeout(async function () {
      await load().catch(function () {});
      if (window.SSShell.current() === 'fleet') render();
    }, 600);
  }
  function watch() {
    if (!live && SS.client.channel) {
      try {
        live = SS.client.channel('fleet-view');
        TABLES.forEach(function (t) { live.on('postgres_changes', { event: '*', schema: 'public', table: t }, soon); });
        live.subscribe();
      } catch (e) { live = null; }
    }
    if (!timer) timer = setInterval(function () { if (window.SSShell.current() === 'fleet' && !document.hidden) soon(); }, 60000);
  }

  async function act(btn) {
    var what = btn.getAttribute('data-fleet');
    if (what === 'refresh') { U.busy(btn, true, 'Refreshing…'); await load().catch(function () {}); render(); return; }
    U.busy(btn, true, what === 'pause' ? 'Pausing…' : 'Resuming…');
    var r = await SS.api('fleet-control', { action: what });
    if (!r.ok) {
      U.busy(btn, false);
      var err = $('fleetErr'); if (err) U.showMsg(err, (r.data && r.data.error) || 'That didn\'t go through. Please try again.', 'warn');
      return;
    }
    U.toast(what === 'pause' ? 'Fleet paused. Sends are held until you resume.' : 'Sends resumed' + (r.data.flushed && r.data.flushed.sent ? ': ' + r.data.flushed.sent + ' held ' + (r.data.flushed.sent === 1 ? 'email' : 'emails') + ' sent.' : '.'));
    await load().catch(function () {});
    render();
    var again = document.querySelector('[data-fleet="' + (what === 'pause' ? 'resume' : 'pause') + '"]'); if (again) again.focus();
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-fleet]'); if (b && !b.disabled) act(b); });

  window.SSViews = window.SSViews || {};
  window.SSViews.fleet = { show: show };
})();
