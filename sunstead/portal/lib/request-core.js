/* Request logic shared by the browser and the server (netlify/lib/validate.js requires this file),
   so the guided editors are checked by exactly the same rules on both sides.
   Statuses and the request timeline, the hours / price list / special / photo drop editors,
   plain-English summaries, the specials calendar and a couple of small helpers.
   Runs in the browser (window.SSRequestCore) and in Node (require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SSRequestCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- statuses + timeline ---------------- */
  var STATUSES = ['submitted', 'in_progress', 'preview_ready', 'approved', 'done'];
  // The words a client reads (the same as portal/lib/plan-core.js STATUS_WORDS).
  var STATUS_LABELS = { submitted: 'Received', in_progress: 'In progress', preview_ready: 'Preview ready', approved: 'Approved', done: 'Live' };
  var STEP_NOTES = { submitted: 'Sunstead has it', in_progress: 'Being worked on', preview_ready: 'Look it over', approved: 'You said go', done: 'On your site' };
  var OPTIONAL_STEPS = { preview_ready: true, approved: true }; // not every change needs a preview

  function statusLabel(s) { return STATUS_LABELS[s] || String(s || ''); }

  // Steps for the timeline. events: [{ kind: 'status', meta: { to }, created_at }] from the request thread.
  // A step is done when the request has passed it, current when it is there now, skipped when the
  // request went past an optional preview step without stopping, and todo otherwise.
  function timeline(req, events) {
    var cur = STATUSES.indexOf(req && req.status);
    if (cur < 0) cur = 0;
    var reachedAt = { submitted: req && req.created_at };
    (events || []).forEach(function (e) {
      if (e && e.kind === 'status' && e.meta && STATUSES.indexOf(e.meta.to) !== -1) {
        if (!reachedAt[e.meta.to] || e.created_at > reachedAt[e.meta.to]) reachedAt[e.meta.to] = e.created_at;
      }
    });
    return STATUSES.map(function (key, i) {
      var state;
      if (i === cur) state = 'current';
      else if (i > cur) state = 'todo';
      else if (OPTIONAL_STEPS[key] && !reachedAt[key]) state = 'skipped';
      else state = 'done';
      return { key: key, label: STATUS_LABELS[key], note: STEP_NOTES[key], state: state, at: state === 'done' || state === 'current' ? (reachedAt[key] || null) : null };
    });
  }

  // What the client can do with a request in each status.
  function clientActions(status) {
    var preview = status === 'preview_ready';
    return { approve: preview, tweaks: preview, comment: true };
  }

  /* ---------------- small validators ---------------- */
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  function isDate(s) {
    if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }
  function addDays(day, n) {
    var d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  function text(v, max) { return typeof v === 'string' ? v.trim().slice(0, max + 1) : ''; }
  function tooLong(v, max) { return v.length > max ? 'That\'s a little long — keep it under ' + max + ' characters.' : ''; }

  /* ---------------- hours ---------------- */
  var DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  var DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
  var MAX_HOLIDAYS = 20;

  function fmtTime(t) {
    var h = Number(t.slice(0, 2)), m = t.slice(3);
    if (h === 0 && m === '00') return 'Midnight';
    if (h === 12 && m === '00') return 'Noon';
    return (h % 12 || 12) + ':' + m + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function fmtSlot(s) {
    if (!s || s.closed) return 'Closed';
    return fmtTime(s.open) + ' – ' + fmtTime(s.close) + (s.close <= s.open ? ' (next day)' : '');
  }
  // One day's hours: { closed: true } or { closed: false, open: 'HH:MM', close: 'HH:MM' }.
  // A close time earlier than the open time means after midnight (bars, late kitchens).
  function cleanSlot(v) {
    v = v && typeof v === 'object' ? v : {};
    if (v.closed === true) return { ok: true, slot: { closed: true } };
    if (!TIME_RE.test(v.open || '') || !TIME_RE.test(v.close || '')) return { ok: false, error: 'Add an opening and closing time, or mark the day closed.' };
    if (v.open === v.close) return { ok: false, error: 'Opening and closing times can\'t be the same.' };
    return { ok: true, slot: { closed: false, open: v.open, close: v.close } };
  }
  function validateHours(input, today) {
    input = input && typeof input === 'object' ? input : {};
    var errors = {}, regular = {}, holidays = [];
    var reg = input.regular && typeof input.regular === 'object' ? input.regular : {};
    DAYS.forEach(function (d) {
      var c = cleanSlot(reg[d]);
      if (!c.ok) errors['regular.' + d] = DAY_NAMES[d] + ': ' + c.error; else regular[d] = c.slot;
    });
    var list = Array.isArray(input.holidays) ? input.holidays : [];
    if (list.length > MAX_HOLIDAYS) errors.holidays = 'Up to ' + MAX_HOLIDAYS + ' special dates at a time.';
    var seen = {};
    list.slice(0, MAX_HOLIDAYS).forEach(function (h, i) {
      h = h && typeof h === 'object' ? h : {};
      var key = 'holidays.' + i;
      if (!isDate(h.date)) { errors[key] = 'Pick a date.'; return; }
      if (today && (daysBetween(today, h.date) < -1 || daysBetween(today, h.date) > 400)) { errors[key] = 'Pick a date from today up to a year ahead.'; return; }
      if (seen[h.date]) { errors[key] = 'That date is listed twice.'; return; }
      seen[h.date] = true;
      var label = text(h.label, 60);
      if (label.length > 60) { errors[key] = 'Keep the name under 60 characters.'; return; }
      var c = cleanSlot(h);
      if (!c.ok) { errors[key] = c.error; return; }
      holidays.push(Object.assign({ date: h.date, label: label }, c.slot));
    });
    holidays.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var effective = text(input.effective, 10);
    if (effective && !isDate(effective)) errors.effective = 'Pick a date, or leave it blank for "as soon as possible".';
    var notes = text(input.notes, 1000);
    if (tooLong(notes, 1000)) errors.notes = tooLong(notes, 1000);
    return { ok: !Object.keys(errors).length, errors: errors, clean: { regular: regular, holidays: holidays, effective: effective, notes: notes } };
  }
  // Plain-English list of what changes between the stored hours (may be null) and the new ones.
  function hoursDiff(before, after) {
    var lines = [];
    var bReg = (before && before.regular) || {}, aReg = (after && after.regular) || {};
    DAYS.forEach(function (d) {
      var was = bReg[d] ? fmtSlot(bReg[d]) : null, now = aReg[d] ? fmtSlot(aReg[d]) : null;
      if (now && was !== now) lines.push(DAY_NAMES[d] + ': ' + (was ? was + ' → ' : '') + now);
    });
    var bHol = {}, aHol = {};
    ((before && before.holidays) || []).forEach(function (h) { bHol[h.date] = h; });
    ((after && after.holidays) || []).forEach(function (h) { aHol[h.date] = h; });
    Object.keys(aHol).sort().forEach(function (date) {
      var h = aHol[date], name = h.label ? h.label + ' (' + fmtDay(date) + ')' : fmtDay(date);
      if (!bHol[date]) lines.push(name + ': ' + fmtSlot(h) + ' — new');
      else if (fmtSlot(bHol[date]) !== fmtSlot(h)) lines.push(name + ': ' + fmtSlot(bHol[date]) + ' → ' + fmtSlot(h));
    });
    Object.keys(bHol).sort().forEach(function (date) {
      if (!aHol[date]) lines.push((bHol[date].label || fmtDay(date)) + ' (' + fmtDay(date) + '): removed');
    });
    return lines;
  }
  function fmtDay(day) {
    return new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }

  /* ---------------- price list / menu ---------------- */
  var PRICE_ACTIONS = { add: 'Add', change: 'Change', remove: 'Remove' };
  var MAX_ROWS = 60;
  function validatePriceList(input) {
    input = input && typeof input === 'object' ? input : {};
    var errors = {}, rows = [];
    var section = text(input.section, 120);
    if (tooLong(section, 120)) errors.section = tooLong(section, 120);
    var list = Array.isArray(input.rows) ? input.rows : [];
    if (!list.length) errors.rows = 'Add at least one item.';
    if (list.length > MAX_ROWS) errors.rows = 'Up to ' + MAX_ROWS + ' items per request — send the rest as a second one.';
    list.slice(0, MAX_ROWS).forEach(function (r, i) {
      r = r && typeof r === 'object' ? r : {};
      var key = 'rows.' + i;
      var action = PRICE_ACTIONS[r.action] ? r.action : '';
      var row = { action: action, item: text(r.item, 120), old_price: text(r.old_price, 30), price: text(r.price, 30), description: text(r.description, 300) };
      if (!action) errors[key] = 'Choose add, change or remove.';
      else if (!row.item) errors[key] = 'Add the item name.';
      else if (row.item.length > 120 || row.old_price.length > 30 || row.price.length > 30 || row.description.length > 300) errors[key] = 'One of these boxes is too long.';
      else if (action !== 'remove' && !row.price && !row.description) errors[key] = 'Add the new price or description.';
      if (action === 'remove') { row.price = ''; row.description = ''; }
      rows.push(row);
    });
    var notes = text(input.notes, 1000);
    if (tooLong(notes, 1000)) errors.notes = tooLong(notes, 1000);
    return { ok: !Object.keys(errors).length, errors: errors, clean: { section: section, rows: rows, notes: notes } };
  }
  function priceLine(r) {
    if (r.action === 'remove') return 'Remove: ' + r.item + (r.old_price ? ' (was ' + r.old_price + ')' : '');
    if (r.action === 'add') return 'Add: ' + r.item + (r.price ? ' — ' + r.price : '') + (r.description ? '. ' + r.description : '');
    return 'Change: ' + r.item + (r.price ? ' — ' + (r.old_price ? r.old_price + ' → ' : '') + r.price : '') + (r.description ? '. ' + r.description : '');
  }

  /* ---------------- specials ---------------- */
  function validateSpecial(input, today) {
    input = input && typeof input === 'object' ? input : {};
    var errors = {};
    var clean = { special_title: text(input.special_title, 120), special_text: text(input.special_text, 1500), start: text(input.start, 10), end: text(input.end, 10) };
    if (!clean.special_title) errors.special_title = 'Please add a name for the special.';
    else if (tooLong(clean.special_title, 120)) errors.special_title = tooLong(clean.special_title, 120);
    if (!clean.special_text) errors.special_text = 'Please add what the special is.';
    else if (tooLong(clean.special_text, 1500)) errors.special_text = tooLong(clean.special_text, 1500);
    if (!isDate(clean.start)) errors.start = 'Pick the day it starts.';
    if (!isDate(clean.end)) errors.end = 'Pick the day it ends.';
    if (!errors.start && !errors.end) {
      if (clean.end < clean.start) errors.end = 'The end date is before the start date.';
      else if (today && daysBetween(today, clean.end) < -1) errors.end = 'That special has already ended — pick dates from today on.';
      else if (daysBetween(clean.start, clean.end) > 366) errors.end = 'Keep a special to a year or less.';
    }
    return { ok: !Object.keys(errors).length, errors: errors, clean: clean };
  }
  // live: published (Done) and running today. scheduled: published and starting later.
  // waiting: not published yet. ended: past its end date.
  function specialState(req, today) {
    var d = (req && req.details) || {};
    if (!isDate(d.start) || !isDate(d.end)) return 'waiting';
    if (d.end < today) return 'ended';
    if (req.status !== 'done') return 'waiting';
    return d.start <= today ? 'live' : 'scheduled';
  }
  function specialsCalendar(requests, today) {
    var out = { live: [], upcoming: [], past: [] };
    (requests || []).filter(function (r) { return r.type === 'special'; }).forEach(function (r) {
      var s = specialState(r, today), item = { req: r, state: s };
      if (s === 'live') out.live.push(item);
      else if (s === 'ended') out.past.push(item);
      else out.upcoming.push(item);
    });
    var by = function (k, dir) { return function (a, b) { var x = a.req.details[k], y = b.req.details[k]; return (x < y ? -1 : x > y ? 1 : 0) * dir; }; };
    out.live.sort(by('end', 1)); out.upcoming.sort(by('start', 1)); out.past.sort(by('end', -1));
    return out;
  }
  // Specials scheduled this calendar quarter (used later by the business checklist).
  function quarterOf(day) { return day.slice(0, 4) + '-Q' + (Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1); }

  /* ---------------- photo drop ---------------- */
  var PLACEMENTS = ['Wherever fits best', 'Home page', 'Gallery', 'Menu or products', 'About', 'Services', 'Team'];
  var MAX_PHOTOS = 20;
  var IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|heif)$/i;
  function validatePhotoDrop(input, attachments) {
    input = input && typeof input === 'object' ? input : {};
    var errors = {}, photos = [];
    var list = Array.isArray(input.photos) ? input.photos : [];
    var paths = Array.isArray(attachments) ? attachments : [];
    if (!list.length) errors.photos = 'Add at least one photo.';
    if (list.length > MAX_PHOTOS) errors.photos = 'Up to ' + MAX_PHOTOS + ' photos at a time.';
    if (list.length !== paths.length) errors.photos = errors.photos || 'Some photos didn\'t upload. Please add them again.';
    list.slice(0, MAX_PHOTOS).forEach(function (p, i) {
      p = p && typeof p === 'object' ? p : {};
      var key = 'photos.' + i;
      var row = { path: typeof p.path === 'string' ? p.path : '', caption: text(p.caption, 200), placement: PLACEMENTS.indexOf(p.placement) !== -1 ? p.placement : '' };
      if (paths.indexOf(row.path) === -1) errors[key] = 'This photo didn\'t upload. Please add it again.';
      else if (!IMAGE_EXT.test(row.path)) errors[key] = 'Photo drop takes photos only (JPG, PNG, WebP, GIF or HEIC).';
      else if (row.caption.length > 200) errors[key] = 'Keep the caption under 200 characters.';
      else if (!row.placement) errors[key] = 'Pick where this photo should go.';
      photos.push(row);
    });
    var notes = text(input.notes, 1000);
    if (tooLong(notes, 1000)) errors.notes = tooLong(notes, 1000);
    return { ok: !Object.keys(errors).length, errors: errors, clean: { photos: photos, notes: notes } };
  }

  /* ---------------- the four editor request types ---------------- */
  var EDITORS = {
    hours_update: { label: 'Update my hours', maxFiles: 0,
      validate: function (d, ctx) { return validateHours(d, ctx.today); },
      title: function (c) { return 'Hours update' + (c.effective ? ' from ' + fmtDay(c.effective) : ''); } },
    price_list: { label: 'Price list or menu', maxFiles: 3,
      validate: function (d) { return validatePriceList(d); },
      title: function (c) { return 'Price list: ' + (c.section || (c.rows.length + ' item' + (c.rows.length === 1 ? '' : 's'))); } },
    special: { label: 'Post a special', maxFiles: 1,
      validate: function (d, ctx) { return validateSpecial(d, ctx.today); },
      title: function (c) { return 'Special: ' + c.special_title; } },
    photo_drop: { label: 'Drop new photos', maxFiles: MAX_PHOTOS, imagesOnly: true,
      validate: function (d, ctx) { return validatePhotoDrop(d, ctx.attachments); },
      title: function (c) { return 'Photo drop: ' + c.photos.length + ' photo' + (c.photos.length === 1 ? '' : 's'); } }
  };
  function validateEditor(type, input, ctx) {
    var spec = EDITORS[type];
    if (!spec) return { ok: false, errors: { type: 'Pick a request type to continue.' } };
    var r = spec.validate(input || {}, ctx || {});
    if (!r.ok) return { ok: false, errors: r.errors };
    return { ok: true, clean: r.clean, title: spec.title(r.clean).slice(0, 200), label: spec.label };
  }

  // Readable sections for any request's details, for the client's detail view and the admin list.
  // Returns [{ heading, lines: [text] }]; callers escape when rendering.
  function describe(type, details) {
    var d = details || {};
    if (type === 'hours_update') {
      var changes = Array.isArray(d.changes) && d.changes.length ? d.changes : hoursDiff(d.before || null, d);
      var week = DAYS.map(function (k) { return DAY_NAMES[k] + ': ' + fmtSlot((d.regular || {})[k]); });
      var out = [{ heading: 'What changes', lines: changes.length ? changes : ['No changes from the hours we have on file.'] },
        { heading: 'Regular hours after this', lines: week }];
      if ((d.holidays || []).length) out.push({ heading: 'Special dates', lines: d.holidays.map(function (h) { return (h.label ? h.label + ' — ' : '') + fmtDay(h.date) + ': ' + fmtSlot(h); }) });
      if (d.effective) out.push({ heading: 'Starting', lines: [fmtDay(d.effective)] });
      if (d.notes) out.push({ heading: 'Notes', lines: [d.notes] });
      return out;
    }
    if (type === 'price_list') {
      var o = [{ heading: d.section ? 'Changes to ' + d.section : 'Changes', lines: (d.rows || []).map(priceLine) }];
      if (d.notes) o.push({ heading: 'Notes', lines: [d.notes] });
      return o;
    }
    if (type === 'special') {
      return [{ heading: d.special_title || 'Special', lines: [d.special_text || ''] },
        { heading: 'Runs', lines: [isDate(d.start) && isDate(d.end) ? fmtDay(d.start) + ' to ' + fmtDay(d.end) : ''] }];
    }
    if (type === 'photo_drop') {
      var p = [{ heading: 'Photos', lines: (d.photos || []).map(function (x, i) { return 'Photo ' + (i + 1) + ' → ' + x.placement + (x.caption ? ': ' + x.caption : ''); }) }];
      if (d.notes) p.push({ heading: 'Notes', lines: [d.notes] });
      return p;
    }
    return [{ heading: 'Details', lines: Object.keys(d).filter(function (k) { return typeof d[k] === 'string' && d[k]; }).map(function (k) { return k.replace(/_/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); }) + ': ' + d[k]; }) }];
  }

  /* ---------------- files + messages helpers ---------------- */
  var FOLDERS = { photos: 'Photos', documents: 'Documents', deliverables: 'From Sunstead' };
  function folderFor(name, mime) {
    return /^image\//.test(mime || '') || IMAGE_EXT.test(name || '') ? 'photos' : 'documents';
  }
  function fileName(path) {
    var base = String(path || '').split('/').pop() || 'file';
    return base.replace(/^\d{10,}-\d+-/, '') || base; // uploads are stored as <time>-<n>-<name>
  }
  // Email the other side about a new message unless the sender already wrote in the last
  // `minutes` (one email per burst of chat, not one per line).
  function shouldNotify(previousFromSameSenderAt, now, minutes) {
    if (!previousFromSameSenderAt) return true;
    return (new Date(now).getTime() - new Date(previousFromSameSenderAt).getTime()) > (minutes || 10) * 60000;
  }

  // Fields copied when a past request is sent again (never attachments, dates or status).
  function resendDetails(type, details) {
    var d = JSON.parse(JSON.stringify(details || {}));
    delete d.before; delete d.changes;
    if (type === 'special') { d.start = ''; d.end = ''; }
    if (type === 'hours_update') { d.effective = ''; }
    if (type === 'photo_drop') return null; // photos must be uploaded again
    return d;
  }

  return {
    STATUSES: STATUSES, STATUS_LABELS: STATUS_LABELS, statusLabel: statusLabel, timeline: timeline, clientActions: clientActions,
    DAYS: DAYS, DAY_NAMES: DAY_NAMES, fmtTime: fmtTime, fmtSlot: fmtSlot, fmtDay: fmtDay, validateHours: validateHours, hoursDiff: hoursDiff,
    PRICE_ACTIONS: PRICE_ACTIONS, validatePriceList: validatePriceList, priceLine: priceLine,
    validateSpecial: validateSpecial, specialState: specialState, specialsCalendar: specialsCalendar, quarterOf: quarterOf,
    PLACEMENTS: PLACEMENTS, MAX_PHOTOS: MAX_PHOTOS, IMAGE_EXT: IMAGE_EXT, validatePhotoDrop: validatePhotoDrop,
    EDITORS: EDITORS, validateEditor: validateEditor, describe: describe,
    FOLDERS: FOLDERS, folderFor: folderFor, fileName: fileName, shouldNotify: shouldNotify, resendDetails: resendDetails,
    isDate: isDate, addDays: addDays, daysBetween: daysBetween
  };
});
