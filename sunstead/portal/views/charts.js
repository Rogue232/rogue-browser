/* Hand-rolled SVG charts for the Analytics view (no library). Every label is escaped.
   Each chart is keyboard-reachable and carries a text summary for screen readers.
   Exposes window.SSCharts. Loaded only when the Analytics view first opens. */
(function () {
  'use strict';
  var esc = window.SS.esc, D = window.SSDash;
  var W = 800;

  function fmt(n) { return Number(n || 0).toLocaleString('en-US'); }
  function shortDay(iso) {
    var d = new Date(iso + 'T12:00:00Z');
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  function fullDay(iso) {
    var d = new Date(iso + 'T12:00:00Z');
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  // Shared frame: the SVG draws only the plot area and stretches to fill it; every label is
  // HTML text placed by percentage, so it stays readable at phone width.
  var H = 200, PAD_T = 8;
  function pct(n) { return (Math.round(n * 1000) / 1000) + '%'; }
  function yAxis(max, yOf) {
    var widest = fmt(max).length;
    return '<div class="ch-y" aria-hidden="true" style="width:' + (widest + 0.5) + 'ch">' + [1, 0.5, 0].map(function (f) {
      return '<span style="top:' + pct((yOf(max * f) / H) * 100) + '">' + fmt(Math.round(max * f)) + '</span>';
    }).join('') + '</div>';
  }
  function gridLines(max, yOf) {
    return [0, 0.5, 1].map(function (f) { var yy = yOf(max * f).toFixed(1); return '<line class="ch-grid" x1="0" x2="' + W + '" y1="' + yy + '" y2="' + yy + '"/>'; }).join('');
  }
  // Up to 7 date labels; every other one is dropped on narrow screens (class "minor").
  function xAxis(days, xPct) {
    var n = days.length, step = Math.max(1, Math.ceil((n - 1) / 6)), out = [], k = 0;
    for (var i = 0; i < n; i += step) out.push(i);
    // The last day always gets a label; drop the one before it if the two would sit too close.
    if (out[out.length - 1] !== n - 1) { if (out.length > 1 && n - 1 - out[out.length - 1] < step) out.pop(); out.push(n - 1); }
    return '<div class="ch-x" aria-hidden="true">' + out.map(function (i, j) {
      var cls = j === 0 ? 'first' : j === out.length - 1 ? 'last' : (k++ % 2 === 0 ? 'minor' : '');
      return '<span class="' + cls + '" style="left:' + pct(xPct(i)) + '">' + esc(shortDay(days[i])) + '</span>';
    }).join('') + '</div>';
  }

  // Area chart with an optional dashed previous-period line, crosshair tooltip (mouse, touch, keyboard).
  function area(opts) {
    var vals = opts.values, prev = opts.previous || null, days = opts.days, n = vals.length;
    var max = D.niceMax(Math.max.apply(null, vals.concat(prev || []).concat([0])));
    var ih = H - PAD_T;
    var x = function (i) { return n <= 1 ? W / 2 : (i * W) / (n - 1); };
    var y = function (v) { return PAD_T + ih - (max ? v / max : 0) * ih; };
    var path = function (arr) { return arr.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join(' '); };
    var line = path(vals);
    var fill = line + ' L' + x(n - 1).toFixed(1) + ' ' + H + ' L' + x(0).toFixed(1) + ' ' + H + ' Z';
    var total = vals.reduce(function (a, b) { return a + b; }, 0);
    var summary = esc(opts.label) + ': ' + fmt(total) + ' over ' + n + ' days' + (prev ? ', compared with ' + fmt(prev.reduce(function (a, b) { return a + b; }, 0)) + ' in the previous period' : '') + '.';
    var html = '<div class="chart area-chart" tabindex="0" role="group" aria-label="' + summary + ' Use the left and right arrow keys to read each day.">' +
      '<div class="ch-frame">' + yAxis(max, y) +
      '<div class="ch-plot"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' + gridLines(max, y) +
      '<path class="area-fill" d="' + fill + '"/>' + (prev ? '<path class="prev-line" d="' + path(prev) + '"/>' : '') + '<path class="area-line" d="' + line + '"/>' +
      '<line class="cross" x1="0" x2="0" y1="0" y2="' + H + '"/></svg>' +
      '<span class="cross-dot" aria-hidden="true"></span><div class="chart-tip" role="status"></div></div>' +
      xAxis(days, function (i) { return (x(i) / W) * 100; }) + '</div></div>';
    function attach(root) {
      var box = root.querySelector('.area-chart'); if (!box) return;
      var plot = box.querySelector('.ch-plot'), cross = box.querySelector('.cross'), dot = box.querySelector('.cross-dot'), tip = box.querySelector('.chart-tip');
      var cur = -1;
      function place(i) {
        if (i < 0 || i >= n) return;
        cur = i;
        var xx = x(i);
        cross.setAttribute('x1', xx); cross.setAttribute('x2', xx);
        dot.style.left = pct((xx / W) * 100); dot.style.top = pct((y(vals[i]) / H) * 100);
        tip.innerHTML = '<b>' + esc(fullDay(days[i])) + '</b><span>' + fmt(vals[i]) + ' ' + esc(opts.unit || '') + '</span>' + (prev ? '<span class="muted">Previous period: ' + fmt(prev[i]) + '</span>' : '');
        box.classList.add('is-active');
        var w = plot.clientWidth, left = (xx / W) * w;
        tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth, left - tip.offsetWidth / 2)) + 'px';
      }
      function hide() { cur = -1; box.classList.remove('is-active'); tip.textContent = ''; }
      function at(e) {
        var rect = plot.getBoundingClientRect();
        place(Math.round(((e.clientX - rect.left) / rect.width) * (n - 1)));
      }
      // Mouse: follow the pointer. Touch: a tap or sideways drag picks a day; the tip stays until the next tap.
      plot.addEventListener('pointermove', at);
      plot.addEventListener('pointerdown', at);
      plot.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hide(); });
      box.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight') { e.preventDefault(); place(cur < 0 ? n - 1 : Math.min(n - 1, cur + 1)); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); place(cur < 0 ? n - 1 : Math.max(0, cur - 1)); }
        else if (e.key === 'Escape') hide();
      });
      box.addEventListener('blur', hide);
    }
    return { html: html, attach: attach };
  }

  // Daily bars; each bar has a native tooltip and the chart has a text summary.
  function bars(opts) {
    var vals = opts.values, days = opts.days, n = vals.length;
    var max = D.niceMax(Math.max.apply(null, vals.concat([0])));
    var ih = H - PAD_T, bw = W / Math.max(n, 1), gap = Math.min(6, bw * 0.25);
    var y = function (v) { return PAD_T + ih - (max ? v / max : 0) * ih; };
    var body = vals.map(function (v, i) {
      var h = H - y(v);
      return '<rect class="vbar" x="' + (i * bw + gap / 2).toFixed(1) + '" y="' + y(v).toFixed(1) + '" width="' + Math.max(1, bw - gap).toFixed(1) + '" height="' + h.toFixed(1) + '"><title>' + esc(fullDay(days[i])) + ': ' + fmt(v) + ' ' + esc(opts.unit || '') + '</title></rect>';
    }).join('');
    var best = vals.indexOf(Math.max.apply(null, vals.concat([0])));
    var summary = esc(opts.label) + '. Busiest day: ' + (vals[best] ? esc(fullDay(days[best])) + ' with ' + fmt(vals[best]) : 'none yet') + '.';
    return '<div class="chart bar-chart" role="img" aria-label="' + summary + '"><div class="ch-frame">' + yAxis(max, y) +
      '<div class="ch-plot"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' + gridLines(max, y) + body + '</svg></div>' +
      xAxis(days, function (i) { return ((i + 0.5) * bw / W) * 100; }) + '</div></div>';
  }

  // Ring chart with a legend that carries the numbers.
  function donut(items, label) {
    var shares = items.map(function (i) { return i.share; });
    var arcs = D.donutArcs(shares, 46, 30, 50, 50);
    var total = items.reduce(function (s, i) { return s + i.value; }, 0);
    var svg = '<svg viewBox="0 0 100 100" class="donut-svg" aria-hidden="true">' + (total ? arcs.map(function (p, i) { return p ? '<path class="seg seg-' + i + '" d="' + p + '"/>' : ''; }).join('') : '<circle cx="50" cy="50" r="38" class="seg-empty"/>') + '</svg>';
    var legend = '<ul class="legend">' + items.map(function (it, i) {
      return '<li><span class="key seg-' + i + '" aria-hidden="true"></span><span>' + esc(it.label) + '</span><b>' + fmt(it.value) + '</b><span class="muted">' + Math.round(it.share * 100) + '%</span></li>';
    }).join('') + '</ul>';
    return '<div class="donut" role="group" aria-label="' + esc(label) + '">' + svg + legend + '</div>';
  }

  // Single stacked bar (e.g. phone / tablet / computer) with a legend.
  function stack(items, label) {
    var total = items.reduce(function (s, i) { return s + i.value; }, 0);
    var bar = '<div class="stack" aria-hidden="true">' + (total ? items.map(function (it, i) { return it.value ? '<span class="seg-' + i + '" style="width:' + (it.share * 100).toFixed(2) + '%"></span>' : ''; }).join('') : '<span class="stack-empty" style="width:100%"></span>') + '</div>';
    var legend = '<ul class="legend inline">' + items.map(function (it, i) {
      return '<li><span class="key seg-' + i + '" aria-hidden="true"></span><span>' + esc(it.label) + '</span><b>' + Math.round(it.share * 100) + '%</b></li>';
    }).join('') + '</ul>';
    return '<div role="group" aria-label="' + esc(label) + '">' + bar + legend + '</div>';
  }

  // Busiest days and times: 7 rows × 24 hours, darker = busier.
  function heat(grid) {
    var max = 0;
    grid.forEach(function (r) { r.forEach(function (v) { if (v > max) max = v; }); });
    var names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var bestD = 0, bestH = 0;
    grid.forEach(function (r, d) { r.forEach(function (v, h) { if (v > grid[bestD][bestH]) { bestD = d; bestH = h; } }); });
    var hourName = function (h) { return (h % 12 || 12) + (h < 12 ? 'am' : 'pm'); };
    var rows = [1, 2, 3, 4, 5, 6, 0].map(function (d) {
      return '<div class="heat-row"><span class="heat-day">' + names[d] + '</span>' + grid[d].map(function (v, h) {
        var a = max ? Math.max(0.06, v / max) : 0.06;
        return '<span class="heat-cell" style="--a:' + a.toFixed(3) + '" title="' + names[d] + ' ' + hourName(h) + ': ' + fmt(v) + ' page views"></span>';
      }).join('') + '</div>';
    }).join('');
    var scale = '<div class="heat-row heat-scale" aria-hidden="true"><span class="heat-day"></span>' + [0, 6, 12, 18].map(function (h) { return '<span style="grid-column:span 6">' + hourName(h) + '</span>'; }).join('') + '</div>';
    var plural = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
    var summary = max ? 'Busiest time: ' + plural[bestD] + ' around ' + hourName(bestH) + '.' : 'No visits recorded yet.';
    return '<div class="heat" role="img" aria-label="' + summary + '">' + rows + scale + '</div><p class="small muted" style="margin-top:0.5rem">' + summary + '</p>';
  }

  function funnel(steps) {
    return '<ol class="funnel">' + steps.map(function (s) {
      return '<li><div class="funnel-head"><span>' + esc(s.label) + '</span><b>' + fmt(s.value) + '</b></div><div class="funnel-bar"><span style="width:' + Math.max(s.value ? 2 : 0, s.pct) + '%"></span></div><span class="small muted">' + s.pct + '% of visitors</span></li>';
    }).join('') + '</ol>';
  }

  window.SSCharts = { area: area, bars: bars, donut: donut, stack: stack, heat: heat, funnel: funnel, fmt: fmt };
})();
