/* Guided editors: hours, price list / menu, special, photo drop. Each builds the same request record
   as the plain forms (no parallel system) and is checked by portal/lib/request-core.js — the file the
   server uses too. Flow: fill in → "Review" shows a plain-English summary → "Send request".
   Exposes window.SSEditors = { has, render, collect, summary }. Rendering and sending are driven by dashboard.js. */
(function () {
  'use strict';
  var SS = window.SS, R = window.SSRequestCore, esc = SS.esc;
  var MAX_BYTES = 8 * 1024 * 1024;

  var HINTS = {
    hours_update: 'Set your regular week and any special dates. We show you exactly what changes before you send.',
    price_list: 'One row per item: add new ones, change prices, or take items off. Great for menus and service lists.',
    special: 'A deal, an event or an announcement, with the dates it runs. It goes on your site for those dates.',
    photo_drop: 'Drop in a batch of photos, add a caption, and tell us where each one should go.'
  };
  var state = { type: null, photos: [], stored: null, files: [] };

  function todayLocal() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function err(key) { return '<span class="err" data-err="' + esc(key) + '"></span>'; }
  function timeInput(name, value, label) {
    return '<input type="time" name="' + name + '" value="' + esc(value || '') + '" aria-label="' + esc(label) + '" step="300">';
  }

  /* ---------------- hours ---------------- */
  function slotRow(prefix, s, label) {
    s = s || {};
    var closed = s.closed === true;
    return '<label class="chk"><input type="checkbox" name="' + prefix + '.closed"' + (closed ? ' checked' : '') + ' data-closed-toggle> Closed</label>' +
      '<span class="hrs-times"' + (closed ? ' hidden' : '') + '>' + timeInput(prefix + '.open', s.open, label + ' opens') + '<span aria-hidden="true">to</span>' + timeInput(prefix + '.close', s.close, label + ' closes') + '</span>';
  }
  function holidayRow(i, h) {
    h = h || {};
    return '<div class="ed-row hol-row" data-hol="' + i + '">' +
      '<div class="field"><label>Date</label><input type="date" name="hol.' + i + '.date" value="' + esc(h.date || '') + '" min="' + todayLocal() + '"></div>' +
      '<div class="field"><label>Name (optional)</label><input name="hol.' + i + '.label" maxlength="60" value="' + esc(h.label || '') + '" placeholder="e.g. Christmas Eve"></div>' +
      '<div class="field hrs-slot">' + slotRow('hol.' + i, h, 'That day') + '</div>' +
      '<button type="button" class="icon-btn ed-remove" data-remove-row aria-label="Remove this date">×</button>' + err('holidays.' + i) + '</div>';
  }
  function renderHours(form, prefill) {
    var stored = state.stored && state.stored.hours;
    var start = (prefill && prefill.regular) || (stored && stored.regular) || {};
    var hol = (prefill && prefill.holidays) || [];
    form.innerHTML = '<p class="notice' + (stored ? '' : ' warn') + ' small">' + (stored
      ? 'These are the hours we have on file' + (state.stored.hours_updated_at ? ' (updated ' + esc(SS.fmtDate(state.stored.hours_updated_at)) + ')' : '') + '. Change what\'s different.'
      : 'We don\'t have your hours on file yet. Fill in each day once — next time you\'ll only change what\'s different.') + '</p>' +
      '<fieldset class="hrs"><legend class="label">Regular hours</legend>' +
      R.DAYS.map(function (d) {
        return '<div class="hrs-day" data-day="' + d + '"><span class="hrs-name">' + R.DAY_NAMES[d] + '</span><div class="hrs-slot">' + slotRow('reg.' + d, start[d], R.DAY_NAMES[d]) + '</div>' + err('regular.' + d) + '</div>';
      }).join('') +
      '<button type="button" class="btn btn-ghost btn-sm" data-copy-monday>Copy Monday to Tuesday–Friday</button></fieldset>' +
      '<fieldset class="hrs"><legend class="label">Holidays and special dates <span class="muted">(optional)</span></legend>' +
      '<div id="holRows">' + hol.map(function (h, i) { return holidayRow(i, h); }).join('') + '</div>' + err('holidays') +
      '<button type="button" class="btn btn-ghost btn-sm" data-add-holiday>Add a date</button></fieldset>' +
      '<div class="row two"><div class="field"><label for="hEff">Starting from <span class="muted">(optional)</span></label><input id="hEff" type="date" name="effective" value="' + esc((prefill && prefill.effective) || '') + '" min="' + todayLocal() + '">' + err('effective') + '</div>' +
      '<div class="field"><label for="hNotes">Anything else <span class="muted">(optional)</span></label><input id="hNotes" name="notes" maxlength="1000" value="' + esc((prefill && prefill.notes) || '') + '" placeholder="e.g. also update Google"></div></div>';
  }
  function slotFrom(form, prefix) {
    var closed = form.querySelector('[name="' + prefix + '.closed"]');
    if (closed && closed.checked) return { closed: true };
    return { closed: false, open: (form.querySelector('[name="' + prefix + '.open"]') || {}).value || '', close: (form.querySelector('[name="' + prefix + '.close"]') || {}).value || '' };
  }
  function collectHours(form) {
    var regular = {};
    R.DAYS.forEach(function (d) { regular[d] = slotFrom(form, 'reg.' + d); });
    var holidays = Array.prototype.map.call(form.querySelectorAll('[data-hol]'), function (row) {
      var i = row.getAttribute('data-hol');
      return Object.assign({ date: form.querySelector('[name="hol.' + i + '.date"]').value, label: form.querySelector('[name="hol.' + i + '.label"]').value }, slotFrom(form, 'hol.' + i));
    });
    return { regular: regular, holidays: holidays, effective: form.querySelector('[name="effective"]').value, notes: form.querySelector('[name="notes"]').value };
  }

  /* ---------------- price list ---------------- */
  function priceRow(i, r) {
    r = r || { action: 'change' };
    return '<div class="ed-row price-row" data-row="' + i + '">' +
      '<div class="field"><label>Do what</label><select name="row.' + i + '.action">' + Object.keys(R.PRICE_ACTIONS).map(function (k) { return '<option value="' + k + '"' + (r.action === k ? ' selected' : '') + '>' + R.PRICE_ACTIONS[k] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field pr-item"><label>Item</label><input name="row.' + i + '.item" maxlength="120" value="' + esc(r.item || '') + '"></div>' +
      '<div class="field pr-old"><label>Price now</label><input name="row.' + i + '.old_price" maxlength="30" value="' + esc(r.old_price || '') + '" placeholder="$12"></div>' +
      '<div class="field pr-new"><label>New price</label><input name="row.' + i + '.price" maxlength="30" value="' + esc(r.price || '') + '" placeholder="$14"></div>' +
      '<div class="field pr-desc"><label>Description <span class="muted">(optional)</span></label><input name="row.' + i + '.description" maxlength="300" value="' + esc(r.description || '') + '"></div>' +
      '<button type="button" class="icon-btn ed-remove" data-remove-row aria-label="Remove this item">×</button>' + err('rows.' + i) + '</div>';
  }
  function renderPrices(form, prefill) {
    var rows = (prefill && prefill.rows && prefill.rows.length) ? prefill.rows : [{ action: 'change' }];
    form.innerHTML = '<div class="field"><label for="plSection">Which menu or list? <span class="muted">(optional)</span></label><input id="plSection" name="section" maxlength="120" value="' + esc((prefill && prefill.section) || '') + '" placeholder="e.g. Brunch menu, Detailing packages">' + err('section') + '</div>' +
      '<div id="priceRows">' + rows.map(function (r, i) { return priceRow(i, r); }).join('') + '</div>' + err('rows') +
      '<div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-add-row>Add another item</button></div>' +
      '<div class="field"><label for="plNotes">Anything else <span class="muted">(optional)</span></label><textarea id="plNotes" name="notes" maxlength="1000">' + esc((prefill && prefill.notes) || '') + '</textarea>' + err('notes') + '</div>' +
      fileField('Photos or a copy of the new menu <span class="muted">(optional, up to 3)</span>', 'image/*,application/pdf', true);
  }
  function collectPrices(form) {
    return {
      section: form.querySelector('[name="section"]').value,
      rows: Array.prototype.map.call(form.querySelectorAll('[data-row]'), function (row) {
        var i = row.getAttribute('data-row'), v = function (k) { return form.querySelector('[name="row.' + i + '.' + k + '"]').value; };
        return { action: v('action'), item: v('item'), old_price: v('old_price'), price: v('price'), description: v('description') };
      }),
      notes: form.querySelector('[name="notes"]').value
    };
  }

  /* ---------------- special ---------------- */
  function renderSpecial(form, prefill) {
    prefill = prefill || {};
    form.innerHTML = '<div class="field"><label for="spTitle">Name of the special *</label><input id="spTitle" name="special_title" maxlength="120" value="' + esc(prefill.special_title || '') + '" placeholder="e.g. Half-off wings Mondays">' + err('special_title') + '</div>' +
      '<div class="field"><label for="spText">What it is *</label><textarea id="spText" name="special_text" maxlength="1500" placeholder="The deal, any fine print, and how people get it.">' + esc(prefill.special_text || '') + '</textarea>' + err('special_text') + '</div>' +
      '<div class="row two"><div class="field"><label for="spStart">Starts *</label><input id="spStart" type="date" name="start" value="' + esc(prefill.start || '') + '" min="' + todayLocal() + '">' + err('start') + '</div>' +
      '<div class="field"><label for="spEnd">Ends *</label><input id="spEnd" type="date" name="end" value="' + esc(prefill.end || '') + '" min="' + todayLocal() + '">' + err('end') + '</div></div>' +
      fileField('A photo for it <span class="muted">(optional)</span>', 'image/*', false);
  }
  function collectSpecial(form) {
    var v = function (k) { return form.querySelector('[name="' + k + '"]').value; };
    return { special_title: v('special_title'), special_text: v('special_text'), start: v('start'), end: v('end') };
  }

  /* ---------------- photo drop ---------------- */
  function photoRow(i, p) {
    return '<div class="ed-row photo-row" data-photo="' + i + '"><img class="ph-thumb" src="' + esc(p.url) + '" alt="">' +
      '<div class="ph-fields"><div class="ph-name small muted">' + esc(p.file.name) + ' · ' + Math.max(1, Math.round(p.file.size / 1024)) + ' KB</div>' +
      '<div class="field"><label>Caption <span class="muted">(optional)</span></label><input name="ph.' + i + '.caption" maxlength="200" value="' + esc(p.caption || '') + '"></div>' +
      '<div class="field"><label>Where should it go?</label><select name="ph.' + i + '.placement">' + R.PLACEMENTS.map(function (x) { return '<option' + (p.placement === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></div></div>' +
      '<button type="button" class="icon-btn ed-remove" data-remove-photo="' + i + '" aria-label="Remove ' + esc(p.file.name) + '">×</button>' + err('photos.' + i) + '</div>';
  }
  function renderPhotos(form) {
    state.photos.forEach(function (p) { if (p.url) URL.revokeObjectURL(p.url); });
    state.photos = [];
    form.innerHTML = '<div class="field"><span class="label">Your photos <span class="muted">(up to ' + R.MAX_PHOTOS + ', 8 MB each)</span></span>' +
      '<label class="file-drop" for="phFiles"><span>Choose photos from your phone or computer. JPG, PNG, WebP, GIF or HEIC.</span><input id="phFiles" type="file" accept="image/*" multiple style="font-size:.9rem"></label>' + err('photos') + '</div>' +
      '<div id="photoRows"></div>' +
      '<div class="field"><label for="phNotes">Anything else <span class="muted">(optional)</span></label><textarea id="phNotes" name="notes" maxlength="1000"></textarea>' + err('notes') + '</div>';
  }
  function drawPhotos(form) {
    var holder = form.querySelector('#photoRows');
    holder.innerHTML = state.photos.map(function (p, i) { return photoRow(i, p); }).join('');
  }
  function addPhotos(form, list) {
    var problem = '';
    Array.prototype.forEach.call(list, function (f) {
      if (state.photos.length >= R.MAX_PHOTOS) { problem = 'Up to ' + R.MAX_PHOTOS + ' photos at a time — send the rest in a second drop.'; return; }
      if (!/^image\//.test(f.type) && !R.IMAGE_EXT.test(f.name)) { problem = '“' + f.name + '” isn\'t a photo.'; return; }
      if (f.size > MAX_BYTES) { problem = '“' + f.name + '” is larger than 8 MB. Try a smaller copy.'; return; }
      state.photos.push({ file: f, url: URL.createObjectURL(f), caption: '', placement: R.PLACEMENTS[0] });
    });
    syncPhotoFields(form);
    drawPhotos(form);
    var e = form.querySelector('[data-err="photos"]'); if (e) e.textContent = problem;
  }
  function syncPhotoFields(form) {
    state.photos.forEach(function (p, i) {
      var c = form.querySelector('[name="ph.' + i + '.caption"]'), pl = form.querySelector('[name="ph.' + i + '.placement"]');
      if (c) p.caption = c.value; if (pl) p.placement = pl.value;
    });
  }
  function collectPhotos(form) {
    syncPhotoFields(form);
    // Paths are filled in after upload; until then each photo is matched by its position.
    return { photos: state.photos.map(function (p, i) { return { path: 'pending/' + i + '-' + p.file.name, caption: p.caption, placement: p.placement }; }), notes: form.querySelector('[name="notes"]').value };
  }

  /* ---------------- shared file picker (price list, special) ---------------- */
  function fileField(label, accept, multiple) {
    return '<div class="field"><span class="label">' + label + '</span>' +
      '<label class="file-drop" for="edFiles"><span>' + (multiple ? 'JPG, PNG or PDF, 8 MB each.' : 'JPG or PNG, 8 MB or less.') + '</span><input id="edFiles" type="file" accept="' + accept + '"' + (multiple ? ' multiple' : '') + ' style="font-size:.9rem"></label>' +
      '<div class="file-list" id="edFileList"></div>' + err('files') + '</div>';
  }
  function plainFiles(form) {
    var input = form.querySelector('#edFiles');
    return input ? Array.prototype.slice.call(input.files || []) : [];
  }

  /* ---------------- public API ---------------- */
  var SPECS = {
    hours_update: { render: renderHours, collect: collectHours },
    price_list: { render: renderPrices, collect: collectPrices },
    special: { render: renderSpecial, collect: collectSpecial },
    photo_drop: { render: renderPhotos, collect: collectPhotos }
  };
  function has(type) { return !!SPECS[type]; }

  // Draws the editor's fields into `holder` (inside the request form).
  async function render(type, holder, prefill) {
    state.type = type;
    if (type === 'hours_update') {
      holder.innerHTML = '<div class="skeleton" style="width:60%"></div>';
      try { state.stored = await window.SSData.settings(); } catch (e) { state.stored = null; }
    }
    SPECS[type].render(holder, prefill);
  }

  // Reads and checks the editor. Returns { ok, details, files: [File], errors }.
  function collect(type, holder) {
    var details = SPECS[type].collect(holder);
    var files = type === 'photo_drop' ? state.photos.map(function (p) { return p.file; }) : plainFiles(holder);
    var max = R.EDITORS[type].maxFiles;
    var errors = {};
    if (files.length > max) errors.files = max ? 'Up to ' + max + ' file' + (max === 1 ? '' : 's') + ' here.' : 'This one doesn\'t take files.';
    files.forEach(function (f) { if (f.size > MAX_BYTES) errors.files = '“' + f.name + '” is larger than 8 MB. Try a smaller copy.'; });
    var ctx = { today: todayLocal(), attachments: type === 'photo_drop' ? details.photos.map(function (p) { return p.path; }) : [] };
    var check = R.validateEditor(type, details, ctx);
    if (!check.ok) Object.assign(errors, check.errors);
    return { ok: !Object.keys(errors).length, details: check.ok ? check.clean : details, files: files, errors: errors, title: check.title };
  }

  // The plain-English summary shown before sending (same words the request will show afterwards).
  function summary(type, details) {
    var d = details;
    if (type === 'hours_update') d = Object.assign({}, details, { changes: R.hoursDiff(state.stored && state.stored.hours, details) });
    return R.describe(type, d).map(function (s) {
      return '<div class="sum-sec"><h4>' + esc(s.heading) + '</h4><ul>' + s.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></div>';
    }).join('');
  }

  function showErrors(holder, errors) {
    holder.querySelectorAll('[data-err]').forEach(function (e) { e.textContent = ''; });
    holder.querySelectorAll('.bad').forEach(function (e) { e.classList.remove('bad'); });
    var first = null;
    Object.keys(errors).forEach(function (k) {
      var el = holder.querySelector('[data-err="' + k + '"]');
      if (!el) el = holder.querySelector('[data-err="' + k.split('.')[0] + '"]') || holder.querySelector('[data-err="files"]');
      if (el) { el.textContent = errors[k]; var row = el.closest('.ed-row, .hrs-day, .field'); if (row) row.classList.add('bad'); first = first || el; }
    });
    return first;
  }

  // Row add / remove and other small helpers, delegated so re-rendering never loses them.
  document.addEventListener('click', function (e) {
    var t = e.target, form = t.closest('#reqForm');
    if (!form) return;
    if (t.closest('[data-add-row]')) {
      var rows = form.querySelector('#priceRows'), n = rows.querySelectorAll('[data-row]').length;
      if (n >= 60) { SSShell.toast('Up to 60 items per request — send the rest as a second one.', 'warn'); return; }
      var idx = n ? Number(rows.lastElementChild.getAttribute('data-row')) + 1 : 0;
      rows.insertAdjacentHTML('beforeend', priceRow(idx, { action: 'change' }));
      rows.lastElementChild.querySelector('[name$=".item"]').focus();
      return;
    }
    if (t.closest('[data-add-holiday]')) {
      var hol = form.querySelector('#holRows'), m = hol.querySelectorAll('[data-hol]').length;
      if (m >= 20) { SSShell.toast('Up to 20 special dates at a time.', 'warn'); return; }
      var hi = m ? Number(hol.lastElementChild.getAttribute('data-hol')) + 1 : 0;
      hol.insertAdjacentHTML('beforeend', holidayRow(hi, {}));
      hol.lastElementChild.querySelector('input[type="date"]').focus();
      return;
    }
    var rm = t.closest('[data-remove-row]');
    if (rm) {
      var row = rm.closest('.ed-row'), list = row.parentNode;
      if (list.id === 'priceRows' && list.children.length === 1) { SSShell.toast('Keep at least one item.', 'warn'); return; }
      row.remove(); return;
    }
    var rp = t.closest('[data-remove-photo]');
    if (rp) {
      syncPhotoFields(form);
      var i = Number(rp.getAttribute('data-remove-photo')), gone = state.photos.splice(i, 1)[0];
      if (gone && gone.url) URL.revokeObjectURL(gone.url);
      drawPhotos(form); return;
    }
    if (t.closest('[data-copy-monday]')) {
      var mon = slotFrom(form, 'reg.mon');
      ['tue', 'wed', 'thu', 'fri'].forEach(function (d) {
        var c = form.querySelector('[name="reg.' + d + '.closed"]');
        c.checked = !!mon.closed;
        form.querySelector('[name="reg.' + d + '.open"]').value = mon.open || '';
        form.querySelector('[name="reg.' + d + '.close"]').value = mon.close || '';
        c.closest('.hrs-slot').querySelector('.hrs-times').hidden = !!mon.closed;
      });
      SSShell.toast('Copied Monday to Tuesday–Friday.', 'ok');
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target, form = t.closest('#reqForm');
    if (!form) return;
    if (t.matches('[data-closed-toggle]')) { t.closest('.hrs-slot').querySelector('.hrs-times').hidden = t.checked; return; }
    if (t.id === 'phFiles') { addPhotos(form, t.files); t.value = ''; return; }
    if (t.id === 'edFiles') {
      var files = Array.prototype.slice.call(t.files || []);
      form.querySelector('#edFileList').innerHTML = files.map(function (f) { return '<div><span>' + esc(f.name) + '</span><span class="muted">' + Math.max(1, Math.round(f.size / 1024)) + ' KB</span></div>'; }).join('');
    }
  });

  window.SSEditors = { has: has, render: render, collect: collect, summary: summary, showErrors: showErrors, HINTS: HINTS, photoCount: function () { return state.photos.length; } };
})();
