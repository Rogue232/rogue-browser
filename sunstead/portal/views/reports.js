/* Monthly reports: one per month, made on the 1st from the stored numbers and emailed too. The page
   and the PDF are drawn from the same view (portal/lib/report-core.js): leads first, form leads and
   phone leads separate, then visitors, calls, reviews, follow-up (where the plan has it) and what Sunstead
   did. There are no revenue figures: Sunstead doesn't track a client's revenue. */
(function () {
  'use strict';
  var SS = window.SS, C = window.SSC, esc = SS.esc;

  function fileName(v) {
    var slug = String(v.business || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'report';
    return slug + '-' + String(v.month || '').slice(0, 7) + '.pdf';
  }

  function sheet(v, report) {
    var tiles = v.tiles.map(function (t) {
      return '<div class="sh-tile' + (t.missing ? ' is-missing' : '') + (t.key === 'leads' || t.key === 'phone' ? ' is-lead' : '') + '"><span class="sh-label">' + esc(t.label) + '</span><b class="sh-value">' + esc(t.value) + '</b><span class="sh-note">' + esc(t.note || '') + '</span></div>';
    }).join('');
    var sections = v.sections.map(function (s) {
      return '<section class="sh-sec"><h3>' + esc(s.title) + '</h3><table class="sh-table"><tbody>' + s.rows.map(function (r) {
        var sub = /^\s{2}/.test(r[0]);
        return '<tr' + (sub ? ' class="sub"' : '') + '><th scope="row">' + esc(r[0].trim()) + '</th><td>' + esc(r[1]) + '</td></tr>';
      }).join('') + '</tbody></table>' + (s.note ? '<p class="sh-secnote">' + esc(s.note) + '</p>' : '') + '</section>';
    }).join('');
    return '<article class="sheet" aria-labelledby="sheetTitle">' +
      '<header class="sh-head"><div><p class="sh-biz">' + esc(v.business) + (v.planName ? ' · ' + esc(v.planName) : '') + '</p><h2 id="sheetTitle">' + esc(v.monthLabel) + ' report</h2></div>' +
        '<p class="sh-made">Made ' + esc(C.day(report.generated_at)) + '</p></header>' +
      (v.sample ? '<p class="sh-sample">Sample report with made-up numbers. Not a real client.</p>' : '') +
      '<div class="sh-tiles" style="--n:' + v.tiles.length + '">' + tiles + '</div>' +
      (v.note ? '<section class="sh-noteblock' + (v.zero ? ' is-zero' : '') + '"><h3>' + esc(v.noteTitle) + '</h3><p>' + esc(v.note) + '</p></section>' : '') +
      '<div class="sh-secs">' + sections + '</div>' +
      '<p class="sh-foot">' + esc(v.footnote) + '</p>' +
      '<p class="sh-credit">Sunstead Studio · sunsteadstudio.com</p></article>';
  }

  function routeId() { var m = (location.hash || '').match(/^#\/reports\/([0-9a-f-]{8,})/i); return m ? m[1] : null; }

  async function showOne(el, id) {
    el.innerHTML = '<a class="back-link" href="#/reports">' + C.icon('back') + 'All reports</a>' + C.skeleton(6);
    try {
      var d = await C.data('report', { id: id });
      var v = d.view;
      window.SSShell.setSub(v.monthLabel);
      el.innerHTML = '<div class="sheet-bar"><a class="back-link" href="#/reports">' + C.icon('back') + 'All reports</a>' +
        '<button type="button" class="btn btn-sm" data-pdf="' + esc(d.report.id) + '" data-name="' + esc(fileName(v)) + '">' + C.icon('down') + 'Download PDF</button></div>' + sheet(v, d.report);
    } catch (e) {
      el.innerHTML = '<a class="back-link" href="#/reports">' + C.icon('back') + 'All reports</a>' + C.failed(e, 'reports');
    }
  }

  async function showList(el) {
    var top = C.head({ title: 'Monthly reports', sub: 'A report for every month, made on the 1st and emailed to you. Open one here or save it as a PDF.' });
    el.innerHTML = top + C.skeleton(4);
    try {
      var d = await C.data('reports');
      var list = d.reports || [];
      var ent = C.state.ent;
      el.innerHTML = top + (list.length ? C.panel({ id: 'repList', body: '<ul class="items reports-list">' + list.map(function (r) {
        var bits = [(r.leads == null ? '–' : r.leads) + ' ' + C.plural(r.leads || 0, 'lead')];
        if (ent.phoneLeads && r.phoneLeads != null) bits.push(r.phoneLeads + ' ' + C.plural(r.phoneLeads, 'phone lead'));
        return '<li class="item"><a class="item-main" href="#/reports/' + esc(r.id) + '"><b>' + esc(C.monthName(r.month)) + '</b><span class="item-meta">' + esc(bits.join(' · ')) + (r.emailed_at ? ' · emailed ' + esc(C.day(r.emailed_at)) : '') + '</span></a>' +
          '<span class="item-side"><a class="btn btn-ghost btn-sm" href="#/reports/' + esc(r.id) + '" aria-label="Read the ' + esc(C.monthName(r.month)) + ' report">Read</a><button type="button" class="btn btn-ghost btn-sm" data-pdf="' + esc(r.id) + '" data-name="report-' + esc(String(r.month).slice(0, 7)) + '.pdf" aria-label="Download the ' + esc(C.monthName(r.month)) + ' report as a PDF">' + C.icon('down') + '<span>PDF</span></button></span></li>';
      }).join('') + '</ul>' }) : C.empty('Your first report is on its way', 'It arrives on the 1st of next month, by email and here. It counts your leads, your visitors and calls from Google, your reviews, and what Sunstead did for your site that month.'));
    } catch (e) { el.innerHTML = top + C.failed(e, 'reports'); }
  }

  function show() {
    var el = C.root('reports'), id = routeId();
    if (id) return showOne(el, id);
    window.SSShell.setSub(null);
    return showList(el);
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-pdf]');
    if (b) C.downloadReport(b.getAttribute('data-pdf'), b.getAttribute('data-name'), b);
  });

  window.SSViews.reports = { show: show };
})();
