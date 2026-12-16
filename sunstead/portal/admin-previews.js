/* Owner view: free sales previews (#/previews).
   A preview is built first and costs the client nothing. Each row here is one preview: who it is for,
   the build and plan it would cost, and the link that carries the two buttons (Approve & launch,
   Request changes). Prices are never typed here: the server reads them from the catalog and sends back
   the sentences the client will see, so this view can't quote a price the checkout won't charge.
   Reads come from admin-console (overview.previews); every change goes through admin-client
   (preview_create, preview_update), which writes the audit row. */
(function () {
  'use strict';
  var SS = window.SS, U = window.SSA, P = window.SSPlanCore, esc = SS.esc;
  var $ = function (id) { return document.getElementById(id); };
  var filter = 'open';
  var STATUS = {
    open: ['Sent, waiting', 'pending'], changes_requested: ['Changes requested', 'warn'], approved: ['Checkout opened', 'pending'],
    paid: ['Paid', 'ok'], withdrawn: ['Withdrawn', 'none']
  };
  var FILTERS = [['open', 'Open'], ['paid', 'Paid'], ['withdrawn', 'Withdrawn']];
  var BUILDS = [['one_pager_launch', 'One-pager'], ['website_launch', 'Website, up to 6 pages']];
  function groupOf(p) { return p.status === 'paid' ? 'paid' : p.status === 'withdrawn' ? 'withdrawn' : 'open'; }
  function rows() { return (U.state.console.previews || []).slice(); }
  function find(id) { return rows().filter(function (p) { return p.id === id; })[0] || null; }
  function missing() { return (U.state.console.unavailable || []).indexOf('previews') !== -1; }

  function describe(p) {
    var q = p.quote || {};
    var parts = [q.buildWord === 'website' ? 'Website' : 'One-pager'];
    parts.push(q.filesOnly ? 'no plan (design and files only)' : (q.planName || '') + (q.interval === 'year' ? ', billed yearly' : ''));
    if (q.extraPages) parts.push(q.extraPages + (q.extraPages === 1 ? ' extra page' : ' extra pages'));
    if (!q.filesOnly) parts.push(q.launch === 'ready' ? 'ready to launch' : 'mockup');
    return parts.join(' · ');
  }
  function host(url) { try { return new URL(url).host; } catch (e) { return url || ''; } }

  function item(p) {
    var st = STATUS[p.status] || [p.status, 'none'], w = p.words || {}, open = groupOf(p) === 'open';
    var when = p.status === 'paid' ? 'Paid ' + U.day(p.paid_at) : p.status === 'approved' ? 'Approved ' + U.when(p.approved_at) + ', not paid yet'
      : p.status === 'changes_requested' ? 'Changes asked ' + U.when(p.last_feedback_at) : 'Sent ' + U.day(p.created_at);
    var acts = '';
    if (p.status !== 'withdrawn') acts += '<button type="button" class="btn btn-ghost btn-sm" data-pv-copy="link" data-id="' + esc(p.id) + '">Copy link</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-pv-copy="snippet" data-id="' + esc(p.id) + '">Copy bar code</button>';
    if (open) acts += '<button type="button" class="btn btn-ghost btn-sm" data-pv-edit="' + esc(p.id) + '">Edit</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-pv-set="withdraw" data-id="' + esc(p.id) + '">Withdraw</button>';
    if (p.status === 'withdrawn') acts += '<button type="button" class="btn btn-ghost btn-sm" data-pv-set="reopen" data-id="' + esc(p.id) + '">Reopen</button>';
    return '<li class="pvw-item">' +
      '<div class="pvw-main"><div class="pvw-top"><b class="pvw-name">' + (p.business_id ? '<a href="#/clients/' + esc(p.business_id) + '">' + esc(p.business_name) + '</a>' : esc(p.business_name)) + '</b>' + U.pill(st[0], st[1]) + '</div>' +
        '<p class="pvw-meta">' + esc(describe(p)) + ' · ' + esc(when) + '</p>' +
        '<p class="pvw-meta">' + esc(p.email) + ' · <a class="link" href="' + esc(p.preview_url) + '" target="_blank" rel="noopener">' + esc(host(p.preview_url)) + '</a></p>' +
        (w.today ? '<p class="pvw-quote">' + esc(w.today) + ' ' + esc(w.then || '') + '</p>' : '<p class="pvw-quote is-bad">This preview names a build or plan the catalog no longer has. Edit it before sending.</p>') +
      '</div><div class="pvw-acts">' + acts + '</div></li>';
  }

  function render() {
    window.SSShell.setSub(null);
    var all = rows(), counts = { open: 0, paid: 0, withdrawn: 0 };
    all.forEach(function (p) { counts[groupOf(p)]++; });
    var shown = all.filter(function (p) { return groupOf(p) === filter; });
    var head = U.head(null, 'Previews', 'A preview is free. Each one gets a link with two buttons for the client: Approve & launch, and Request changes. Nothing is charged until they approve.',
      missing() ? '' : '<button type="button" class="btn btn-sm" data-pv-new>' + U.ic('plus') + 'New preview</button>', 'pvTitle');
    if (U.state.consoleError) { $('previewsRoot').innerHTML = head + '<div class="notice warn" role="alert"><b>Previews didn\'t load.</b> ' + esc(U.state.consoleError) + '</div>'; return; }
    if (missing()) {
      $('previewsRoot').innerHTML = head + '<div class="notice warn" role="alert"><b>The previews table isn\'t there yet.</b> Run supabase/migration-finish-dec13.sql in the Supabase SQL editor, then refresh this page.</div>';
      return;
    }
    $('previewsRoot').innerHTML = head +
      '<div class="seg-filter" role="group" aria-label="Show previews">' + FILTERS.map(function (f) {
        return '<button type="button" aria-pressed="' + (filter === f[0]) + '" data-pv-filter="' + f[0] + '">' + esc(f[1]) + ' <span class="count">' + counts[f[0]] + '</span></button>';
      }).join('') + '</div>' +
      (shown.length ? '<ul class="pvw">' + shown.map(item).join('') + '</ul>'
        : '<section class="panel">' + U.emptyState(filter === 'open' ? 'No open previews' : filter === 'paid' ? 'No paid previews yet' : 'Nothing withdrawn',
          filter === 'open' ? 'Add one when a preview is ready to send. You get a link for the client and a line of code that puts the two buttons on the preview itself.' : filter === 'paid' ? 'A preview moves here the moment its checkout is paid.' : 'A withdrawn preview\'s link stops working. Reopen it at any time.') + '</section>');
  }

  /* ---------------- new / edit ---------------- */
  function opt(list, val) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(val == null ? '' : val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
  function field(id, label, input, hint) { return '<div class="field" data-f="' + id + '"><label for="' + id + '">' + label + '</label>' + input + (hint ? '<span class="hint">' + hint + '</span>' : '') + '<span class="err" hidden></span></div>'; }
  function formHtml(p) {
    p = p || {};
    var plans = P.PLAN_ORDER.map(function (k) { return [k, P.PLAN_NAMES[k] + ' · ' + SS.money(P.PLAN_CENTS[k]) + '/mo']; });
    plans.push(['', 'No plan: design and files only']);
    return '<h2>' + (p.id ? 'Edit this preview' : 'New preview') + '</h2>' +
      '<p class="muted small" style="margin-top:0.5rem">Pick what approving would buy. The prices come from the catalog, and the next screen shows the exact sentences the client will see.</p>' +
      '<form class="form" id="pvForm" novalidate style="margin-top:0.875rem"' + (p.id ? ' data-id="' + esc(p.id) + '"' : '') + '>' +
      '<div class="row two">' + field('pvBiz', 'Business name', '<input id="pvBiz" name="business_name" autocomplete="off" value="' + esc(p.business_name || '') + '">') +
        field('pvFirst', 'Their first name <span class="muted">(optional)</span>', '<input id="pvFirst" name="first_name" autocomplete="off" value="' + esc(p.first_name || '') + '">') + '</div>' +
      field('pvEmail', 'Their email', '<input id="pvEmail" name="email" type="email" autocomplete="off" spellcheck="false" value="' + esc(p.email || '') + '">', 'Checkout opens with this address filled in, and their account is made from it.') +
      field('pvUrl', 'Preview address', '<input id="pvUrl" name="preview_url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://" value="' + esc(p.preview_url || '') + '">', 'Where the preview is published.') +
      '<div class="row two">' + field('pvBuild', 'Build', '<select id="pvBuild" name="build">' + opt(BUILDS, p.build || 'one_pager_launch') + '</select>') +
        field('pvPlan', 'Plan', '<select id="pvPlan" name="plan">' + opt(plans, p.id ? (p.plan || '') : 'core') + '</select>') + '</div>' +
      '<div class="row two" data-needs-plan>' + field('pvBilling', 'Billing', '<select id="pvBilling" name="billing">' + opt([['month', 'Monthly'], ['year', 'Yearly, at ' + P.OFFER.annualMultiple + '× the monthly rate']], p.billing || 'month') + '</select>', 'Yearly is for ' + P.OFFER.yearlyPlans.map(function (k) { return P.PLAN_NAMES[k]; }).join(' and ') + ' only.') +
        field('pvExtra', 'Extra pages', '<input id="pvExtra" name="extra_pages" inputmode="numeric" autocomplete="off" value="' + esc(String(p.extra_pages || 0)) + '">', SS.money(SS.EXTRA_PAGE_CENTS) + ' each, with a plan.') + '</div>' +
      '<div data-needs-plan>' + field('pvLaunch', 'After they pay', '<select id="pvLaunch" name="launch">' + opt([['mockup', 'Mockup: the finished site is ready for review in 5 or 10 business days'], ['ready', 'Ready to launch: this preview goes live within 1 hour']], p.launch || 'mockup') + '</select>',
        'Pick "ready" only when the preview is the finished site.') + '</div>' +
      '<div class="row two">' + field('pvDomain', 'Domain <span class="muted">(optional)</span>', '<input id="pvDomain" name="domain" autocomplete="off" spellcheck="false" placeholder="yourbusiness.com" value="' + esc(p.domain || '') + '">') +
        field('pvDomainMode', 'The domain is', '<select id="pvDomainMode" name="domain_mode">' + opt([['', 'Not decided'], ['register', 'One we register, in their name'], ['own', 'One they already own']], p.domain_mode || '') + '</select>') + '</div>' +
      '<div class="notice" id="pvMsg" hidden></div>' +
      '<div class="actions"><button class="btn btn-sm" type="submit">' + (p.id ? 'Save changes' : 'Create the preview link') + '</button></div></form>';
  }
  function syncForm(form) {
    var plan = form.querySelector('#pvPlan').value, billing = form.querySelector('#pvBilling');
    Array.prototype.forEach.call(form.querySelectorAll('[data-needs-plan]'), function (el) { el.hidden = !plan; });
    var yearlyOk = P.OFFER.yearlyPlans.indexOf(plan) !== -1;
    billing.querySelector('option[value="year"]').disabled = !yearlyOk;
    if (!yearlyOk) billing.value = 'month';
  }
  function showErrors(form, fields) {
    var names = { business_name: 'pvBiz', first_name: 'pvFirst', email: 'pvEmail', preview_url: 'pvUrl', build: 'pvBuild', plan: 'pvPlan', billing: 'pvBilling', extra_pages: 'pvExtra', launch: 'pvLaunch', domain: 'pvDomain', domain_mode: 'pvDomainMode' };
    Array.prototype.forEach.call(form.querySelectorAll('.field'), function (f) { f.classList.remove('bad'); var e = f.querySelector('.err'); if (e) { e.hidden = true; e.textContent = ''; } var i = f.querySelector('input,select'); if (i) i.removeAttribute('aria-invalid'); });
    var first = null;
    Object.keys(fields || {}).forEach(function (k) {
      var f = form.querySelector('[data-f="' + names[k] + '"]'); if (!f) return;
      f.classList.add('bad'); var e = f.querySelector('.err'); e.textContent = fields[k]; e.hidden = false;
      var i = f.querySelector('input,select'); if (i) { i.setAttribute('aria-invalid', 'true'); first = first || i; }
    });
    if (first) first.focus();
  }
  function sendBox(p, title) {
    var w = p.words || {};
    return '<h2>' + esc(title) + '</h2>' +
      '<p class="muted small" style="margin-top:0.5rem">This is what ' + esc(p.first_name || 'the client') + ' will read on the preview bar. Check it, then send the link.</p>' +
      '<div class="pvw-says"><p>' + esc(w.free || '') + '</p><p><b>' + esc(w.today || '') + '</b></p><p>' + esc(w.then || '') + '</p><p>' + esc(w.after || '') + '</p></div>' +
      '<div class="field" style="margin-top:1rem"><label for="pvOutLink">Link to send</label><div class="pvw-copy"><input id="pvOutLink" readonly value="' + esc(p.link) + '"><button type="button" class="btn btn-sm" data-pv-copyval="pvOutLink">Copy</button></div>' +
        '<span class="hint">Opens the preview with the two buttons under it.</span></div>' +
      '<div class="field" style="margin-top:0.75rem"><label for="pvOutCode">Or put the buttons on the preview itself</label><div class="pvw-copy"><input id="pvOutCode" readonly spellcheck="false" value="' + esc(p.snippet) + '"><button type="button" class="btn btn-ghost btn-sm" data-pv-copyval="pvOutCode">Copy</button></div>' +
        '<span class="hint">Paste it before &lt;/body&gt; on the preview. The bar shows only while this preview is open, so a leftover line does nothing after they pay.</span></div>' +
      '<div class="actions" style="margin-top:1.125rem"><button type="button" class="btn btn-ghost btn-sm" data-pv-done>Done</button></div>';
  }
  function openForm(p) {
    SS.openDialog(formHtml(p), function (dialog, close) {
      var form = dialog.querySelector('#pvForm');
      syncForm(form);
      form.addEventListener('change', function () { syncForm(form); });
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = form.querySelector('button[type="submit"]'), body = { action: p && p.id ? 'preview_update' : 'preview_create' };
        if (p && p.id) body.id = p.id;
        Array.prototype.forEach.call(form.elements, function (el) { if (el.name) body[el.name] = el.value.trim(); });
        body.plan = body.plan || null;
        body.extra_pages = body.plan ? (/^\d+$/.test(body.extra_pages) ? Number(body.extra_pages) : body.extra_pages) : 0;
        if (!body.plan) { body.billing = 'month'; body.launch = 'mockup'; }
        U.busy(btn, true, 'Saving…');
        var r = await SS.api('admin-client', body);
        U.busy(btn, false);
        if (!r.ok) { showErrors(form, r.data && r.data.fields); U.showMsg($('pvMsg'), (r.data && r.data.error) || 'That didn\'t save. Please try again.', 'warn'); return; }
        await U.refresh();
        filter = 'open'; render();
        dialog.innerHTML = '<button class="x" type="button" aria-label="Close">×</button>' + sendBox(r.data.preview, p && p.id ? 'Saved. Here is the link' : 'The preview link is ready');
        dialog.querySelector('.x').addEventListener('click', function () { close(); });
        dialog.querySelector('[data-pv-done]').addEventListener('click', function () { close(); });
        var first = dialog.querySelector('[data-pv-copyval]'); if (first) first.focus({ preventScroll: true });
        dialog.scrollTop = 0;
      });
    });
  }

  async function copy(text, btn) {
    var ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } ta.remove();
    }
    if (btn) btn.focus();
    U.toast(ok ? 'Copied' : 'Copy didn\'t work here. Select the text and copy it by hand.', ok ? 'ok' : 'warn');
  }
  async function setStatus(btn) {
    var id = btn.getAttribute('data-id'), set = btn.getAttribute('data-pv-set'), p = find(id);
    if (set === 'withdraw' && !(await U.ask('Withdraw this preview?', 'The link for ' + (p ? p.business_name : 'this client') + ' stops working and the two buttons disappear from the preview. Nothing was charged, and you can reopen it at any time.', 'Withdraw'))) return;
    U.busy(btn, true, 'Saving…');
    var r = await SS.api('admin-client', { action: 'preview_update', id: id, set: set });
    U.busy(btn, false);
    if (!r.ok) { U.toast((r.data && r.data.error) || 'That didn\'t save. Please try again.', 'warn'); return; }
    U.toast(set === 'withdraw' ? 'Withdrawn' : 'Reopened', 'ok');
    await U.refresh();
    if (set === 'reopen') filter = 'open';
    render();
  }

  document.addEventListener('click', function (e) {
    var t = e.target, b;
    if ((b = t.closest('[data-pv-copyval]'))) { var inp = $(b.getAttribute('data-pv-copyval')); if (inp) copy(inp.value, b); return; }
    if (!t.closest('#previewsRoot')) return;
    if ((b = t.closest('[data-pv-filter]'))) { filter = b.getAttribute('data-pv-filter'); render(); var nb = document.querySelector('[data-pv-filter="' + filter + '"]'); if (nb) nb.focus(); return; }
    if (t.closest('[data-pv-new]')) { openForm(null); return; }
    if ((b = t.closest('[data-pv-edit]'))) { var p = find(b.getAttribute('data-pv-edit')); if (p) openForm(p); return; }
    if ((b = t.closest('[data-pv-copy]'))) { var row = find(b.getAttribute('data-id')); if (row) copy(b.getAttribute('data-pv-copy') === 'link' ? row.link : row.snippet, b); return; }
    if ((b = t.closest('[data-pv-set]'))) { setStatus(b); return; }
  });

  window.SSViews = window.SSViews || {};
  window.SSViews.previews = { show: render };
})();
