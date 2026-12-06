/* Shared data for the dashboard views. Every read goes through Supabase with the signed-in
   user's session, so Row Level Security decides what comes back. Results are cached per page
   load; call SSData.reset(key) after a change. Exposes window.SSData. */
(function () {
  'use strict';
  var SS = window.SS;
  var cache = {};
  var DAYS = 180; // 90-day range + the 90 days before it, for comparisons

  function businessId() {
    var app = window.SSApp;
    return app && app.state && app.state.profile ? app.state.profile.id : null;
  }
  function once(key, fn) {
    if (!cache[key]) cache[key] = fn().catch(function (e) { delete cache[key]; throw e; });
    return cache[key];
  }
  function check(r) { if (r.error) throw r.error; return r.data; }

  // The business's analytics site, or null when analytics isn't turned on yet.
  function site() {
    return once('site', function () {
      return SS.client.from('analytics_sites').select('id,site_key,domain,allowed_origins,timezone,service_patterns,created_at')
        .eq('business_id', businessId()).maybeSingle().then(check);
    });
  }
  // Daily rollups for the last 180 days (site-local days), oldest first.
  function daily() {
    return once('daily', function () {
      return site().then(function (s) {
        if (!s) return [];
        var from = window.SSDash.addDays(today(s), -(DAYS - 1));
        return SS.client.from('analytics_daily').select('day,pageviews,visitors,sessions,service_visitors,cta_visitors,cta_clicks,paths,path_ctas,referrers,devices,events,hours')
          .eq('site_id', s.id).gte('day', from).order('day', { ascending: true }).limit(400).then(check);
      });
    });
  }
  function today(s) { return window.SSDash.todayIn(s && s.timezone); }
  function activity() {
    return once('activity', function () {
      return SS.client.from('activity_log').select('id,kind,title,ref,created_at').eq('business_id', businessId())
        .order('created_at', { ascending: false }).limit(30).then(check);
    });
  }
  // Health checks from the last 30 days, newest first.
  function health() {
    return once('health', function () {
      var since = new Date(Date.now() - 30 * 86400000).toISOString();
      return SS.client.from('health_checks').select('checked_at,ok,status_code,response_ms,ssl_expires_at,domain_expires_at,error,url')
        .eq('business_id', businessId()).gte('checked_at', since).order('checked_at', { ascending: false }).limit(200).then(check);
    });
  }
  /* ---- Phase 2: requests, threads, favourites, hours, messages, files ---- */
  // The thread on one request, oldest first (never cached: it changes while you look at it).
  function thread(requestId) {
    return SS.client.from('request_messages').select('id,kind,body,meta,author_name,from_sunstead,created_at')
      .eq('request_id', requestId).order('created_at', { ascending: true }).limit(500).then(check);
  }
  function favorites() {
    return once('favorites', function () {
      return SS.client.from('request_favorites').select('request_id,created_at').eq('business_id', businessId()).then(check);
    });
  }
  // Hours on file (saved when an hours update is marked Done), or null.
  function settings() {
    return once('settings', function () {
      return SS.client.from('business_settings').select('hours,hours_updated_at').eq('business_id', businessId()).maybeSingle().then(check);
    });
  }
  function conversation() {
    return SS.client.from('conversations').select('last_message_at,client_read_at').eq('business_id', businessId()).maybeSingle().then(check);
  }
  // The latest messages, oldest first.
  function messages(limit) {
    return SS.client.from('messages').select('id,body,author_name,from_sunstead,created_at').eq('business_id', businessId())
      .order('created_at', { ascending: false }).limit(limit || 200).then(check).then(function (rows) { return rows.slice().reverse(); });
  }
  // Messages from Sunstead the business hasn't seen yet (for the sidebar badge).
  function unreadMessages() {
    return conversation().then(function (c) {
      if (!c || !c.last_message_at) return 0;
      var q = SS.client.from('messages').select('id').eq('business_id', businessId()).eq('from_sunstead', true);
      if (c.client_read_at) q = q.gt('created_at', c.client_read_at);
      return q.limit(100).then(check).then(function (rows) { return rows.length; });
    });
  }
  function files() {
    return once('files', function () {
      return SS.client.from('client_files').select('id,path,name,folder,mime,size_bytes,request_id,from_sunstead,note,created_at')
        .eq('business_id', businessId()).order('created_at', { ascending: false }).limit(500).then(check);
    });
  }
  // Short-lived links to private files: { path: url }. Missing files are simply left out.
  function signedUrls(paths) {
    if (!paths.length) return Promise.resolve({});
    return SS.client.storage.from('request-files').createSignedUrls(paths, 3600).then(function (r) {
      var out = {};
      ((r && r.data) || []).forEach(function (x) { if (x && x.signedUrl && !x.error) out[x.path] = x.signedUrl; });
      return out;
    });
  }

  function reset(key) { if (key) delete cache[key]; else cache = {}; }

  window.SSData = { site: site, daily: daily, activity: activity, health: health, today: today, reset: reset, businessId: businessId,
    thread: thread, favorites: favorites, settings: settings, conversation: conversation, messages: messages, unreadMessages: unreadMessages,
    files: files, signedUrls: signedUrls };
})();
