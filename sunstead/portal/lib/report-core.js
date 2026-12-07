/* The monthly report's shape, shared by the portal page, the PDF (netlify/lib/report-pdf.js) and the
   report email, so all three say exactly the same thing from the same stored numbers.

   Rules (ORCHESTRA section 7, CLAUDE.md "Lead counting"):
   - Leads lead. Form leads and phone leads (Front Desk calls tagged "New lead") are shown separately and
     never added together.
   - Only real requests count: tests, spam and duplicates are left out.
   - A zero is shown as 0. A number that couldn't be read says "Not available" and why; nothing is estimated.
   - There are no revenue figures anywhere: Sunstead doesn't track a client's revenue.
   Runs in the browser (window.SSReportCore) and in Node (require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SSReportCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NOT_CONNECTED = 'Google access not connected yet';
  var NOT_PULLED = 'Not available yet';

  function n(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function fmt(v) { return n(v) == null ? null : n(v).toLocaleString('en-US'); }
  function monthLabel(month) {
    if (!month) return '';
    return new Date(String(month).slice(0, 7) + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  function prevLabel(month) {
    var y = Number(String(month).slice(0, 4)), m = Number(String(month).slice(5, 7)) - 2;
    return new Date(Date.UTC(y, m, 15)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  }
  function vs(prev, month) { return n(prev) == null ? '' : prevLabel(month) + ': ' + fmt(prev); }

  // A Google number: its value, or why there isn't one.
  function gval(g, key, which) {
    if (!g || !g.connected || !g.connected[which]) return { missing: true, text: NOT_CONNECTED };
    var v = n(g[key]);
    return v == null ? { missing: true, text: NOT_PULLED } : { missing: false, text: fmt(v), value: v };
  }
  function ratingText(g) {
    if (!g || !g.connected || !g.connected.gbp) return { missing: true, text: NOT_CONNECTED };
    if (n(g.reviewsTotal) == null) return { missing: true, text: NOT_PULLED };
    return { missing: false, text: fmt(g.reviewsTotal) + (n(g.rating) != null ? ' · ' + g.rating.toFixed(1) + ' stars' : '') };
  }

  // Is this a zero-lead month (form leads and, on Front Desk, phone leads both zero)?
  function isZero(data) {
    if (!data || !data.leads) return false;
    var form = n(data.leads.real) || 0, phone = data.phoneLeads ? (n(data.phoneLeads.count) || 0) : 0;
    return form === 0 && phone === 0;
  }

  // data: value_reports.data. Returns { business, monthLabel, planName, tiles, sections, note, noteTitle, footnote, sample }.
  function view(data, opts) {
    opts = opts || {};
    data = data || {};
    var month = data.month, g = data.google || null, tiles = [], sections = [];
    var L = data.leads || { real: 0 };

    tiles.push({ key: 'leads', label: 'Leads', value: fmt(n(L.real) || 0), note: vs(L.prev, month) });
    if (data.phoneLeads) tiles.push({ key: 'phone', label: 'Phone leads', value: fmt(n(data.phoneLeads.count) || 0), note: vs(data.phoneLeads.prev, month) });
    var vis = gval(g, 'visitors', 'ga4');
    tiles.push({ key: 'visitors', label: 'Visitors', value: vis.missing ? '–' : vis.text, missing: vis.missing, note: vis.missing ? vis.text : vs(g && g.visitorsPrev, month) });
    var gc = gval(g, 'gbpCalls', 'gbp');
    tiles.push({ key: 'gcalls', label: 'Calls from Google', value: gc.missing ? '–' : gc.text, missing: gc.missing, note: gc.missing ? gc.text : vs(g && g.gbpCallsPrev, month) });

    var leadRows = [['Leads from your website form', fmt(n(L.real) || 0)]];
    if (n(L.prev) != null) leadRows.push(['Last month (' + prevLabel(month) + ')', fmt(L.prev)]);
    (L.byService || []).slice(0, 5).forEach(function (s) { leadRows.push(['  ' + s[0], fmt(s[1])]); });
    sections.push({ key: 'leads', title: 'Leads', rows: leadRows,
      note: 'Only real requests count. Tests, spam and repeat sends from the same person within 24 hours are left out.' });

    if (data.calls) {
      sections.push({ key: 'calls', title: 'Calls your Front Desk line answered', rows: [
        ['Calls answered', fmt(n(data.calls.answered) || 0)],
        ['Phone leads (calls tagged New lead)', fmt(n(data.phoneLeads && data.phoneLeads.count) || 0)],
        ['Last month: calls answered', n(data.calls.prev) == null ? '–' : fmt(data.calls.prev)]
      ], note: 'Phone leads are counted on their own and never added to form leads.' });
    }

    if (data.followups) {
      var f = data.followups;
      sections.push({ key: 'followups', title: 'Follow-up', rows: [
        ['Instant replies sent', fmt(n(f.instant) || 0)],
        ['Follow-ups sent (day 2 and day 7)', fmt(n(f.followups) || 0)],
        ['Review requests sent', fmt(n(f.reviews) || 0)],
        ['Jobs you marked won', fmt(n(f.won) || 0)],
        ['Jobs you marked lost', fmt(n(f.lost) || 0)]
      ] });
    }

    var gRows = [];
    var push = function (label, r) { gRows.push([label, r.text, null]); };
    push('Visitors to your website', vis);
    push('Calls from your Business Profile', gc);
    push('Direction requests', gval(g, 'directions', 'gbp'));
    push('Times your profile was shown on Google', gval(g, 'searches', 'gbp'));
    push('Reviews', ratingText(g));
    push('New reviews this month', gval(g, 'newReviews', 'gbp'));
    sections.push({ key: 'google', title: 'Your business on Google', rows: gRows });

    var w = data.work || {};
    var workRows = [
      ['Small updates made live', fmt(n(w.updates) || 0)],
      ['Fixes made live', fmt(n(w.fixes) || 0)],
      ['Automatic site checks run', fmt(n(w.checks) || 0)]
    ];
    if (n(w.checks)) workRows.push(['Checks where your site answered', fmt(n(w.checksOk) || 0) + ' of ' + fmt(w.checks)]);
    sections.push({ key: 'work', title: 'What Sunstead did this month', rows: workRows });

    var zero = isZero(data);
    return {
      business: data.business || '', month: month, monthLabel: monthLabel(month), planName: data.planName || '',
      tiles: tiles, sections: sections, zero: zero,
      note: data.note || null,
      noteTitle: zero ? 'No leads this month: what we\'re changing' : 'A note from Sunstead',
      footnote: 'Leads are form requests from your website; phone leads are Front Desk calls tagged New lead. They are counted separately. Numbers from Google come from your Google Analytics and Business Profile; where Google access isn\'t connected yet, the report says so instead of guessing.',
      sample: !!(data.sample || opts.sample)
    };
  }

  // Short lines for the report email, leads first.
  function emailLines(data) {
    var v = view(data), lines = [];
    v.tiles.forEach(function (t) { lines.push(t.label + ': ' + (t.missing ? t.note : t.value + (t.note ? ' (' + t.note + ')' : ''))); });
    if (v.zero && v.note) lines.push('', 'What we\'re changing: ' + v.note);
    return lines;
  }

  return { view: view, emailLines: emailLines, isZero: isZero, monthLabel: monthLabel, NOT_CONNECTED: NOT_CONNECTED, NOT_PULLED: NOT_PULLED };
});
