/* Dashboard maths: analytics aggregation, period comparison, sources, funnel, heat grid,
   sparklines, plan requests and rules-based insights. Pure functions only — they run in the
   browser (window.SSDash) and in the Node tests (require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SSDash = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var COUNT_FIELDS = ['pageviews', 'visitors', 'sessions', 'service_visitors', 'cta_visitors', 'cta_clicks'];
  var MAP_FIELDS = ['paths', 'path_ctas', 'referrers', 'devices', 'events'];
  var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  /* ---------------- dates (ISO YYYY-MM-DD, calendar arithmetic in UTC) ---------------- */
  function addDays(iso, n) {
    var d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function dayList(endIso, n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) out.push(addDays(endIso, -i));
    return out;
  }
  function weekdayOf(iso) { return new Date(iso + 'T00:00:00Z').getUTCDay(); }
  function todayIn(timeZone, now) {
    var d = now instanceof Date ? now : new Date(now == null ? Date.now() : now);
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }
  function isoDayOf(ts) { return String(ts || '').slice(0, 10); }

  /* ---------------- aggregation ---------------- */
  function indexRows(rows) {
    var m = {};
    (rows || []).forEach(function (r) { if (r && r.day) m[String(r.day).slice(0, 10)] = r; });
    return m;
  }
  function addInto(target, obj) {
    if (!obj || typeof obj !== 'object') return;
    Object.keys(obj).forEach(function (k) { target[k] = (target[k] || 0) + (Number(obj[k]) || 0); });
  }
  function emptyGrid() {
    var g = [];
    for (var d = 0; d < 7; d++) { g.push([]); for (var h = 0; h < 24; h++) g[d].push(0); }
    return g;
  }
  // Totals over a list of days. Missing days count as zero.
  function aggregate(rows, days) {
    var idx = indexRows(rows);
    var t = { days: days.length, activeDays: 0, hours: [], grid: emptyGrid() };
    COUNT_FIELDS.forEach(function (f) { t[f] = 0; });
    MAP_FIELDS.forEach(function (f) { t[f] = {}; });
    for (var h = 0; h < 24; h++) t.hours.push(0);
    days.forEach(function (day) {
      var r = idx[day];
      if (!r) return;
      if ((Number(r.pageviews) || 0) > 0) t.activeDays++;
      COUNT_FIELDS.forEach(function (f) { t[f] += Number(r[f]) || 0; });
      MAP_FIELDS.forEach(function (f) { addInto(t[f], r[f]); });
      var wd = weekdayOf(day);
      (Array.isArray(r.hours) ? r.hours : []).forEach(function (v, i) {
        if (i < 24) { t.hours[i] += Number(v) || 0; t.grid[wd][i] += Number(v) || 0; }
      });
    });
    t.conversion = t.visitors ? t.cta_visitors / t.visitors : 0;
    return t;
  }
  function series(rows, days, field) {
    var idx = indexRows(rows);
    return days.map(function (d) { return idx[d] ? Number(idx[d][field]) || 0 : 0; });
  }

  // Percent change, with honest edge cases: nothing → nothing is flat; nothing → something is "New".
  function delta(cur, prev) {
    cur = Number(cur) || 0; prev = Number(prev) || 0;
    if (prev === 0 && cur === 0) return { pct: 0, dir: 'flat', label: '0%' };
    if (prev === 0) return { pct: null, dir: 'up', label: 'New' };
    var pct = Math.round(((cur - prev) / prev) * 100);
    if (pct === 0) return { pct: 0, dir: 'flat', label: '0%' };
    return { pct: pct, dir: pct > 0 ? 'up' : 'down', label: (pct > 0 ? '▲ ' : '▼ ') + Math.abs(pct) + '%' };
  }

  // Current n days ending at endIso vs the n days before them.
  function compare(rows, n, endIso) {
    var days = dayList(endIso, n);
    var prevDays = dayList(addDays(endIso, -n), n);
    var cur = aggregate(rows, days), prev = aggregate(rows, prevDays);
    var deltas = {};
    COUNT_FIELDS.forEach(function (f) { deltas[f] = delta(cur[f], prev[f]); });
    deltas.conversion = delta(Math.round(cur.conversion * 1000), Math.round(prev.conversion * 1000));
    return { days: days, prevDays: prevDays, cur: cur, prev: prev, deltas: deltas };
  }

  // A path as people say it: '/' is the home page.
  function pageName(p) { return p === '/' ? 'home' : p; }
  function topN(obj, n) {
    return Object.keys(obj || {}).map(function (k) { return [k, Number(obj[k]) || 0]; })
      .filter(function (e) { return e[1] > 0; })
      .sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0); })
      .slice(0, n);
  }

  /* ---------------- traffic sources ---------------- */
  var SEARCH = /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com|yahoo\.com|ecosia\.org|baidu\.com|yandex\.[a-z]+|search\.brave\.com|startpage\.com)$/;
  var SOCIAL = /(^|\.)(facebook\.com|fb\.com|l\.facebook\.com|m\.facebook\.com|instagram\.com|l\.instagram\.com|t\.co|x\.com|twitter\.com|linkedin\.com|lnkd\.in|pinterest\.[a-z.]+|tiktok\.com|reddit\.com|youtube\.com|threads\.net|nextdoor\.com|yelp\.com)$/;
  function classifySource(host) {
    if (!host || host === '(direct)') return 'Direct';
    var h = String(host).toLowerCase();
    if (SEARCH.test(h)) return 'Search';
    if (SOCIAL.test(h)) return 'Social & reviews';
    return 'Other websites';
  }
  function sourceSplit(referrers) {
    var order = ['Search', 'Direct', 'Social & reviews', 'Other websites'];
    var totals = { 'Search': 0, 'Direct': 0, 'Social & reviews': 0, 'Other websites': 0 };
    Object.keys(referrers || {}).forEach(function (h) { totals[classifySource(h)] += Number(referrers[h]) || 0; });
    var sum = order.reduce(function (s, k) { return s + totals[k]; }, 0);
    return order.map(function (k) { return { label: k, value: totals[k], share: sum ? totals[k] / sum : 0 }; });
  }
  function deviceSplit(devices) {
    var order = ['mobile', 'tablet', 'desktop'];
    var labels = { mobile: 'Phone', tablet: 'Tablet', desktop: 'Computer' };
    var sum = order.reduce(function (s, k) { return s + (Number((devices || {})[k]) || 0); }, 0);
    return order.map(function (k) { var v = Number((devices || {})[k]) || 0; return { key: k, label: labels[k], value: v, share: sum ? v / sum : 0 }; });
  }

  /* ---------------- funnel ---------------- */
  function funnel(t) {
    var top = t.visitors || 0;
    var steps = [
      { label: 'Visited your site', value: top },
      { label: 'Viewed a service page', value: Math.min(t.service_visitors || 0, top) },
      { label: 'Clicked to call or get a quote', value: Math.min(t.cta_visitors || 0, top) }
    ];
    steps.forEach(function (s) { s.pct = top ? Math.round((s.value / top) * 100) : 0; });
    return steps;
  }

  /* ---------------- chart geometry ---------------- */
  function niceMax(v) {
    v = Number(v) || 0;
    if (v <= 4) return 4;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var m = v / p;
    var nice = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
    return nice * p;
  }
  // Points for a line over `values` in a w×h box with padding. Returns [{x,y,v}].
  function linePoints(values, w, h, pad, max) {
    pad = pad || 0;
    var n = values.length;
    var top = max != null ? max : Math.max.apply(null, values.concat([0]));
    var iw = w - pad * 2, ih = h - pad * 2;
    return values.map(function (v, i) {
      var x = pad + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
      var y = pad + ih - (top ? (Number(v) || 0) / top : 0) * ih;
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, v: Number(v) || 0 };
    });
  }
  function sparkPath(values, w, h, pad) {
    var pts = linePoints(values, w, h, pad == null ? 2 : pad);
    if (!pts.length) return '';
    return 'M' + pts.map(function (p) { return p.x + ' ' + p.y; }).join(' L');
  }
  function areaPath(values, w, h, pad, max) {
    var pts = linePoints(values, w, h, pad, max);
    if (!pts.length) return '';
    var base = h - (pad || 0);
    return 'M' + pts[0].x + ' ' + base + ' L' + pts.map(function (p) { return p.x + ' ' + p.y; }).join(' L') + ' L' + pts[pts.length - 1].x + ' ' + base + ' Z';
  }
  // Donut arcs for shares that sum to 1 (or 0). Returns SVG path strings for a ring.
  function donutArcs(shares, r, inner, cx, cy) {
    var a0 = -Math.PI / 2, out = [];
    shares.forEach(function (s) {
      if (!(s > 0)) { out.push(''); return; }
      var a1 = a0 + Math.min(s, 0.9999) * Math.PI * 2;
      var large = a1 - a0 > Math.PI ? 1 : 0;
      var p = function (rad, ang) { return (cx + rad * Math.cos(ang)).toFixed(2) + ' ' + (cy + rad * Math.sin(ang)).toFixed(2); };
      out.push('M' + p(r, a0) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + p(r, a1) + ' L' + p(inner, a1) + ' A' + inner + ' ' + inner + ' 0 ' + large + ' 0 ' + p(inner, a0) + ' Z');
      a0 = a1;
    });
    return out;
  }

  /* ---------------- plan requests ---------------- */
  // Nov 2026: plans are unlimited — one open request at a time. requestFlow is the live
  // measure (sent this period + currently open). roundsMeter/ALLOWANCE below are legacy,
  // kept only for older callers and tests.
  function requestFlow(profile, requests, now) {
    if (!profile || !profile.plan) return null;
    var nowD = now instanceof Date ? now : new Date(now == null ? Date.now() : now);
    var start, end;
    if (profile.next_billing_date) {
      end = new Date(String(profile.next_billing_date).slice(0, 10) + 'T00:00:00Z');
      start = new Date(end.getTime());
      start.setUTCMonth(start.getUTCMonth() - 1);
      if (start.getUTCDate() !== end.getUTCDate()) start.setUTCDate(0);
    }
    if (!start || nowD < start || nowD >= end) {
      start = new Date(Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth(), 1));
      end = new Date(Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth() + 1, 1));
    }
    var sent = 0, open = 0;
    (requests || []).forEach(function (q) {
      if (!q || q.type === 'fix_request') return;
      var t = new Date(q.created_at).getTime();
      if (t >= start.getTime() && t < end.getTime()) sent++;
      if (q.status !== 'done') open++;
    });
    return { sent: sent, open: open, start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
  }

  /* ---------------- plan rounds (legacy) ---------------- */
  var ALLOWANCE = { upkeep: 1, upkeep_large: 2, managed: 4 };
  // Rounds used = non-fix requests sent in the current billing period (fixes are housekeeping).
  // Period: the month ending on next_billing_date, else the calendar month. Informational only.
  function roundsMeter(profile, requests, now) {
    if (!profile || !profile.plan || !ALLOWANCE[profile.plan]) return null;
    var nowD = now instanceof Date ? now : new Date(now == null ? Date.now() : now);
    var start, end;
    if (profile.next_billing_date) {
      end = new Date(String(profile.next_billing_date).slice(0, 10) + 'T00:00:00Z');
      start = new Date(end.getTime());
      start.setUTCMonth(start.getUTCMonth() - 1);
      if (start.getUTCDate() !== end.getUTCDate()) start.setUTCDate(0); // e.g. Mar 31 → Feb 28/29
    }
    if (!start || nowD < start || nowD >= end) {
      start = new Date(Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth(), 1));
      end = new Date(Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth() + 1, 1));
    }
    var used = (requests || []).filter(function (q) {
      if (!q || q.type === 'fix_request') return false;
      var t = new Date(q.created_at).getTime();
      return t >= start.getTime() && t < end.getTime();
    }).length;
    var allowance = ALLOWANCE[profile.plan];
    return { used: used, allowance: allowance, remaining: Math.max(0, allowance - used), over: used > allowance, start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
  }

  /* ---------------- requests ---------------- */
  // Requests marked Done, bucketed by the day they were last updated.
  function completedByDay(requests, days) {
    var counts = {};
    (requests || []).forEach(function (q) { if (q && q.status === 'done') { var d = isoDayOf(q.updated_at); counts[d] = (counts[d] || 0) + 1; } });
    return days.map(function (d) { return counts[d] || 0; });
  }
  function sum(arr) { return arr.reduce(function (s, v) { return s + v; }, 0); }

  /* ---------------- insights (rules-based, no AI) ---------------- */
  function pctText(p) { return Math.abs(p) + '%'; }

  // input: { rows, endDay, requests, hasSite }
  // returns up to `limit` insights: { id, icon, tone, title, detail, metric, action }
  // action: { label, route } or { label, type, prefill }
  function insights(input, limit) {
    var rows = input.rows || [], end = input.endDay, out = [];
    if (!input.hasSite) {
      return [{ id: 'install', icon: 'plug', tone: 'neutral', title: 'Turn on website analytics',
        detail: 'See who visits your site, your busiest pages, and how many people tap to call or ask for a quote.',
        metric: '', action: { label: 'Set it up', route: 'analytics' } }];
    }
    var c30 = compare(rows, 30, end);
    if (c30.cur.pageviews === 0 && c30.prev.pageviews === 0) {
      return [{ id: 'waiting', icon: 'clock', tone: 'neutral', title: 'Waiting for your first visit',
        detail: 'Analytics is on. Numbers show up here within about an hour of the first visit to your site.',
        metric: '', action: { label: 'Check the setup', route: 'analytics' } }];
    }
    var cur = c30.cur, prev = c30.prev;

    // 1. Effect of the most recent completed change (14 days either side, ≥10 baseline clicks).
    var done = (input.requests || []).filter(function (q) { return q && q.status === 'done' && q.updated_at; })
      .sort(function (a, b) { return a.updated_at < b.updated_at ? 1 : -1; });
    for (var i = 0; i < done.length; i++) {
      var dDay = isoDayOf(done[i].updated_at);
      var afterEnd = addDays(dDay, 13);
      if (afterEnd > end) continue;
      if (addDays(dDay, 120) < end) break;
      var before = aggregate(rows, dayList(addDays(dDay, -1), 14));
      var after = aggregate(rows, dayList(afterEnd, 14));
      if (before.cta_clicks < 10) break;
      var d1 = delta(after.cta_clicks, before.cta_clicks);
      if (d1.pct !== null && Math.abs(d1.pct) >= 10) {
        var up = d1.pct > 0;
        out.push({ id: 'change_effect', icon: up ? 'trend-up' : 'trend-down', tone: up ? 'good' : 'warn',
          title: (up ? 'Calls and quote clicks are up ' : 'Calls and quote clicks are down ') + pctText(d1.pct) + ' since “' + done[i].title + '” went live',
          detail: 'Two weeks after the change: ' + after.cta_clicks + ' clicks, compared with ' + before.cta_clicks + ' in the two weeks before.',
          metric: d1.label,
          action: up ? { label: 'Do more like this', type: 'other', prefill: { description: 'More like “' + done[i].title + '” — calls and quote clicks went up ' + pctText(d1.pct) + ' after that change. What else would you suggest?' } }
            : { label: 'Ask us to review it', type: 'fix_request', prefill: { page: done[i].title, broken: 'Calls and quote clicks dropped about ' + pctText(d1.pct) + ' in the two weeks after this change went live.', expected: 'Help me get them back up.' } } });
      }
      break;
    }

    // 2. Visitor trend vs the previous 30 days (≥15%, previous period ≥50 visitors).
    var dv = c30.deltas.visitors;
    if (prev.visitors >= 50 && dv.pct !== null && Math.abs(dv.pct) >= 15) {
      out.push(dv.pct < 0
        ? { id: 'trend_down', icon: 'trend-down', tone: 'warn', title: 'Visitors are down ' + pctText(dv.pct) + ' on the previous 30 days',
            detail: cur.visitors + ' visitors in the last 30 days, compared with ' + prev.visitors + ' before that.', metric: dv.label,
            action: { label: 'Ask for ideas', type: 'other', prefill: { description: 'My website visitors are down about ' + pctText(dv.pct) + ' this month. What would you suggest?' } } }
        : { id: 'trend_up', icon: 'trend-up', tone: 'good', title: 'Visitors are up ' + pctText(dv.pct) + ' on the previous 30 days',
            detail: cur.visitors + ' visitors in the last 30 days, compared with ' + prev.visitors + ' before that.', metric: dv.label,
            action: { label: 'See what’s working', route: 'analytics' } });
    }

    // 3. A consistently weak weekday (last 28 days, ≥20 active days, ≥50 visitors, ≥25% below the average day).
    var last28 = dayList(end, 28);
    var a28 = aggregate(rows, last28);
    if (a28.activeDays >= 20 && a28.visitors >= 50) {
      var byWd = [0, 0, 0, 0, 0, 0, 0], idx = indexRows(rows);
      last28.forEach(function (d) { byWd[weekdayOf(d)] += idx[d] ? Number(idx[d].visitors) || 0 : 0; });
      var avg = a28.visitors / 7;
      var low = 0;
      for (var w = 1; w < 7; w++) if (byWd[w] < byWd[low]) low = w;
      var gap = avg ? Math.round((1 - byWd[low] / avg) * 100) : 0;
      if (gap >= 25) {
        out.push({ id: 'weak_day', icon: 'calendar', tone: 'neutral', title: 'Traffic dips every ' + WEEKDAYS[low] + ' — about ' + gap + '% below your average day',
          detail: 'Over the last four weeks, ' + WEEKDAYS[low] + 's brought ' + byWd[low] + ' visitors in total. A ' + WEEKDAYS[low] + ' special could fill the gap.',
          metric: '▼ ' + gap + '%', action: { label: 'Plan a ' + WEEKDAYS[low] + ' special', type: 'other', prefill: { description: 'Add a ' + WEEKDAYS[low] + ' special to my site to bring in more visitors that day.' } } });
      }
    }

    // 4. A popular page with no calls or quote clicks (≥100 views, while the site gets clicks elsewhere).
    if (cur.cta_clicks > 0) {
      var dead = topN(cur.paths, 20).filter(function (e) { return e[1] >= 100 && !(cur.path_ctas[e[0]] > 0); })[0];
      if (dead) {
        out.push({ id: 'dead_page', icon: 'page', tone: 'warn', title: (dead[0] === '/' ? 'Your home page' : dead[0]) + ' got ' + dead[1] + ' views but no calls or quote clicks',
          detail: 'People are reading it, but nothing on the page is turning them into customers yet.', metric: String(dead[1]),
          action: { label: 'Add a call button', type: 'other', prefill: { description: 'Add a clear call or quote button to my ' + pageName(dead[0]) + ' page — it gets lots of views but no clicks.' } } });
      }
    }

    // 5. Mostly phone visitors (≥70% of ≥50 visitors).
    var dev = deviceSplit(cur.devices), mob = dev[0], devTotal = sum(dev.map(function (x) { return x.value; }));
    if (devTotal >= 50 && mob.share >= 0.7) {
      out.push({ id: 'mobile_heavy', icon: 'phone', tone: 'neutral', title: Math.round(mob.share * 100) + '% of your visitors are on a phone',
        detail: 'Your site gets checked on small screens first. Big tap-to-call buttons and fast-loading photos matter most.', metric: Math.round(mob.share * 100) + '%',
        action: { label: 'Request a phone check', type: 'fix_request', prefill: { page: 'Whole site on phones', broken: 'Most of my visitors are on phones — please check everything works well on a small screen.', expected: 'Everything easy to read and tap on a phone.' } } });
    }

    // 6. A new top referring website (≥10 visits now, none in the previous period).
    var fresh = topN(cur.referrers, 10).filter(function (e) { return e[0] !== '(direct)' && e[1] >= 10 && !(prev.referrers[e[0]] > 0); })[0];
    if (fresh) {
      out.push({ id: 'new_referrer', icon: 'link', tone: 'good', title: 'New source: ' + fresh[0] + ' sent ' + fresh[1] + ' visits',
        detail: 'That site didn’t send anyone in the previous 30 days.', metric: String(fresh[1]), action: { label: 'See your sources', route: 'analytics' } });
    }

    // 7. Most visited page (≥20 pageviews).
    var top = topN(cur.paths, 1)[0];
    if (top && cur.pageviews >= 20) {
      out.push({ id: 'top_page', icon: 'star', tone: 'neutral', title: 'Your most visited page is ' + (top[0] === '/' ? 'your home page' : top[0]),
        detail: top[1] + ' views — ' + Math.round((top[1] / cur.pageviews) * 100) + '% of everything people looked at in the last 30 days.', metric: String(top[1]),
        action: { label: 'Freshen it up', type: 'other', prefill: { description: 'Freshen up my ' + pageName(top[0]) + ' page — it’s my most visited page.' } } });
    }

    var order = ['change_effect', 'trend_down', 'weak_day', 'dead_page', 'mobile_heavy', 'trend_up', 'new_referrer', 'top_page'];
    out.sort(function (a, b) { return order.indexOf(a.id) - order.indexOf(b.id); });
    return out.slice(0, limit || 4);
  }

  return {
    addDays: addDays, dayList: dayList, weekdayOf: weekdayOf, todayIn: todayIn, WEEKDAYS: WEEKDAYS,
    aggregate: aggregate, series: series, delta: delta, compare: compare, topN: topN,
    classifySource: classifySource, sourceSplit: sourceSplit, deviceSplit: deviceSplit, funnel: funnel,
    niceMax: niceMax, linePoints: linePoints, sparkPath: sparkPath, areaPath: areaPath, donutArcs: donutArcs,
    roundsMeter: roundsMeter, requestFlow: requestFlow, completedByDay: completedByDay, insights: insights, ALLOWANCE: ALLOWANCE
  };
});
