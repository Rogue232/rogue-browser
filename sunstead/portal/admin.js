/* Owner view (admin command center), inside the same app shell as the client dashboard.
   This file: loading + shared building blocks (section headers, KPI tiles, list rows, empty states)
   and the Overview, Money, Signups & Trials, Payments, and Costs & Margins views.
   Requests, Clients and Messages live in admin-requests.js, admin-clients.js, admin-messages.js.
   Reads go through Row Level Security (admin reads all); every change goes through a server
   function that re-checks is_admin. All numbers come from portal/lib/admin-core.js. */
(function () {
  'use strict';
  var SS = window.SS, A = window.SSAdminCore, C = window.SSCharts, D = window.SSDash, esc = SS.esc, money = A.money;
  var $ = function (id) { return document.getElementById(id); };
  var DAY = 86400000;
  var state = { me: null, clients: [], names: {}, requests: [], payments: [], conversations: [], clientMsgs: [], snaps: [], costs: [], sites: [], daily: [], vendorRun: null, teardowns: [], unread: {}, loaded: false };

  /* ======================= building blocks ======================= */
  function head(eyebrow, title, desc, actions, id) {
    return '<header class="adm-head"><div class="adm-head-text"><span class="eyebrow">' + esc(eyebrow) + '</span><h1' + (id ? ' id="' + id + '"' : '') + '>' + esc(title) + '</h1>' +
      (desc ? '<p class="adm-desc">' + esc(desc) + '</p>' : '') + '</div>' + (actions ? '<div class="adm-head-actions">' + actions + '</div>' : '') + '</header>';
  }
  function cardHead(eyebrow, title, desc, actions, id) {
    return '<div class="card-head"><div><span class="eyebrow">' + esc(eyebrow) + '</span><h2' + (id ? ' id="' + id + '"' : '') + ' style="margin-top:6px">' + esc(title) + '</h2>' +
      (desc ? '<p class="adm-desc small">' + esc(desc) + '</p>' : '') + '</div>' + (actions || '') + '</div>';
  }
  function spark(values, label) {
    if (!values || values.length < 2 || !values.some(function (v) { return v; })) return '';
    return '<svg class="spark" viewBox="0 0 120 34" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '"><path d="' + D.sparkPath(values, 120, 34, 2) + '"/></svg>';
  }
  // KPI tile: the client Overview's tile component — caps label, big serif numeral, change pill underneath.
  function tile(label, value, change, opts) {
    opts = opts || {};
    var dir = change ? (opts.invert && change.dir !== 'flat' ? (change.dir === 'up' ? 'down' : 'up') : change.dir) : null;
    return '<div class="tile adm-tile' + (opts.route ? ' is-link' : '') + '"' + (opts.route ? ' data-go="' + esc(opts.route) + '" role="link" tabindex="0"' : '') + '>' +
      '<span class="tile-label">' + esc(label) + '</span><b class="tile-value">' + esc(value) + '</b>' +
      (change ? '<span class="chip ' + dir + '">' + esc(change.text) + '</span>' : '') +
      (opts.spark ? spark(opts.spark, label + ' trend') : '') + (opts.sub ? '<span class="tile-sub">' + esc(opts.sub) + '</span>' : '') + '</div>';
  }
  function avatar(name, tone) { return '<span class="avatar' + (tone ? ' ' + tone : '') + '" aria-hidden="true">' + esc(A.initials(name)) + '</span>'; }
  function pill(text, cls) { return '<span class="pill ' + (cls || '') + '">' + esc(text) + '</span>'; }
  // List row in the client Requests pattern: initials avatar, bold name, muted meta, status on the right.
  function row(o) {
    var tag = o.href ? 'a' : 'div';
    return '<li><' + tag + ' class="rrow' + (o.href ? ' is-link' : '') + '"' + (o.href ? ' href="' + esc(o.href) + '"' : '') + '>' + (o.avatarHtml || avatar(o.avatar || o.name, o.tone)) +
      '<span class="rrow-main"><b class="rrow-name">' + esc(o.name) + '</b>' + (o.meta ? '<span class="rrow-meta">' + esc(o.meta) + '</span>' : '') + '</span>' +
      (o.right ? '<span class="rrow-right">' + o.right + '</span>' : '') + '</' + tag + '>' + (o.after || '') + '</li>';
  }
  function list(rows, empty) { return rows.length ? '<ul class="rlist">' + rows.join('') + '</ul>' : emptyState(empty[0], empty[1]); }
  function emptyState(title, line) { return '<div class="adm-empty"><b>' + esc(title) + '</b><p class="small muted">' + esc(line) + '</p></div>'; }
  function statusPill(c) {
    if (c.plan_status === 'pending') return pill('Payment pending', 'pending');
    var g = A.groupOf(c);
    if (g === 'comp') return pill('Complimentary', 'comp');
    if (g === 'free') return pill('Free — no plan', 'free');
    var m = { none: ['none', 'No plan'], pending: ['pending', 'Payment pending'], active: ['active', c.trial_ends_at && Date.parse(c.trial_ends_at) > Date.now() ? 'Free month' : 'Active'], inactive: ['inactive', 'Inactive'] }[c.plan_status] || ['none', 'No plan'];
    return pill(m[1], m[0]);
  }
  function name(id) { var c = state.names[id]; return c ? (c.business_name || c.email) : 'Unknown client'; }
  function planLine(c) { return c.plan ? A.PLAN_NAMES[c.plan] + (A.isPaying(c) ? ' · ' + money(A.planRate(c)) + '/mo locked' : '') : 'No plan'; }
  function now() { return new Date(); }
  function busy(btn, on, text) { if (!btn) return; if (on) { btn.dataset.label = btn.textContent; btn.textContent = text || 'Working…'; btn.disabled = true; } else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; } }
  function toast(t, k) { window.SSShell.toast(t, k); }

  /* ======================= data ======================= */
  async function load() {
    var since = new Date(Date.now() - 32 * DAY).toISOString().slice(0, 10);
    var q = await Promise.all([
      SS.client.from('profiles').select('id,email,business_name,owner_first_name,phone,domain,plan,plan_status,pending_plan,account_type,locked_rate_cents,build,is_admin,next_billing_date,trial_ends_at,portal_addon_status,portal_addon_rate_cents,portal_addon_since,stripe_customer_id,created_at').order('created_at', { ascending: false }),
      SS.client.from('requests').select('*').order('created_at', { ascending: false }).limit(1000),
      SS.client.from('unmatched_payments').select('*').is('resolved_account_id', null).order('created_at', { ascending: false }),
      SS.client.from('conversations').select('business_id,last_message_at,sunstead_read_at').order('last_message_at', { ascending: false }).limit(500),
      SS.client.from('messages').select('business_id,created_at,from_sunstead').eq('from_sunstead', false).order('created_at', { ascending: false }).limit(2000),
      SS.client.from('admin_snapshots').select('*').order('day', { ascending: true }).limit(400),
      SS.client.from('admin_costs').select('*').order('created_at', { ascending: false }),
      SS.client.from('analytics_sites').select('id,business_id'),
      SS.client.from('analytics_daily').select('site_id,day,visitors').gte('day', since).limit(20000),
      // Per-client vendor costs (optional: empty until supabase/migration-vendors-dec6.sql has run).
      SS.client.from('vendor_audit_runs').select('*').order('ran_at', { ascending: false }).limit(1),
      SS.client.from('vendor_teardowns').select('*').order('created_at', { ascending: false }).limit(50)
    ]);
    if (q.slice(0, 7).some(function (r) { return r.error; })) throw new Error('load');
    state.clients = q[0].data; state.requests = q[1].data; state.payments = q[2].data; state.conversations = q[3].data;
    state.clientMsgs = q[4].data; state.snaps = q[5].data; state.costs = q[6].data;
    state.sites = q[7].data || []; state.daily = q[8].data || [];
    state.vendorRun = (!q[9].error && q[9].data && q[9].data[0]) || null; state.teardowns = (!q[10].error && q[10].data) || [];
    state.names = {}; state.clients.forEach(function (c) { state.names[c.id] = c; });
    state.unread = A.unreadByBusiness(state.conversations, state.clientMsgs);
    state.loaded = true;
    badges();
  }
  function planLookup() { var m = {}; (state.clients || []).forEach(function (c) { m[c.id] = c.plan; }); return m; }
  function badges() {
    var unread = Object.keys(state.unread).reduce(function (s, k) { return s + state.unread[k]; }, 0);
    window.SSShell.badge('messages', unread);
    window.SSShell.badge('requests', A.requestStats(state.requests, now(), planLookup()).overdue);
    window.SSShell.badge('payments', state.payments.length);
  }
  async function refresh() {
    try { await load(); } catch (e) { toast('Some numbers didn\'t refresh. Reload the page to try again.', 'warn'); return; }
    var cur = window.SSShell.current(), v = window.SSViews[cur]; if (v && v.show) v.show();
  }
  // Visitors per day for a client over the last 30 days (for sparklines), or null without analytics.
  function visitorSeries(businessId) {
    var site = state.sites.filter(function (s) { return s.business_id === businessId; })[0];
    if (!site) return null;
    var days = D.dayList(new Date().toISOString().slice(0, 10), 30), by = {};
    state.daily.forEach(function (r) { if (r.site_id === site.id) by[r.day] = r.visitors; });
    return days.map(function (d) { return by[d] || 0; });
  }
  // Records today's numbers once a day so "MRR over time" has history, even before the schedule runs.
  async function ensureSnapshot() {
    var today = new Date().toISOString().slice(0, 10);
    if (state.snaps.some(function (s) { return s.day === today; })) return;
    var r = await SS.api('admin-snapshot', { action: 'take' });
    if (r.ok && r.data.snapshot) state.snaps.push(r.data.snapshot);
  }
  function snapSeries(days, field) {
    var by = {}; state.snaps.forEach(function (s) { by[s.day] = s[field]; });
    var list = D.dayList(new Date().toISOString().slice(0, 10), days);
    var have = list.filter(function (d) { return by[d] != null; });
    return { days: have, values: have.map(function (d) { return by[d]; }) };
  }

  /* ======================= Overview ======================= */
  function greeting() { var h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
  function attentionCard() {
    var items = A.attention({ clients: state.clients, requests: state.requests, payments: state.payments, unread: state.unread, planLookup: planLookup(), vendor: A.vendorItems(state.vendorRun, state.teardowns) }, now());
    if (!items.length) return '<section class="card attn calm" aria-labelledby="attnTitle"><span class="eyebrow">Needs attention</span><h2 id="attnTitle" style="margin-top:6px">Nothing needs attention.</h2></section>';
    var ICON = { request: 'R', trial: 'T', payment: '$', message: 'M', vendor: '!' };
    // Each pill says what is actually wrong, coloured by how pressing it is.
    var label = function (i) {
      if (i.kind === 'request') return i.tone === 'high' ? 'Over 4 days' : 'Over 48h';
      if (i.kind === 'trial') return (i.title.match(/in (\d+ days?)/) || [0, 'Soon'])[1] + ' left';
      if (i.kind === 'vendor') return /^Orphan/.test(i.title) || /orphan/.test(i.detail) ? 'Orphan risk' : 'Cost leak';
      return i.kind === 'payment' ? 'Unmatched' : 'Unread';
    };
    return '<section class="card attn" aria-labelledby="attnTitle">' + cardHead('Needs attention', items.length + (items.length === 1 ? ' thing' : ' things') + ' to look at', null, null, 'attnTitle') +
      '<ul class="rlist">' + items.slice(0, 5).map(function (i) {
        return row({ href: '#/' + i.route, name: i.title, meta: i.detail, avatarHtml: '<span class="avatar attn-ic ' + i.tone + '" aria-hidden="true">' + ICON[i.kind] + '</span>', right: pill(label(i), i.tone === 'high' ? 'inactive' : 'pending') });
      }).join('') + '</ul>' + (items.length > 5 ? '<p class="small muted" style="margin-top:12px">And ' + (items.length - 5) + ' more — see ' + moreLinks(items.slice(5)) + '.</p>' : '') + '</section>';
  }
  function moreLinks(rest) {
    var where = { request: ['requests', 'Requests'], trial: ['signups', 'Signups & Trials'], payment: ['payments', 'Payments'], message: ['messages', 'Messages'], vendor: ['costs', 'Costs'] }, seen = {};
    return rest.filter(function (i) { if (seen[i.kind]) return false; seen[i.kind] = true; return true; })
      .map(function (i) { return '<a class="link" href="#/' + where[i.kind][0] + '">' + where[i.kind][1] + '</a>'; }).join(', ');
  }
  function mrrChart(days, id) {
    var s = snapSeries(days, 'mrr_cents');
    if (s.values.length < 2) {
      var first = state.snaps[0];
      return { html: emptyState('History starts ' + (first ? SS.fmtDate(first.day) : 'today'), 'The chart fills in one point a day from the daily snapshot. Today\'s MRR: ' + money(A.mrr(state.clients).total) + '.'), attach: function () {} };
    }
    return C.area({ values: s.values.map(function (v) { return Math.round(v / 100); }), days: s.days, label: 'Monthly recurring revenue', unit: 'dollars a month' });
  }
  function signupChart() {
    var w = A.signupsPerWeek(state.clients, now(), 12);
    if (!w.counts.some(function (v) { return v; })) return emptyState('No signups in the last 12 weeks', 'New accounts show up here, week by week.');
    return C.bars({ values: w.counts, days: w.starts, label: 'Signups per week', unit: 'signups' });
  }
  function renderOverview() {
    var n = now(), t = n.getTime(), m = A.mrr(state.clients), monthAgo = A.snapshotAgo(state.snaps, n, 30);
    var people = state.clients.filter(function (c) { return !c.is_admin; });
    var su = A.countSince(people, 'created_at', t - 7 * DAY, t + 1), suPrev = A.countSince(people, 'created_at', t - 14 * DAY, t - 7 * DAY);
    var tr = A.trials(state.clients, n), rs = A.requestStats(state.requests, n, planLookup());
    var unread = Object.keys(state.unread).reduce(function (s, k) { return s + state.unread[k]; }, 0);
    var mrr30 = snapSeries(30, 'mrr_cents').values, weekly = A.signupsPerWeek(state.clients, n, 12).counts;
    var area = mrrChart(90);
    var latest = people.slice(0, 5).map(function (c) { return row({ href: '#/clients/' + c.id, name: c.business_name || c.email, meta: 'Signed up ' + SS.fmtDate(c.created_at) + ' · ' + planLine(c), right: statusPill(c) }); });
    var oldest = state.requests.filter(function (r) { return r.status === 'submitted' || r.status === 'in_progress' || r.status === 'approved'; })
      .sort(function (a, b) { return Date.parse(a.created_at) - Date.parse(b.created_at); }).slice(0, 5).map(function (r) {
        var over = A.isOverdue(r, n, planLookup());
        return row({ href: '#/requests/' + r.id, name: r.title, avatar: name(r.account_id), meta: name(r.account_id) + ' · open ' + A.ageLabel(A.requestAge(r, n)), right: (r.details && r.details.urgent ? pill('URGENT', 'urgent') + ' ' : '') + (over ? pill('Overdue', 'inactive') : pill(window.SSRequestCore.statusLabel(r.status), r.status)) });
      });
    $('overviewRoot').innerHTML =
      head('Owner view', greeting() + (state.me.owner_first_name ? ', ' + state.me.owner_first_name : ''), 'Here\'s how the studio is doing today, and what needs you first.',
        '<button type="button" class="btn btn-sm" id="emailSnap">Email me this snapshot</button>', 'ovTitle') +
      attentionCard() +
      '<section class="tiles adm-tiles" aria-label="Key numbers">' +
        tile('Monthly recurring revenue', money(m.total), A.change(m.total, monthAgo && monthAgo.mrr_cents, money, '30 days ago'), { spark: mrr30, route: 'money' }) +
        tile('Paying clients', String(m.paying), A.change(m.paying, monthAgo && monthAgo.paying, null, '30 days ago'), { route: 'money', sub: m.comp ? m.comp + ' complimentary, not counted' : null }) +
        tile('Signups this week', String(su), A.change(su, suPrev, null, 'last week'), { spark: weekly, route: 'signups' }) +
        tile('Free months running', String(tr.length), tr.filter(function (x) { return x.daysLeft <= 7; }).length ? { text: tr.filter(function (x) { return x.daysLeft <= 7; }).length + ' end within 7 days', dir: 'down' } : { text: 'None end this week', dir: 'flat' }, { route: 'signups' }) +
        tile('Open requests', String(rs.open), rs.overdue ? { text: rs.overdue + ' past plan turnaround', dir: 'down' } : { text: 'None past turnaround', dir: 'up' }, { route: 'requests' }) +
        tile('Managed refreshes due', String(state.clients.filter(function (c) { var s = window.SSPlanCore && window.SSPlanCore.refreshStatus(c, n); return !!s && s.due; }).length), { text: 'Quarterly section refresh', dir: 'flat' }, { route: 'clients' }) +
        tile('Waiting on clients', String(rs.waiting), { text: 'Previews to approve', dir: 'flat' }, { route: 'requests' }) +
        tile('Unread messages', String(unread), unread ? { text: 'Reply in Messages', dir: 'down' } : { text: 'All caught up', dir: 'up' }, { route: 'messages' }) +
        tile('Portal add-ons', String(m.addonCount), { text: money(m.addons) + '/mo', dir: m.addonCount ? 'up' : 'flat' }, { route: 'money' }) +
      '</section>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="mrrTitle">' + cardHead('Money', 'MRR over time', 'Last 90 days, one point per day.', null, 'mrrTitle') + area.html + '</section>' +
        '<section class="card" aria-labelledby="suTitle">' + cardHead('Growth', 'Signups per week', 'New accounts over the last 12 weeks.', null, 'suTitle') + signupChart() + '</section>' +
      '</div>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="latestTitle">' + cardHead('Clients', 'Latest signups', null, '<a class="btn btn-ghost btn-sm" href="#/signups">All signups</a>', 'latestTitle') + list(latest, ['No signups yet', 'New accounts appear here as people sign up.']) + '</section>' +
        '<section class="card" aria-labelledby="queueTitle">' + cardHead('Requests', 'Oldest open requests', null, '<a class="btn btn-ghost btn-sm" href="#/requests">Request queue</a>', 'queueTitle') + list(oldest, ['Queue is clear', 'Nothing is waiting on Sunstead right now.']) + '</section>' +
      '</div>';
    area.attach($('overviewRoot'));
  }

  /* ======================= Money ======================= */
  function renderMoney() {
    var n = now(), m = A.mrr(state.clients), monthAgo = A.snapshotAgo(state.snaps, n, 30);
    var paying = state.clients.filter(function (c) { return A.revenueOf(c) > 0; }).sort(function (a, b) { return A.revenueOf(b) - A.revenueOf(a); });
    var area = mrrChart(90);
    var planItems = Object.keys(A.PLAN_CENTS).map(function (k) { return { label: A.PLAN_NAMES[k], count: m.byPlan[k].count, value: m.byPlan[k].cents }; });
    if (m.addons) planItems.push({ label: 'Portal add-on', count: m.addonCount, value: m.addons });
    var total = planItems.reduce(function (s, i) { return s + i.value; }, 0);
    planItems.forEach(function (i) { i.share = total ? i.value / total : 0; });
    $('moneyRoot').innerHTML =
      head('Money', 'Revenue', 'Recurring revenue from Stripe-synced plans at each client\'s locked rate, plus Portal add-ons.', null, 'moneyTitle') +
      '<section class="tiles adm-tiles" aria-label="Revenue numbers">' +
        tile('Monthly recurring revenue', money(m.total), A.change(m.total, monthAgo && monthAgo.mrr_cents, money, '30 days ago'), { spark: snapSeries(30, 'mrr_cents').values }) +
        tile('Annual run rate', money(m.total * 12), { text: 'MRR × 12', dir: 'flat' }) +
        tile('Average per client', m.paying ? money(Math.round(m.plans / m.paying)) : '$0', { text: m.paying + ' paying · plans only', dir: 'flat' }) +
        tile('Portal add-ons', money(m.addons), { text: m.addonCount + ' active at $199/mo', dir: m.addonCount ? 'up' : 'flat' }) +
      '</section>' +
      '<section class="card" aria-labelledby="mrr2Title">' + cardHead('Trend', 'MRR over time', 'Last 90 days from the daily snapshot. Hover or tap to read a day.', null, 'mrr2Title') + area.html + '</section>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="mixTitle">' + cardHead('Mix', 'Revenue by plan', 'Share of monthly recurring revenue.' + (m.comp ? ' ' + m.comp + ' complimentary (' + money(m.compValue) + '/mo at list price) not counted.' : ''), null, 'mixTitle') +
          (total ? '<div class="mix-bar">' + C.stack(planItems.map(function (i) { return { label: i.label, value: i.value, share: i.share }; }), 'Revenue by plan') + '</div>' +
            '<ul class="rlist">' + planItems.map(function (i, n) {
              return row({ name: i.label, meta: i.count + ' client' + (i.count === 1 ? '' : 's') + ' · ' + Math.round(i.share * 100) + '% of MRR', avatarHtml: '<span class="avatar mix seg-' + n + '" aria-hidden="true"></span>', right: pill(money(i.value) + '/mo', i.value ? 'active' : 'free') });
            }).join('') + '</ul>' : emptyState('No paying clients yet', 'Plans show here once a client pays.')) + '</section>' +
        '<section class="card" aria-labelledby="payTitle">' + cardHead('Clients', 'Who pays what', 'Highest monthly revenue first.', null, 'payTitle') +
          list(paying.map(function (c) {
            return row({ href: '#/clients/' + c.id, name: c.business_name || c.email, meta: planLine(c) + (c.portal_addon_status === 'active' ? ' · Portal add-on' : '') + (c.next_billing_date ? ' · next bill ' + SS.fmtDate(c.next_billing_date) : ''), right: pill(money(A.revenueOf(c)) + '/mo', 'active') });
          }), ['No paying clients yet', 'Clients appear here once a payment goes through.']) + '</section>' +
      '</div>';
    area.attach($('moneyRoot'));
  }

  /* ======================= Signups & Trials ======================= */
  function renderSignups() {
    var n = now(), t = n.getTime(), people = state.clients.filter(function (c) { return !c.is_admin; });
    var w = A.countSince(people, 'created_at', t - 7 * DAY, t + 1), wPrev = A.countSince(people, 'created_at', t - 14 * DAY, t - 7 * DAY);
    var mth = A.countSince(people, 'created_at', t - 30 * DAY, t + 1), mPrev = A.countSince(people, 'created_at', t - 60 * DAY, t - 30 * DAY);
    var act = A.activation(state.clients, n, 90), tr = A.trials(state.clients, n), soon = tr.filter(function (x) { return x.daysLeft <= 7; }).length;
    $('signupsRoot').innerHTML =
      head('Growth', 'Signups & trials', 'Who\'s joining, who\'s on their free first month, and who turned into a paying plan.', null, 'suPageTitle') +
      '<section class="tiles adm-tiles" aria-label="Signup numbers">' +
        tile('Signups this week', String(w), A.change(w, wPrev, null, 'last week'), { spark: A.signupsPerWeek(state.clients, n, 12).counts }) +
        tile('Signups, 30 days', String(mth), A.change(mth, mPrev, null, 'the 30 days before')) +
        tile('Activated, 90 days', act.pct == null ? '—' : act.pct + '%', { text: act.active + ' of ' + act.signups + ' now on a plan', dir: 'flat' }) +
        tile('Free months running', String(tr.length), soon ? { text: soon + ' end within 7 days', dir: 'down' } : { text: 'None end this week', dir: 'flat' }) +
      '</section>' +
      '<section class="card" aria-labelledby="wkTitle">' + cardHead('Trend', 'Signups per week', 'The last 12 weeks; weeks start on Monday.', null, 'wkTitle') + signupChart() + '</section>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="trTitle">' + cardHead('Free month', 'Trials ending soonest', 'A good moment for a friendly check-in.', null, 'trTitle') +
          list(tr.map(function (x) {
            return row({ href: '#/clients/' + x.client.id, name: x.client.business_name || x.client.email, meta: (A.PLAN_NAMES[x.client.plan] || 'Plan') + ' · ends ' + SS.fmtDate(x.client.trial_ends_at), right: pill(x.daysLeft + ' day' + (x.daysLeft === 1 ? '' : 's') + ' left', x.daysLeft <= 7 ? 'pending' : 'active') });
          }), ['No free months running', 'Clients on their first free month show here with the days left.']) + '</section>' +
        '<section class="card" aria-labelledby="rsTitle">' + cardHead('New accounts', 'Recent signups', 'Newest first.', null, 'rsTitle') +
          list(people.slice(0, 6).map(function (c) { return row({ href: '#/clients/' + c.id, name: c.business_name || c.email, meta: c.email + ' · ' + SS.fmtDate(c.created_at), right: statusPill(c) }); }), ['No signups yet', 'New accounts appear here as people sign up.']) + '</section>' +
      '</div>';
  }

  /* ======================= Payments ======================= */
  function renderPayments() {
    var pending = state.clients.filter(function (c) { return !c.is_admin && (c.plan_status === 'pending' || c.portal_addon_status === 'pending'); });
    var ended = state.clients.filter(function (c) { return !c.is_admin && (c.plan_status === 'inactive' || c.portal_addon_status === 'inactive'); });
    var value = state.payments.reduce(function (s, p) { return s + (p.amount_cents || 0); }, 0);
    var options = state.clients.filter(function (c) { return !c.is_admin; }).map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.business_name || c.email) + ' — ' + esc(c.email) + '</option>'; }).join('');
    $('paymentsRoot').innerHTML =
      head('Payments', 'Payments to sort out', 'Payments that didn\'t find their account, checkouts nobody finished, and plans that ended.', null, 'payPageTitle') +
      '<section class="tiles adm-tiles" aria-label="Payment numbers">' +
        tile('Unmatched payments', String(state.payments.length), state.payments.length ? { text: 'Link each to a client', dir: 'down' } : { text: 'All matched', dir: 'up' }) +
        tile('Unmatched value', money(value), { text: 'Waiting to be linked', dir: 'flat' }) +
        tile('Checkouts not finished', String(pending.length), { text: 'Started, not paid', dir: pending.length ? 'down' : 'flat' }) +
        tile('Plans that ended', String(ended.length), { text: 'Cancelled or lapsed', dir: 'flat' }) +
      '</section>' +
      '<section class="card" aria-labelledby="umTitle">' + cardHead('Stripe', 'Payments that didn\'t match an account', 'Pick the right client and link it. That activates them exactly like a normal payment.', null, 'umTitle') +
        list(state.payments.map(function (p) {
          return row({ name: money(p.amount_cents) + ' · ' + (p.mode === 'subscription' ? 'Monthly plan or add-on' : 'One-time build'), avatarHtml: '<span class="avatar money" aria-hidden="true">$</span>', meta: 'Paid with ' + (p.email || 'an unknown email') + ' · ' + SS.fmtDate(p.created_at), right: pill('Unmatched', 'inactive'),
            after: '<form class="form link-form" data-link-form="' + esc(p.id) + '" novalidate><div class="field"><label for="pm-' + esc(p.id) + '">Link to client</label><select id="pm-' + esc(p.id) + '"><option value="">Choose a client…</option>' + options + '</select></div>' +
              '<button class="btn btn-sm" type="submit">Link and activate</button><div class="notice" data-pay-msg="' + esc(p.id) + '" hidden></div></form>' });
        }), ['Nothing to match', 'Every payment found its account.']) + '</section>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="pdTitle">' + cardHead('Checkout', 'Checkouts not finished', 'They opened a payment link but haven\'t paid yet.', null, 'pdTitle') +
          list(pending.map(function (c) {
            return row({ href: '#/clients/' + c.id, name: c.business_name || c.email, meta: (c.plan_status === 'pending' ? 'Plan: ' + (A.PLAN_NAMES[c.pending_plan] || 'not chosen') : 'Portal add-on') + ' · ' + c.email, right: pill('Payment pending', 'pending') });
          }), ['None waiting', 'Abandoned checkouts show here so you can nudge them.']) + '</section>' +
        '<section class="card" aria-labelledby="enTitle">' + cardHead('Churn', 'Plans that ended', 'Cancelled or lapsed in Stripe. Their sites stay up.', null, 'enTitle') +
          list(ended.map(function (c) {
            return row({ href: '#/clients/' + c.id, name: c.business_name || c.email, meta: (c.plan_status === 'inactive' ? (A.PLAN_NAMES[c.plan] || 'Plan') + ' ended' : 'Portal add-on ended') + ' · ' + c.email, right: pill('Inactive', 'inactive') });
          }), ['No ended plans', 'Cancelled plans show here.']) + '</section>' +
      '</div>';
  }
  async function linkPayment(form) {
    var id = form.getAttribute('data-link-form'), acct = $('pm-' + id).value, msg = form.querySelector('[data-pay-msg]'), btn = form.querySelector('button');
    if (!acct) { showMsg(msg, 'Choose the client first.', 'warn'); return; }
    busy(btn, true, 'Linking…');
    var r = await SS.api('admin-account', { action: 'link', payment_id: id, account_id: acct });
    busy(btn, false);
    if (!r.ok) { showMsg(msg, r.data.error || 'That didn\'t link. Please try again.', 'warn'); return; }
    toast('Linked — ' + name(acct) + ' is activated.', 'ok');
    await refresh();
  }
  function showMsg(el, text, cls) { if (!el) return; el.className = 'notice ' + (cls || ''); el.textContent = text; el.hidden = false; }

  /* ======================= Costs & Margins ======================= */
  function costLine(c) {
    var amt = c.cadence === 'monthly' ? money(c.amount_cents) + '/mo' : c.cadence === 'yearly' ? money(c.amount_cents) + '/yr' : money(c.amount_cents) + ' once';
    return amt;
  }
  function renderCosts() {
    var n = now(), mg = A.margins(state.clients, state.costs, n);
    var active = state.costs.filter(function (c) { return A.costActive(c, n); }), past = state.costs.filter(function (c) { return !A.costActive(c, n); });
    $('costsRoot').innerHTML =
      head('Costs & margins', 'What it costs to run', 'What you spend each month against what clients pay. Costs here are the ones you add.', '<button type="button" class="btn btn-sm" data-cost-add>Add a cost</button>', 'costPageTitle') +
      '<section class="tiles adm-tiles" aria-label="Margin numbers">' +
        tile('Monthly recurring revenue', money(mg.revenue), { text: 'From Stripe-synced plans', dir: 'flat' }) +
        tile('Monthly costs', money(mg.costs), { text: active.length + ' active · yearly spread over 12', dir: 'flat' }) +
        tile('Monthly margin', money(mg.margin), { text: mg.margin >= 0 ? 'Revenue minus costs' : 'Costs are higher than revenue', dir: mg.margin >= 0 ? 'up' : 'down' }) +
        tile('Margin', mg.pct == null ? '—' : mg.pct + '%', { text: mg.oneTimeThisMonth ? money(mg.oneTimeThisMonth) + ' one-time this month, not included' : 'Of monthly revenue', dir: 'flat' }) +
      '</section>' +
      '<div class="grid-2 even-2">' +
        '<section class="card" aria-labelledby="clTitle">' + cardHead('Ledger', 'Costs', 'Tap a cost to change or remove it.', null, 'clTitle') +
          list(active.concat(past).map(function (c) {
            return '<li><button type="button" class="rrow is-link" data-cost-edit="' + esc(c.id) + '"><span class="avatar cat" aria-hidden="true">' + esc(A.CATEGORIES[c.category].charAt(0)) + '</span>' +
              '<span class="rrow-main"><b class="rrow-name">' + esc(c.name) + '</b><span class="rrow-meta">' + esc(A.CATEGORIES[c.category] + ' · ' + (c.business_id ? name(c.business_id) : 'Shared') + (A.costActive(c, n) ? '' : ' · ended ' + SS.fmtDate(c.ends_on || c.starts_on))) + '</span></span>' +
              '<span class="rrow-right">' + pill(costLine(c), A.costActive(c, n) ? '' : 'free') + '</span></button></li>';
          }), ['No costs yet', 'Add hosting, software, domains or contractors to see your real margin.']) + '</section>' +
        '<section class="card" aria-labelledby="mcTitle">' + cardHead('Per client', 'Margin by client', 'Costs tied to a client against what they pay. Shared costs count in the total only.', null, 'mcTitle') +
          list(mg.perClient.map(function (x) {
            return row({ href: '#/clients/' + x.client.id, name: x.client.business_name || x.client.email, meta: 'Pays ' + money(x.revenue) + '/mo · costs ' + money(x.costs) + '/mo', right: pill(money(x.margin) + '/mo', x.margin >= 0 ? 'active' : 'inactive') });
          }), ['Nothing to compare yet', 'Paying clients appear here with their margin.']) + '</section>' +
      '</div>' + vendorCard();
  }
  // Per-client vendor costs: the last monthly audit (exceptions named by client) and the log of phone
  // lines released when Front Desk ended. Filled by netlify/lib/vendors.js.
  function vendorCard() {
    var run = state.vendorRun, ex = (run && run.exceptions) || [];
    var status = !run ? 'The first monthly check runs with the next daily snapshot.' : ex.length ? 'Last check ' + SS.fmtDate(run.ran_at) + ': ' + ex.length + (ex.length === 1 ? ' thing' : ' things') + ' to fix.' : 'Last check ' + SS.fmtDate(run.ran_at) + ': everything matched.';
    return '<div class="grid-2 even-2" style="margin-top:16px">' +
      '<section class="card" aria-labelledby="vaTitle">' + cardHead('Monthly check', 'Per-client vendor costs', 'Retell numbers and agents, and domains at Porkbun, against who is paying. ' + status, null, 'vaTitle') +
        list(ex.map(function (x) {
          return '<li><div class="rrow"><span class="avatar attn-ic high" aria-hidden="true">!</span><span class="rrow-main"><b class="rrow-name">' + esc((x.client ? x.client + ': ' : '') + x.item) + '</b><span class="rrow-meta">' + esc(x.problem + '. ' + x.action + '.') + '</span></span></div></li>';
        }), run ? ['Everything matches', 'No vendor is billing for a client who isn’t paying for it.'] : ['Not checked yet', 'The check runs once a month and emails you only when something doesn’t match.']) + '</section>' +
      '<section class="card" aria-labelledby="tdTitle">' + cardHead('Front Desk', 'Phone lines released', 'When Front Desk ends or a client moves off it, their Retell number and agent are deleted in the same run.', null, 'tdTitle') +
        list(state.teardowns.slice(0, 12).map(function (t) {
          var what = t.external_id ? (t.kind === 'phone_number' ? A.phoneLabel(t.external_id) : t.kind + ' ' + t.external_id) : 'Retell line';
          var tone = t.ok ? 'active' : t.resolved_at ? 'free' : 'inactive';
          return '<li><div class="rrow"><span class="rrow-main"><b class="rrow-name">' + esc((t.business_name || 'A client') + ' · ' + what) + '</b><span class="rrow-meta">' + esc(SS.fmtDate(t.created_at) + ' · ' + (t.trigger === 'moved_off_front_desk' ? 'moved off Front Desk' : 'subscription ended') + ' · ' + (t.result || '')) + '</span></span><span class="rrow-right">' + pill(t.ok ? 'Released' : t.resolved_at ? 'Resolved' : 'Failed', tone) + '</span></div></li>';
        }), ['Nothing released yet', 'Lines released when Front Desk ends are listed here.']) + '</section>' +
    '</div>';
  }
  function costDialog(cost) {
    var c = cost || { category: 'hosting', cadence: 'monthly', starts_on: new Date().toISOString().slice(0, 10) };
    var opt = function (map, val) { return Object.keys(map).map(function (k) { return '<option value="' + k + '"' + (k === val ? ' selected' : '') + '>' + esc(map[k]) + '</option>'; }).join(''); };
    var clients = state.clients.filter(function (x) { return !x.is_admin; }).map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === c.business_id ? ' selected' : '') + '>' + esc(x.business_name || x.email) + '</option>'; }).join('');
    var html = '<span class="eyebrow">Costs</span><h2 style="margin-top:8px">' + (cost ? 'Change this cost' : 'Add a cost') + '</h2>' +
      '<form class="form" id="costForm" novalidate style="margin-top:14px">' +
      '<div class="field"><label for="cName">What is it?</label><input id="cName" maxlength="120" value="' + esc(c.name || '') + '" placeholder="e.g. Netlify Pro"><span class="err" data-cerr="name"></span></div>' +
      '<div class="row two"><div class="field"><label for="cCat">Category</label><select id="cCat">' + opt(A.CATEGORIES, c.category) + '</select><span class="err" data-cerr="category"></span></div>' +
      '<div class="field"><label for="cCad">How often</label><select id="cCad">' + opt(A.CADENCES, c.cadence) + '</select><span class="err" data-cerr="cadence"></span></div></div>' +
      '<div class="row two"><div class="field"><label for="cAmt">Amount in dollars</label><input id="cAmt" inputmode="decimal" value="' + (c.amount_cents ? c.amount_cents / 100 : '') + '" placeholder="19"><span class="err" data-cerr="amount"></span></div>' +
      '<div class="field"><label for="cBiz">For a client?</label><select id="cBiz"><option value="">Shared — not one client</option>' + clients + '</select><span class="err" data-cerr="business_id"></span></div></div>' +
      '<div class="row two"><div class="field"><label for="cStart">Started</label><input id="cStart" type="date" value="' + esc(c.starts_on || '') + '"><span class="err" data-cerr="starts_on"></span></div>' +
      '<div class="field"><label for="cEnd">Ended <span class="muted">(optional)</span></label><input id="cEnd" type="date" value="' + esc(c.ends_on || '') + '"><span class="err" data-cerr="ends_on"></span></div></div>' +
      '<div class="field"><label for="cNote">Note <span class="muted">(optional)</span></label><input id="cNote" maxlength="300" value="' + esc(c.note || '') + '"><span class="err" data-cerr="note"></span></div>' +
      '<div class="notice warn" id="costErr" hidden></div>' +
      '<div class="actions"><button class="btn btn-sm" type="submit">' + (cost ? 'Save changes' : 'Add cost') + '</button>' + (cost ? '<button class="btn btn-ghost btn-sm" type="button" id="costDelete">Remove this cost</button>' : '') + '</div></form>';
    SS.openDialog(html, function (dialog, close) {
      var form = dialog.querySelector('#costForm');
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var input = { name: $('cName').value, category: $('cCat').value, cadence: $('cCad').value, amount: $('cAmt').value, business_id: $('cBiz').value || null, starts_on: $('cStart').value, ends_on: $('cEnd').value || null, note: $('cNote').value };
        form.querySelectorAll('[data-cerr]').forEach(function (x) { x.textContent = ''; });
        var check = A.validateCost(input);
        var errors = check.ok ? null : check.errors;
        var btn = form.querySelector('button[type="submit"]');
        if (!errors) {
          busy(btn, true, 'Saving…');
          var r = await SS.api('admin-costs', { action: cost ? 'update' : 'add', id: cost && cost.id, cost: input });
          busy(btn, false);
          if (r.ok) { close(); toast(cost ? 'Cost updated.' : 'Cost added.', 'ok'); await refresh(); return; }
          errors = r.data.fields || null;
          if (!errors) { showMsg($('costErr'), r.data.error || 'That didn\'t save.', 'warn'); return; }
        }
        Object.keys(errors).forEach(function (k) { var x = form.querySelector('[data-cerr="' + k + '"]'); if (x) x.textContent = errors[k]; });
      });
      var del = dialog.querySelector('#costDelete');
      if (del) del.addEventListener('click', async function () {
        busy(del, true, 'Removing…');
        var r = await SS.api('admin-costs', { action: 'delete', id: cost.id });
        if (!r.ok) { busy(del, false); showMsg($('costErr'), r.data.error || 'That didn\'t remove.', 'warn'); return; }
        close(); toast('Cost removed.', 'ok'); await refresh();
      });
    });
  }

  /* ======================= wiring ======================= */
  async function emailSnapshot(btn) {
    busy(btn, true, 'Sending…');
    var r = await SS.api('admin-snapshot', { action: 'email' });
    busy(btn, false);
    toast(r.ok ? 'Sent to ' + r.data.to + '.' : (r.data.error || 'That didn\'t send. Please try again.'), r.ok ? 'ok' : 'warn');
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    var go = t.closest('[data-go]'); if (go) { window.SSShell.go(go.getAttribute('data-go')); return; }
    if (t.closest('#emailSnap')) { emailSnapshot(t.closest('#emailSnap')); return; }
    if (t.closest('[data-cost-add]')) { costDialog(null); return; }
    var ce = t.closest('[data-cost-edit]'); if (ce) { costDialog(state.costs.filter(function (c) { return c.id === ce.getAttribute('data-cost-edit'); })[0]); return; }
  });
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-go]')) { e.preventDefault(); window.SSShell.go(e.target.getAttribute('data-go')); }
  });
  document.addEventListener('submit', function (e) { var f = e.target.closest('[data-link-form]'); if (f) { e.preventDefault(); linkPayment(f); } });
  $('signOut').addEventListener('click', async function () { await SS.client.auth.signOut(); location.replace('/portal/index.html'); });

  window.SSViews = window.SSViews || {};
  window.SSViews.overview = { show: renderOverview };
  window.SSViews.money = { show: renderMoney };
  window.SSViews.signups = { show: renderSignups };
  window.SSViews.payments = { show: renderPayments };
  window.SSViews.costs = { show: renderCosts };

  window.SSShell.addProvider(function () {
    if (!state.loaded) return [];
    var items = [
      { group: 'Actions', label: 'Email me this snapshot', keywords: 'send report numbers', run: function () { window.SSShell.go('overview'); setTimeout(function () { emailSnapshot($('emailSnap')); }, 50); } },
      { group: 'Actions', label: 'Add a cost', keywords: 'expense ledger margin', run: function () { window.SSShell.go('costs'); setTimeout(function () { costDialog(null); }, 50); } },
      { group: 'Actions', label: 'Add a complimentary client', keywords: 'comp friend invite free', run: function () { location.hash = '#/clients'; setTimeout(function () { var b = document.querySelector('[data-comp-open]'); if (b) b.click(); }, 80); } }
    ];
    state.clients.filter(function (c) { return !c.is_admin; }).slice(0, 200).forEach(function (c) {
      items.push({ group: 'Clients', label: c.business_name || c.email, hint: c.email, keywords: (c.domain || '') + ' ' + (c.owner_first_name || ''), run: function () { location.hash = '#/clients/' + c.id; } });
    });
    state.requests.slice(0, 150).forEach(function (r) {
      items.push({ group: 'Requests', label: r.title, hint: name(r.account_id) + ' · ' + window.SSRequestCore.statusLabel(r.status), keywords: r.type, run: function () { location.hash = '#/requests/' + r.id; } });
    });
    return items;
  });

  window.SSA = { state: state, head: head, cardHead: cardHead, tile: tile, avatar: avatar, pill: pill, row: row, list: list, emptyState: emptyState, statusPill: statusPill,
    name: name, planLine: planLine, busy: busy, toast: toast, showMsg: showMsg, refresh: refresh, visitorSeries: visitorSeries, spark: spark };

  /* ======================= start ======================= */
  async function init() {
    if (!SS.setup($('setup'))) { $('loading').hidden = true; return; }
    var s = await SS.requireSession(); if (!s) return;
    var me = await SS.loadProfile(s.user.id);
    if (!me || !me.is_admin) { $('loading').hidden = true; $('gate').hidden = false; return; }
    state.me = me;
    // Emails link to admin.html#r-<request id>; send those to the request's page.
    var m = (location.hash || '').match(/^#r-([0-9a-f-]{36})$/i);
    if (m) history.replaceState(null, '', location.pathname + '#/requests/' + m[1]);
    try { await load(); } catch (e) {
      $('loading').hidden = true;
      $('setup').innerHTML = '<div class="notice warn">Some data didn\'t load. Refresh the page to try again.</div>';
      return;
    }
    await ensureSnapshot();
    $('loading').hidden = true; $('app').hidden = false;
    window.SSShell.start();
    document.dispatchEvent(new CustomEvent('ss:admin-ready'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
