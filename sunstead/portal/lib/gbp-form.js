/* The Google profile details form, shared by the client's page (portal/views/google.js) and the
   owner's dialog (portal/admin-clients.js), so both fill in exactly the same fields.
     SSGbpForm.html(details, opts)   the fields (no <form> tag, no buttons)
     SSGbpForm.read(holder)          the details as typed
     SSGbpForm.showErrors(holder, errors)   puts each message under its field; returns the first one
   The rules are in portal/lib/gbp-core.js; the server checks them again. A business that goes to its
   customers is never asked for a street address. */
(function () {
  'use strict';
  var SS = window.SS, G = window.SSGbpCore, R = window.SSRequestCore, esc = SS.esc;

  function err(key) { return '<span class="err" data-err="' + key + '" role="alert"></span>'; }
  function hint(t) { return '<span class="hint">' + t + '</span>'; }
  function timeInput(name, value, label) {
    return '<input type="time" name="' + name + '" value="' + esc(value || '') + '" aria-label="' + esc(label) + '" step="300">';
  }
  function radio(name, value, label, cur, sub) {
    return '<label class="choice"><input type="radio" name="' + name + '" value="' + value + '"' + (cur === value ? ' checked' : '') + '><span><b>' + esc(label) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span></label>';
  }
  // A list the client ticks and adds to: what we already have comes ticked, and they add the rest.
  function tickList(kind, items, addLabel, placeholder) {
    return '<div class="tick-list" data-ticks="' + kind + '">' + items.map(function (s) { return tick(kind, s); }).join('') + '</div>' +
      '<div class="tick-add"><input type="text" data-tick-input="' + kind + '" maxlength="' + (kind === 'svc' ? G.MAX.service : G.MAX.area) + '" placeholder="' + esc(placeholder) + '" aria-label="' + esc(addLabel) + '" autocomplete="off">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-tick-add="' + kind + '">Add</button></div>';
  }
  function tick(kind, text) {
    return '<label class="chk tick"><input type="checkbox" name="' + kind + '" value="' + esc(text) + '" checked><span>' + esc(text) + '</span></label>';
  }

  function html(d, opts) {
    d = d || {}; opts = opts || {};
    var p = opts.prefix || 'gb', a = d.address || {}, h = d.hours || {}, reg = h.regular || {};
    var cat = d.category || '', sa = d.location_type === 'service_area', store = d.location_type === 'storefront';
    var catOptions = '<option value="">Choose one</option>' + G.CATEGORIES.map(function (c) { return '<option' + (c === cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
      '<option value="other"' + (cat === 'other' ? ' selected' : '') + '>Other (type it)</option>';
    return '' +
      '<div class="field"><label for="' + p + 'Name">Business name</label><input id="' + p + 'Name" name="name" maxlength="' + G.MAX.name + '" autocomplete="organization" value="' + esc(d.name || '') + '">' +
        hint('Exactly as on your sign or paperwork. No towns or services added.') + err('name') + '</div>' +
      '<div class="row two"><div class="field"><label for="' + p + 'Cat">Primary category</label><select id="' + p + 'Cat" name="category" data-gb-cat>' + catOptions + '</select>' +
        hint('The trade that brings in most of your work. Google\'s own list has the final wording.') + err('category') + '</div>' +
        '<div class="field" data-gb-other' + (cat === 'other' ? '' : ' hidden') + '><label for="' + p + 'CatO">Your category</label><input id="' + p + 'CatO" name="category_other" autocomplete="off" maxlength="' + G.MAX.category + '" value="' + esc(d.category_other || '') + '"></div></div>' +
      '<fieldset class="field gb-set"><legend class="label">Services</legend>' + hint(((d.services || []).length ? 'Tick the ones you offer and add any that are missing.' : 'Add each service you offer.') + ' Just the service: no towns.') +
        tickList('svc', d.services || [], 'Add a service', 'e.g. Driveway cleaning') + err('services') + '</fieldset>' +
      '<div class="row two"><div class="field"><label for="' + p + 'Phone">Phone</label><input id="' + p + 'Phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" value="' + esc(d.phone || '') + '">' + hint('The number customers call.') + err('phone') + '</div>' +
        '<div class="field"><label for="' + p + 'Site">Website</label><input id="' + p + 'Site" name="website" inputmode="url" autocomplete="url" spellcheck="false" value="' + esc(String(d.website || '').replace(/^https?:\/\//, '')) + '">' + err('website') + '</div></div>' +
      '<fieldset class="field gb-set"><legend class="label">Where you work</legend><div class="choices" role="radiogroup">' +
        radio('location_type', 'service_area', 'I go to my customers', d.location_type, 'No address is shown on Google.') +
        radio('location_type', 'storefront', 'Customers come to my location', d.location_type, 'Your address is shown on Google.') + '</div>' + err('location_type') +
        '<div data-gb-store' + (store ? '' : ' hidden') + '><div class="field"><label for="' + p + 'A1">Street address</label><input id="' + p + 'A1" name="line1" maxlength="120" autocomplete="address-line1" value="' + esc(a.line1 || '') + '"></div>' +
          '<div class="field"><label for="' + p + 'A2">Suite or unit <span class="muted">(optional)</span></label><input id="' + p + 'A2" name="line2" maxlength="60" autocomplete="address-line2" value="' + esc(a.line2 || '') + '"></div>' +
          '<div class="row three"><div class="field"><label for="' + p + 'City">City</label><input id="' + p + 'City" name="city" maxlength="60" autocomplete="address-level2" value="' + esc(a.city || '') + '"></div>' +
          '<div class="field"><label for="' + p + 'State">State</label><input id="' + p + 'State" name="state" maxlength="2" autocomplete="address-level1" autocapitalize="characters" value="' + esc(a.state || '') + '"></div>' +
          '<div class="field"><label for="' + p + 'Zip">ZIP</label><input id="' + p + 'Zip" name="zip" maxlength="10" inputmode="numeric" autocomplete="postal-code" value="' + esc(a.zip || '') + '"></div></div>' + err('address') + '</div>' +
        '<p class="notice small" data-gb-sa' + (sa ? '' : ' hidden') + '>We don\'t ask for your address. Google will ask for one to verify you, and you tell Google there to keep it hidden.</p>' +
        '<div class="field" data-gb-areas' + (d.location_type ? '' : ' hidden') + '><span class="label" data-gb-areas-label>' + (store ? 'Places you also travel to (optional)' : 'Places you travel to') + '</span>' +
          hint('Only the places you really work, as cities or counties. Google allows up to ' + G.MAX.areas + '.') +
          tickList('area', d.service_areas || [], 'Add a place', 'e.g. Pasco County') + err('service_areas') + '</div></fieldset>' +
      '<fieldset class="field gb-set hrs"><legend class="label">Hours</legend><div class="choices" role="radiogroup">' +
        radio('hours_mode', 'set', 'Show these hours', h.mode) + radio('hours_mode', 'none', 'Don\'t show hours', h.mode, 'For work by appointment.') + '</div>' + err('hours') +
        '<div data-gb-hours' + (h.mode === 'set' ? '' : ' hidden') + '>' + R.DAYS.map(function (day) {
          var s = reg[day] || {}, closed = s.closed === true;
          return '<div class="hrs-day" data-day="' + day + '"><span class="hrs-name">' + R.DAY_NAMES[day] + '</span><div class="hrs-slot"><label class="chk"><input type="checkbox" name="' + day + '.closed"' + (closed ? ' checked' : '') + ' data-gb-closed aria-label="' + R.DAY_NAMES[day] + ' closed"> Closed</label>' +
            '<span class="hrs-times"' + (closed ? ' hidden' : '') + '>' + timeInput(day + '.open', s.open, R.DAY_NAMES[day] + ' opens') + '<span aria-hidden="true">to</span>' + timeInput(day + '.close', s.close, R.DAY_NAMES[day] + ' closes') + '</span></div>' + err('hours.' + day) + '</div>';
        }).join('') + '<button type="button" class="btn btn-ghost btn-sm" data-gb-copy-mon>Copy Monday to Tuesday–Friday</button></div></fieldset>' +
      '<div class="field"><label for="' + p + 'Desc">Description</label><textarea id="' + p + 'Desc" name="description" rows="5" maxlength="' + G.MAX.description + '" data-gb-desc>' + esc(d.description || '') + '</textarea>' +
        '<span class="hint gb-desc-foot"><span>What you do, in plain words. No links. <span data-gb-count></span></span><button type="button" class="linkbtn" data-gb-draft>Write a draft for me</button></span>' + err('description') + '</div>' +
      '<div class="field"><label for="' + p + 'Owner">The Google account that will own the profile</label><input id="' + p + 'Owner" name="owner_google_email" type="email" autocomplete="email" spellcheck="false" autocapitalize="none" value="' + esc(d.owner_google_email || '') + '">' +
        hint('Yours, not ours: the profile belongs to this account. Use one the business will keep.') + err('owner_google_email') + '</div>' +
      '<fieldset class="field gb-set"><legend class="label">Is your business already on Google?</legend><div class="choices" role="radiogroup">' +
        Object.keys(G.EXISTING).map(function (k) { return radio('has_existing', k, G.EXISTING[k], d.has_existing); }).join('') + '</div>' + err('has_existing') +
        '<div class="field" data-gb-existing' + (d.has_existing === 'yes' ? '' : ' hidden') + '><label for="' + p + 'Ex">Its link on Google Maps <span class="muted">(optional)</span></label><input id="' + p + 'Ex" name="existing_url" autocomplete="off" inputmode="url" spellcheck="false" value="' + esc(d.existing_url || '') + '">' + err('existing_url') + '</div></fieldset>';
  }

  function val(holder, name) { var el = holder.querySelector('[name="' + name + '"]'); return el ? el.value : ''; }
  function picked(holder, name) { var el = holder.querySelector('[name="' + name + '"]:checked'); return el ? el.value : ''; }
  function ticks(holder, kind) {
    var out = Array.prototype.map.call(holder.querySelectorAll('[name="' + kind + '"]:checked'), function (c) { return c.value; });
    // Something typed but not yet added still counts: nobody should lose a service to a missed button.
    var pending = holder.querySelector('[data-tick-input="' + kind + '"]');
    if (pending && pending.value.trim()) out.push(pending.value.trim());
    return out;
  }
  function read(holder) {
    var type = picked(holder, 'location_type'), mode = picked(holder, 'hours_mode'), regular = {};
    R.DAYS.forEach(function (day) {
      var c = holder.querySelector('[name="' + day + '.closed"]');
      regular[day] = c && c.checked ? { closed: true } : { closed: false, open: val(holder, day + '.open'), close: val(holder, day + '.close') };
    });
    return {
      name: val(holder, 'name'), category: val(holder, 'category'), category_other: val(holder, 'category_other'),
      services: ticks(holder, 'svc'), phone: val(holder, 'phone'), website: val(holder, 'website'), location_type: type,
      address: type === 'storefront' ? { line1: val(holder, 'line1'), line2: val(holder, 'line2'), city: val(holder, 'city'), state: val(holder, 'state'), zip: val(holder, 'zip') } : null,
      service_areas: ticks(holder, 'area'), hours: { mode: mode, regular: mode === 'set' ? regular : null },
      description: val(holder, 'description'), owner_google_email: val(holder, 'owner_google_email'),
      has_existing: picked(holder, 'has_existing'), existing_url: val(holder, 'existing_url')
    };
  }

  function showErrors(holder, errors) {
    holder.querySelectorAll('[data-err]').forEach(function (e) { e.textContent = ''; });
    holder.querySelectorAll('.bad').forEach(function (e) { e.classList.remove('bad'); });
    var first = null;
    Object.keys(errors || {}).forEach(function (k) {
      var el = holder.querySelector('[data-err="' + k + '"]') || holder.querySelector('[data-err="' + k.split('.')[0] + '"]');
      if (!el) return;
      el.textContent = errors[k];
      var row = el.closest('.hrs-day, .field');
      if (row) row.classList.add('bad');
      if (!first || (el.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)) first = el;
    });
    return first;
  }

  // An answer that was marked wrong stops being marked the moment it is changed; the note above the
  // button goes when nothing is marked any more. The next Confirm checks everything again.
  function clearError(holder, el) {
    var row = el && el.closest('.hrs-day, .field');
    while (row && holder.contains(row)) {
      if (row.classList.contains('bad')) {
        row.classList.remove('bad');
        Array.prototype.forEach.call(row.querySelectorAll('[data-err]'), function (e) { if (e.closest('.hrs-day, .field') === row) e.textContent = ''; });
      }
      row = row.parentElement && row.parentElement.closest('.hrs-day, .field');
    }
    if (!holder.querySelector('.bad')) { var note = holder.querySelector('.notice[role="alert"]'); if (note) note.hidden = true; }
  }

  function count(holder) {
    var t = holder.querySelector('[data-gb-desc]'), c = holder.querySelector('[data-gb-count]');
    if (t && c) c.textContent = t.value.length + ' of ' + G.MAX.description + ' characters.';
  }
  function addTick(holder, kind) {
    var input = holder.querySelector('[data-tick-input="' + kind + '"]'), listEl = holder.querySelector('[data-ticks="' + kind + '"]');
    var text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) { input.focus(); return; }
    var dupe = Array.prototype.some.call(listEl.querySelectorAll('input'), function (c) { if (c.value.toLowerCase() === text.toLowerCase()) { c.checked = true; return true; } return false; });
    if (!dupe) {
      var label = document.createElement('label'), box = document.createElement('input'), span = document.createElement('span');
      label.className = 'chk tick'; box.type = 'checkbox'; box.name = kind; box.value = text; box.checked = true; span.textContent = text;
      label.appendChild(box); label.appendChild(span); listEl.appendChild(label);
    }
    input.value = ''; input.focus();
    clearError(holder, listEl);
  }
  // Show and hide the parts that depend on an answer. Called after drawing and on every change.
  function sync(holder) {
    var type = picked(holder, 'location_type'), mode = picked(holder, 'hours_mode');
    var set = function (sel, on) { var el = holder.querySelector(sel); if (el) el.hidden = !on; };
    set('[data-gb-store]', type === 'storefront'); set('[data-gb-sa]', type === 'service_area'); set('[data-gb-areas]', !!type);
    var lab = holder.querySelector('[data-gb-areas-label]');
    if (lab) lab.textContent = type === 'storefront' ? 'Places you also travel to (optional)' : 'Places you travel to';
    set('[data-gb-hours]', mode === 'set');
    set('[data-gb-other]', val(holder, 'category') === 'other');
    set('[data-gb-existing]', picked(holder, 'has_existing') === 'yes');
    count(holder);
  }

  // One set of listeners for every copy of the form on the page.
  function holderOf(t) { return t.closest('[data-gbp-form]'); }
  document.addEventListener('change', function (e) {
    var holder = holderOf(e.target); if (!holder) return;
    if (e.target.matches('[data-gb-closed]')) { var times = e.target.closest('.hrs-slot').querySelector('.hrs-times'); if (times) times.hidden = e.target.checked; }
    clearError(holder, e.target);
    sync(holder);
  });
  document.addEventListener('input', function (e) {
    var holder = holderOf(e.target); if (!holder) return;
    if (e.target.matches('[data-gb-desc]')) count(holder);
    if (!e.target.matches('[data-tick-input]')) clearError(holder, e.target);
  });
  document.addEventListener('keydown', function (e) {
    var input = e.target.closest && e.target.closest('[data-tick-input]');
    if (input && e.key === 'Enter') { e.preventDefault(); addTick(holderOf(input), input.getAttribute('data-tick-input')); }
  });
  document.addEventListener('click', function (e) {
    var holder = holderOf(e.target); if (!holder) return;
    var b;
    if ((b = e.target.closest('[data-tick-add]'))) { addTick(holder, b.getAttribute('data-tick-add')); return; }
    if (e.target.closest('[data-gb-copy-mon]')) {
      var mon = holder.querySelector('[name="mon.closed"]');
      ['tue', 'wed', 'thu', 'fri'].forEach(function (day) {
        var c = holder.querySelector('[name="' + day + '.closed"]');
        c.checked = mon.checked; c.closest('.hrs-slot').querySelector('.hrs-times').hidden = mon.checked;
        holder.querySelector('[name="' + day + '.open"]').value = val(holder, 'mon.open');
        holder.querySelector('[name="' + day + '.close"]').value = val(holder, 'mon.close');
      });
      return;
    }
    if ((b = e.target.closest('[data-gb-draft]'))) {
      var t = holder.querySelector('[data-gb-desc]'), draft = G.draftDescription(G.validate(read(holder), {}).clean);
      if (!draft) { showErrors(holder, { description: 'Add the business name first, then try again.' }); return; }
      if (t.value.trim() && t.value !== draft) {
        t.dataset.prev = t.value;
        if (!holder.querySelector('[data-gb-undraft]')) {
          var undo = document.createElement('button');
          undo.type = 'button'; undo.className = 'linkbtn'; undo.setAttribute('data-gb-undraft', ''); undo.textContent = 'Put my text back';
          b.parentNode.insertBefore(undo, b.nextSibling);
        }
      }
      t.value = draft; count(holder); clearError(holder, t); t.focus();
      return;
    }
    if ((b = e.target.closest('[data-gb-undraft]'))) {
      var ta = holder.querySelector('[data-gb-desc]');
      if (ta.dataset.prev != null) { ta.value = ta.dataset.prev; delete ta.dataset.prev; count(holder); }
      b.remove();
    }
  });

  window.SSGbpForm = { html: html, read: read, showErrors: showErrors, sync: sync };
})();
