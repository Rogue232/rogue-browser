/* Dev-only stand-in for supabase-js, so every portal screen renders with plausible data and no backend.
   Loaded by dev/shoot.cjs in place of the CDN script; never shipped. ?admin signs in as Sunstead. */
(function () {
  var ADMIN = /[?&]admin\b/.test(location.search) || location.pathname.indexOf('admin') !== -1;
  var now = Date.now(), day = 86400000;
  var iso = function (dAgo, h) { return new Date(now - dAgo * day - (h || 0) * 3600000).toISOString(); };
  var me = { id: 'u1', email: 'dana@pelicanandpine.com', business_name: 'Pelican & Pine Café', owner_first_name: 'Dana', phone: '', domain: 'pelicanandpine.com',
    plan: 'upkeep_large', plan_status: 'active', pending_plan: null, account_type: 'client', locked_rate_cents: 15000, build: 'standard', is_admin: ADMIN,
    next_billing_date: new Date(now + 14 * day).toISOString().slice(0, 10), trial_ends_at: null, portal_addon_status: null, stripe_customer_id: 'cus_demo', created_at: iso(210) };
  var others = [
    ['u2', 'Lincoln Welding & Fabrication', 'Mike', 'lincolnwelding.com', 'upkeep', 'active'],
    ['u3', 'Carone Care Maintenance', 'Anthony', 'caronecare.com', 'upkeep', 'active'],
    ["u4", "Genaro's Gelato", 'Maria', 'genarosgelato.com', 'managed', 'active'],
    ['u5', 'Harbor Cuts Barbershop', 'Luis', 'harborcuts.com', 'upkeep', 'pending']
  ].map(function (a, i) { return { id: a[0], email: a[2].toLowerCase() + '@' + a[3], business_name: a[1], owner_first_name: a[2], domain: a[3], plan: a[4], plan_status: a[5],
    account_type: 'client', locked_rate_cents: a[4] === 'managed' ? 39900 : 7500, build: 'standard', is_admin: false, next_billing_date: new Date(now + (5 + i * 6) * day).toISOString().slice(0, 10), created_at: iso(60 + i * 40) }; });
  var reqs = [
    { id: 'r1', account_id: 'u1', title: 'New menu item · Blackened grouper sandwich', type: 'menu_update', status: 'preview_ready', details: { what: 'Sandwiches', change: 'Add the blackened grouper sandwich at the top of the list.', new_text: 'Blackened grouper sandwich, $16' }, attachments: [], preview_url: 'https://pelicanandpine.com/?preview=r1', created_at: iso(3), updated_at: iso(1) },
    { id: 'r2', account_id: 'u1', title: 'Price change · Lunch combo $12 → $13', type: 'pricing_change', status: 'in_progress', details: { item: 'Lunch combo', old_price: '$12', new_price: '$13' }, attachments: [], created_at: iso(5), updated_at: iso(4) },
    { id: 'r3', account_id: 'u1', title: 'Special · Holiday gift cards, Dec 1–24', type: 'special', status: 'submitted', details: { title: 'Holiday gift cards, 10% off' }, attachments: [], created_at: iso(11), updated_at: iso(11) },
    { id: 'r4', account_id: 'u1', title: 'Fix · Catering page link', type: 'fix_request', status: 'done', details: { page: 'Catering', broken: 'The order button goes nowhere.', expected: 'It should open the catering form.' }, attachments: [], created_at: iso(16), updated_at: iso(13) },
    { id: 'r5', account_id: 'u1', title: 'Hours · Thanksgiving closure', type: 'hours_update', status: 'done', details: {}, attachments: [], created_at: iso(20), updated_at: iso(17) },
    { id: 'r6', account_id: 'u1', title: 'Photo · New patio hero', type: 'photo_drop', status: 'done', details: {}, attachments: [], created_at: iso(30), updated_at: iso(28) },
    { id: 'r7', account_id: 'u2', title: 'Add three new project photos', type: 'photo_drop', status: 'in_progress', details: {}, attachments: [], created_at: iso(2), updated_at: iso(1) },
    { id: 'r8', account_id: 'u4', title: 'Winter flavors list', type: 'menu_update', status: 'submitted', details: {}, attachments: [], created_at: iso(1), updated_at: iso(1) }
  ];
  var paths = { '/': 1840, '/menu': 1210, '/catering': 412, '/visit': 380, '/order': 266, '/about': 140 };
  var daily = [];
  for (var d = 179; d >= 0; d--) {
    var wd = new Date(now - d * day).getDay(), base = (wd === 5 || wd === 6 ? 120 : 82) + Math.round(18 * Math.sin(d / 5)) + Math.round((179 - d) / 9);
    var hrs = []; for (var h = 0; h < 24; h++) hrs.push(h < 7 ? 0 : Math.round(base / 14 * (h >= 11 && h <= 13 ? 2.4 : h >= 17 && h <= 19 ? 1.8 : 0.6)));
    var sc = function (o) { var r = {}; Object.keys(o).forEach(function (k) { r[k] = Math.max(0, Math.round(o[k] * base / 4300)); }); return r; };
    daily.push({ day: new Date(now - d * day).toISOString().slice(0, 10), pageviews: Math.round(base * 2.3), visitors: base, sessions: Math.round(base * 1.2), service_visitors: Math.round(base * .4),
      cta_visitors: Math.round(base * .09), cta_clicks: Math.round(base * .11), paths: sc(paths), path_ctas: sc({ '/menu': 160, '/order': 130, '/catering': 90 }),
      referrers: sc({ '(direct)': 1700, 'google.com': 1650, 'instagram.com': 520, 'yelp.com': 300, 'facebook.com': 130 }), devices: sc({ mobile: 3100, desktop: 1050, tablet: 150 }),
      events: sc({ 'Call button': 210, 'Directions': 180, 'Order online': 160, 'Catering form': 40 }), hours: hrs });
  }
  var T = {
    profiles: ADMIN ? [me].concat(others) : [me],
    requests: reqs,
    analytics_sites: [{ id: 's1', business_id: 'u1', site_key: 'pp', domain: 'pelicanandpine.com', allowed_origins: [], timezone: 'America/New_York', service_patterns: [], created_at: iso(120) }],
    analytics_daily: daily,
    activity_log: [
      { id: 'a1', kind: 'preview_ready', title: 'Preview ready: Blackened grouper sandwich', ref: 'r1', created_at: iso(1) },
      { id: 'a2', kind: 'status', title: 'Lunch combo price is in progress', ref: 'r2', created_at: iso(4) },
      { id: 'a3', kind: 'done', title: 'Catering page link is live', ref: 'r4', created_at: iso(13) },
      { id: 'a4', kind: 'health', title: 'Monthly health check: all clear', ref: null, created_at: iso(15) }],
    health_checks: Array.from({ length: 30 }, function (_, i) { return { checked_at: iso(i), ok: true, status_code: 200, response_ms: 310 + (i * 37) % 140, ssl_expires_at: new Date(now + 70 * day).toISOString(), domain_expires_at: new Date(now + 220 * day).toISOString(), error: null, url: 'https://pelicanandpine.com' }; }),
    request_messages: [
      { id: 'm1', request_id: 'r1', kind: 'request_submitted', body: '', meta: {}, author_name: 'Dana', from_sunstead: false, created_at: iso(3) },
      { id: 'm2', request_id: 'r1', kind: 'status', body: '', meta: { to: 'in_progress' }, author_name: 'Nick', from_sunstead: true, created_at: iso(2) },
      { id: 'm3', request_id: 'r1', kind: 'comment', body: 'Added it to the top of Sandwiches with the photo you sent. Take a look and approve when it reads right.', meta: {}, author_name: 'Nick', from_sunstead: true, created_at: iso(1, 2) },
      { id: 'm4', request_id: 'r1', kind: 'status', body: '', meta: { to: 'preview_ready' }, author_name: 'Nick', from_sunstead: true, created_at: iso(1) }],
    request_favorites: [{ business_id: 'u1', request_id: 'r5', created_at: iso(17) }],
    business_settings: [{ business_id: 'u1', hours: null, hours_updated_at: null }],
    conversations: [{ business_id: 'u1', last_message_at: iso(0, 3), client_read_at: iso(1), sunstead_read_at: iso(0, 3) }],
    messages: [
      { id: 'g1', business_id: 'u1', body: 'Morning! Can we get the holiday gift card special up by Friday?', author_name: 'Dana', from_sunstead: false, created_at: iso(1, 20) },
      { id: 'g2', business_id: 'u1', body: 'Yes, it is scheduled for December 1 to 24 and comes down on its own after.', author_name: 'Nick', from_sunstead: true, created_at: iso(1, 18) },
      { id: 'g3', business_id: 'u1', body: 'The grouper sandwich preview is ready whenever you have a minute.', author_name: 'Nick', from_sunstead: true, created_at: iso(0, 3) }],
    client_files: [
      { id: 'f1', path: 'u1/grouper.jpg', name: 'grouper-sandwich.jpg', folder: 'Photos', mime: 'image/jpeg', size_bytes: 1840000, request_id: 'r1', from_sunstead: false, note: '', created_at: iso(3) },
      { id: 'f2', path: 'u1/patio.jpg', name: 'patio-evening.jpg', folder: 'Photos', mime: 'image/jpeg', size_bytes: 2310000, request_id: 'r6', from_sunstead: false, note: '', created_at: iso(30) },
      { id: 'f3', path: 'u1/menu.pdf', name: 'winter-menu.pdf', folder: 'Documents', mime: 'application/pdf', size_bytes: 412000, request_id: null, from_sunstead: false, note: '', created_at: iso(12) },
      { id: 'f4', path: 'u1/report.pdf', name: 'november-health-report.pdf', folder: 'Reports', mime: 'application/pdf', size_bytes: 98000, request_id: null, from_sunstead: true, note: 'Monthly report', created_at: iso(15) }],
    admin_costs: [], admin_notes: [], admin_snapshots: [], unmatched_payments: []
  };
  function Q(table) { this.t = table; this.f = []; this.one = false; this.lim = null; }
  ['select', 'order', 'neq', 'gt', 'gte', 'lt', 'lte', 'is', 'in', 'ilike', 'like', 'or', 'not', 'match', 'range', 'contains', 'filter', 'update', 'insert', 'upsert', 'delete', 'returns', 'abortSignal'].forEach(function (m) { Q.prototype[m] = function () { return this; }; });
  Q.prototype.eq = function (k, v) { this.f.push([k, v]); return this; };
  Q.prototype.limit = function (n) { this.lim = n; return this; };
  Q.prototype.maybeSingle = Q.prototype.single = function () { this.one = true; return this; };
  Q.prototype.then = function (res, rej) {
    var rows = (T[this.t] || []).filter(function (r) { return this.f.every(function (f) { return !(f[0] in r) || r[f[0]] === f[1]; }); }, this);
    if (this.lim) rows = rows.slice(0, this.lim);
    return Promise.resolve({ data: this.one ? (rows[0] || null) : rows, error: null, count: rows.length }).then(res, rej);
  };
  var session = { access_token: 'demo', user: { id: 'u1', email: me.email } };
  var client = {
    from: function (t) { return new Q(t); },
    rpc: function () { return Promise.resolve({ data: null, error: null }); },
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: /index\.html|signup|reset/.test(location.pathname) && !/[?&]in\b/.test(location.search) ? null : session } }); },
      getUser: function () { return Promise.resolve({ data: { user: session.user } }); },
      onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
      signOut: function () { return Promise.resolve({}); }, signInWithPassword: function () { return Promise.resolve({ data: { session: session }, error: null }); },
      signUp: function () { return Promise.resolve({ data: {}, error: null }); }, resetPasswordForEmail: function () { return Promise.resolve({ error: null }); }, updateUser: function () { return Promise.resolve({ error: null }); }
    },
    storage: { from: function () { return { createSignedUrls: function () { return Promise.resolve({ data: [] }); }, upload: function () { return Promise.resolve({ data: {}, error: null }); }, remove: function () { return Promise.resolve({}); } }; } },
    channel: function () { var c = { on: function () { return c; }, subscribe: function () { return c; } }; return c; }, removeChannel: function () {}
  };
  window.supabase = { createClient: function () { return client; } };
})();
