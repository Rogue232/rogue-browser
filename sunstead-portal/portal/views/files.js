/* Files: one library for the business — photos and documents they uploaded (including request
   attachments) and deliverables from Sunstead. Files stay in the private request-files bucket and are
   shown through short-lived signed links. Uploads go to the client's own folder (active plans only,
   enforced by the storage policy and the files function). Exposes window.SSViews.files. */
(function () {
  'use strict';
  var SS = window.SS, R = window.SSRequestCore, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var MAX_BYTES = 8 * 1024 * 1024, MAX_FILES = 10;
  var folder = 'all', query = '', rows = null, urls = {};

  function size(n) {
    if (n == null) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return Math.round(n / 1024) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function canUpload() { var a = window.SSApp; return a && a.isActive(a.state.profile); }

  function frame() {
    var root = $('filesRoot');
    if ($('filesGrid')) return;
    root.innerHTML = '<section class="card" aria-labelledby="filesTitle">' +
      '<div class="card-head"><div><span class="eyebrow">Files</span><h2 id="filesTitle" style="margin-top:6px">Your files</h2>' +
      '<p class="muted small" style="margin-top:6px">Photos and documents you\'ve shared with us, and files we\'ve made for you. Private to your account.</p></div>' +
      '<div class="actions"><label class="btn btn-sm file-btn" id="upLabel"><input type="file" id="upInput" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip" class="sr-only"><span>Upload files</span></label></div></div>' +
      '<div class="files-bar"><div class="seg" role="tablist" aria-label="Folders" id="folderTabs"></div>' +
      '<label class="files-search"><span class="sr-only">Search files</span><input type="search" id="fileSearch" placeholder="Search by name" autocomplete="off"></label></div>' +
      '<div class="notice" id="upMsg" role="status" hidden></div>' +
      '<div id="filesGrid" class="files-grid" aria-live="polite"><div class="skeleton" style="width:60%"></div></div></section>';
    var lbl = $('upLabel');
    if (!canUpload()) { lbl.classList.add('is-locked'); lbl.setAttribute('title', 'Uploading needs an active plan'); }
  }

  function counts() {
    var c = { all: rows.length, photos: 0, documents: 0, deliverables: 0 };
    rows.forEach(function (f) { c[f.folder]++; });
    return c;
  }
  function renderTabs() {
    var c = counts(), tabs = [['all', 'All'], ['photos', 'Photos'], ['documents', 'Documents'], ['deliverables', R.FOLDERS.deliverables]];
    $('folderTabs').innerHTML = tabs.map(function (t) {
      var on = folder === t[0];
      return '<button type="button" role="tab" class="seg-btn" aria-selected="' + on + '" data-folder="' + t[0] + '">' + esc(t[1]) + ' <span class="muted">' + c[t[0]] + '</span></button>';
    }).join('');
  }
  function source(f) {
    if (f.from_sunstead) return 'From Sunstead';
    if (f.request_id) {
      var hist = (window.SSApp && window.SSApp.state.history) || [], q = hist.filter(function (r) { return r.id === f.request_id; })[0];
      return '<a class="link" href="#/requests/' + esc(f.request_id) + '">' + (q ? 'Sent with “' + esc(q.title.length > 36 ? q.title.slice(0, 34) + '…' : q.title) + '”' : 'Sent with a request') + '</a>';
    }
    return 'Uploaded by you';
  }
  function renderGrid() {
    var list = rows.filter(function (f) { return (folder === 'all' || f.folder === folder) && (!query || f.name.toLowerCase().indexOf(query) !== -1 || (f.note || '').toLowerCase().indexOf(query) !== -1); });
    var grid = $('filesGrid');
    if (!rows.length) {
      grid.innerHTML = '<div class="empty">No files yet. Upload a logo, photos or documents — anything you attach to a request shows up here too.</div>';
      return;
    }
    if (!list.length) { grid.innerHTML = '<div class="empty">Nothing matches' + (query ? ' “' + esc(query) + '”' : ' in this folder') + '.</div>'; return; }
    grid.innerHTML = list.map(function (f) {
      var img = f.folder !== 'documents' && R.IMAGE_EXT.test(f.name) && !/\.(heic|heif)$/i.test(f.name) && urls[f.path];
      var ext = (f.name.split('.').pop() || 'file').toUpperCase().slice(0, 4);
      return '<article class="file-card">' +
        '<div class="file-thumb">' + (img ? '<img src="' + esc(urls[f.path]) + '" alt="" loading="lazy">' : '<span class="file-ext">' + esc(ext) + '</span>') + '</div>' +
        '<div class="file-info"><b class="file-name" title="' + esc(f.name) + '">' + esc(f.name) + '</b>' +
        '<span class="small muted">' + [size(f.size_bytes), esc(SS.fmtDate(f.created_at))].filter(Boolean).join(' · ') + '</span>' +
        '<span class="small">' + source(f) + '</span>' + (f.note ? '<span class="small muted">' + esc(f.note) + '</span>' : '') + '</div>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-download="' + esc(f.path) + '" data-name="' + esc(f.name) + '">Download</button></article>';
    }).join('');
  }

  async function load(force) {
    if (force) window.SSData.reset('files');
    try {
      rows = await window.SSData.files();
    } catch (e) {
      $('filesGrid').innerHTML = '<div class="notice warn">Your files didn\'t load. Refresh the page to try again.</div>';
      return;
    }
    renderTabs(); renderGrid();
    var imgs = rows.filter(function (f) { return R.IMAGE_EXT.test(f.name) && !urls[f.path]; }).slice(0, 120).map(function (f) { return f.path; });
    if (imgs.length) { Object.assign(urls, await window.SSData.signedUrls(imgs)); renderGrid(); }
  }

  async function download(path, name, btn) {
    btn.disabled = true;
    var r = await SS.client.storage.from('request-files').createSignedUrl(path, 300, { download: name });
    btn.disabled = false;
    if (r.error || !r.data) { window.SSShell.toast('That file isn\'t available right now. Please try again.', 'warn'); return; }
    location.assign(r.data.signedUrl);
  }

  async function upload(input) {
    var msg = $('upMsg'), files = Array.prototype.slice.call(input.files || []);
    input.value = '';
    msg.hidden = true;
    if (!files.length) return;
    if (!canUpload()) { SS.planPicker(window.SSApp.state.profile, 'Adding files needs an active plan.'); return; }
    if (files.length > MAX_FILES) { msg.className = 'notice warn'; msg.textContent = 'Up to ' + MAX_FILES + ' files at a time.'; msg.hidden = false; return; }
    var big = files.filter(function (f) { return f.size > MAX_BYTES; })[0];
    if (big) { msg.className = 'notice warn'; msg.textContent = '“' + big.name + '” is larger than 8 MB. Try a smaller copy.'; msg.hidden = false; return; }
    msg.className = 'notice'; msg.textContent = 'Uploading ' + files.length + ' file' + (files.length === 1 ? '' : 's') + '…'; msg.hidden = false;
    try {
      var paths = await window.SSApp.uploadFiles(files);
      var r = await SS.api('files', { action: 'register', items: files.map(function (f, i) { return { path: paths[i], name: f.name, size: f.size, mime: f.type || null }; }) });
      if (!r.ok) throw new Error(r.data.error || 'save');
      msg.className = 'notice ok'; msg.textContent = 'Uploaded. ' + (files.length === 1 ? 'It\'s' : 'They\'re') + ' in your files now.';
      await load(true);
    } catch (e) {
      msg.className = 'notice warn';
      msg.textContent = e.message === 'upload' ? 'One of the files didn\'t upload. Try a smaller file, or a JPG, PNG or PDF.' : (e.message && e.message !== 'save' ? e.message : 'Those files didn\'t save. Please try again.');
    }
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    var fb = t.closest('[data-folder]'); if (fb) { folder = fb.getAttribute('data-folder'); renderTabs(); renderGrid(); return; }
    var dl = t.closest('[data-download]'); if (dl) { download(dl.getAttribute('data-download'), dl.getAttribute('data-name'), dl); return; }
    var up = t.closest('#upLabel.is-locked'); if (up) { e.preventDefault(); SS.planPicker(window.SSApp.state.profile, 'Adding files needs an active plan.'); }
  });
  document.addEventListener('change', function (e) { if (e.target.id === 'upInput') upload(e.target); });
  document.addEventListener('input', function (e) { if (e.target.id === 'fileSearch') { query = e.target.value.trim().toLowerCase(); if (rows) renderGrid(); } });

  // Load the index once at start so the command palette can find files from anywhere.
  document.addEventListener('ss:ready', function () {
    if (!window.SSShell.has('files')) return;
    window.SSData.files().then(function (r) { if (!rows) rows = r; }).catch(function () {});
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.files = { show: function () { frame(); load(false); } };
  window.SSShell.addProvider(function () {
    return (rows || []).slice(0, 60).map(function (f) {
      return { group: 'Files', label: f.name, hint: R.FOLDERS[f.folder], keywords: 'file download ' + (f.note || ''), run: function () { window.SSShell.go('files'); setTimeout(function () { var s = $('fileSearch'); if (s) { s.value = f.name; query = f.name.toLowerCase(); renderGrid(); } }, 60); } };
    });
  });
})();
