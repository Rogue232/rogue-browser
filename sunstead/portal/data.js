/* Reads the shared views make straight from Supabase (request notes, hours on file, messages, files).
   Every read uses the signed-in user's session, so Row Level Security decides what comes back; an
   admin in view-as mode reads the viewed business. Results are cached per page load; call
   SSData.reset(key) after a change. Exposes window.SSData. The plan-gated numbers come from the
   portal-data function instead (portal/client.js). */
(function () {
  'use strict';
  var SS = window.SS;
  var cache = {};
  function businessId() {
    var app = window.SSApp;
    return app && app.state && app.state.profile ? app.state.profile.id : null;
  }
  function once(key, fn) {
    if (!cache[key]) cache[key] = fn().catch(function (e) { delete cache[key]; throw e; });
    return cache[key];
  }
  function check(r) { if (r.error) throw r.error; return r.data; }

  /* ---- request notes, hours on file, messages, files ---- */
  // The thread on one request, oldest first (never cached: it changes while you look at it).
  function thread(requestId) {
    return SS.client.from('request_messages').select('id,kind,body,meta,author_name,from_sunstead,created_at')
      .eq('request_id', requestId).order('created_at', { ascending: true }).limit(500).then(check);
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

  window.SSData = { reset: reset, businessId: businessId, thread: thread, settings: settings, conversation: conversation,
    messages: messages, unreadMessages: unreadMessages, files: files, signedUrls: signedUrls };
})();
