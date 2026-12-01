/* Client dashboard. Everything here is real data from Supabase, through Row Level Security. */
(function () {
  'use strict';
  var SS = window.SS, $ = function (id) { return document.getElementById(id); };
  var esc = SS.esc, money = SS.money;

  var TYPES = {
    menu_update: { label: 'Menu update', hint: 'New items, prices, or wording on your menu.', fields: [
      { k: 'what', label: 'Which items or section change?', req: true, max: 200 },
      { k: 'change', label: 'What should change?', req: true, max: 2000, area: true },
      { k: 'new_text', label: 'New wording or price (if any)', max: 500 } ] },
    pricing_change: { label: 'Pricing change', hint: 'A price on your site should be different.', fields: [
      { k: 'item', label: 'Which item or service?', req: true, max: 200 },
      { k: 'old_price', label: 'What the price is now', max: 60 },
      { k: 'new_price', label: 'What it should be', req: true, max: 60 } ] },
    product_change: { label: 'Product change', hint: 'Add, remove, or edit a product.', fields: [
      { k: 'action', label: 'Add, remove, or edit?', req: true, select: ['Add', 'Remove', 'Edit'] },
      { k: 'product', label: 'Product name', req: true, max: 200 },
      { k: 'details', label: 'Details (price, description, where it goes)', req: true, max: 2000, area: true } ] },
    fix_request: { label: 'Fix request', hint: 'Something is broken or wrong on the site.', fields: [
      { k: 'page', label: 'Which page or part of the site?', req: true, max: 200 },
      { k: 'broken', label: "What's broken?", req: true, max: 2000, area: true },
      { k: 'expected', label: 'What should happen instead?', req: true, max: 1000, area: true } ] },
    blog_post: { label: 'New blog post', hint: 'Write or paste your post, attach any photos, and we format it and publish it for you.', fields: [
      { k: 'post_title', label: 'Post title', req: true, max: 200 },
      { k: 'body', label: 'Your post — write or paste the whole thing', req: true, max: 20000, area: true },
      { k: 'category', label: 'Category or tags (optional)', max: 200 },
      { k: 'notes', label: 'Anything else? (a date you want it posted, links to include)', max: 1000, area: true } ] },
    portal_service: { label: 'Portal help', hint: 'A fix, a change, or a new account on your client portal.', fields: [
      { k: 'area', label: 'Which part of your portal?', req: true, max: 200 },
      { k: 'need', label: 'What do you need?', req: true, max: 2000, area: true } ] },
    other: { label: 'Something else', hint: 'Anything that doesn\'t fit above.', fields: [
      { k: 'description', label: 'Describe what you need', req: true, max: 3000, area: true } ] },
    // Guided editors (views/editors.js). Same request record; checked by lib/request-core.js on both sides.
    hours_update: { label: 'Update my hours', hint: 'Set your regular week and special dates — we show what changes before you send.', editor: true, fields: [] },
    price_list: { label: 'Price list or menu', hint: 'Add, change or remove items and prices, one row each.', editor: true, fields: [] },
    special: { label: 'Post a special', hint: 'A deal, event or announcement with the dates it runs.', editor: true, fields: [] },
    photo_drop: { label: 'Drop new photos', hint: 'A set of photos, each with a caption and where it goes.', editor: true, fields: [] }
  };
  var GUIDED = ['hours_update', 'price_list', 'special', 'photo_drop'];
  var MAX_FILES = 3, MAX_BYTES = 8 * 1024 * 1024;

  /* Type-card icons, ported from the marketing demo so the real portal matches it. */
  var ICONS = {
    menu_update: '<path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v6M7 7h4M17 3c-1.7 0-3 2-3 5s1.3 4 3 4v9"/>',
    pricing_change: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    product_change: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    fix_request: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    blog_post: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    portal_service: '<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3 21l1.9-5.6A8.5 8.5 0 1 1 21 11.5z"/><path d="M9.2 10.2c.2-1.2 1.4-2 2.8-2 1.5 0 2.7.9 2.7 2.1 0 1.7-2.2 2-2.7 3.2"/><circle cx="12" cy="16.8" r=".4"/>',
    other: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
    hours_update: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    price_list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r=".6"/><circle cx="3.5" cy="12" r=".6"/><circle cx="3.5" cy="18" r=".6"/>',
    special: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6L12 16.7 6.6 19.6l1.1-6L3.2 9.4l6.1-.8z"/>',
    photo_drop: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/>'
  };
  function iconFor(k) {
    return '<span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[k] || ICONS.other) + '</svg></span>';
  }
  var SUBS = {
    menu_update: 'Items, prices or wording', pricing_change: 'A price that should change', product_change: 'Add, remove or edit',
    blog_post: 'We format and publish it', portal_service: 'Your client portal, handled', other: 'Anything that doesn\'t fit',
    hours_update: 'Regular week + holidays', price_list: 'One row per item', special: 'Runs on its dates', photo_drop: 'Captions + where they go'
  };

  var state = { profile: null, session: null, type: null, locked: true, pollTimer: null, tab: 'overview', history: null, planTab: null, histFilter: 'open' };

  function show(el, text, cls) { el.className = 'notice ' + (cls || ''); el.textContent = text; el.hidden = false; }

  function statusPill(p) {
    if (p.account_type === 'comp' && p.plan_status === 'active') return '<span class="pill comp">Complimentary</span>';
    var map = { none: ['free', 'No active plan'], pending: ['pending', 'Payment pending'], active: ['active', 'Active'], inactive: ['inactive', 'Plan inactive'] };
    var m = map[p.plan_status] || map.none;
    return '<span class="pill ' + m[0] + '">' + m[1] + '</span>';
  }
  function planName(p) { return p.plan && SS.PLANS[p.plan] ? SS.PLANS[p.plan].name : null; }
  function isActive(p) { return p.plan_status === 'active' && !!p.plan; }
  function siteHref(domain) {
    if (!domain || /^none/i.test(domain)) return null;
    return /^https?:\/\//i.test(domain) ? domain : 'https://' + domain.replace(/^\/+/, '');
  }

  /* ---------- 1. hero: one clear next action ---------- */
  function renderHero(p) {
    var h = $('hero'), first = esc(p.owner_first_name || 'there'), html;
    var head = '<span class="eyebrow">Hi ' + first + '</span><h1 id="heroTitle" style="margin:8px 0 6px">' + esc(p.business_name || 'Your business') + '</h1>';
    if (p.plan_status === 'pending') {
      var pending = SS.PLANS[p.pending_plan];
      html = head + '<div class="notice warn" style="margin-top:14px"><b>Your payment isn\'t finished yet.</b> Your ' + (pending ? esc(pending.name) : 'plan') + ' starts once the payment goes through. Finish it whenever you\'re ready.</div>' +
        '<div class="actions" style="margin-top:14px">' + (pending ? '<button class="btn" type="button" data-start-plan="' + pending.key + '">Finish checkout</button>' : '') + '</div>';
    } else if (isActive(p)) {
      html = head + '<p class="muted" style="margin-top:8px">You\'re live on ' + esc(planName(p)) + '. Send a change whenever you need one.</p>' +
        '<div class="actions" style="margin-top:14px"><a class="btn" href="#requests">Need something changed?</a></div>';
    } else if (p.plan_status === 'inactive') {
      html = head + '<div class="notice" style="margin-top:14px"><b>Your plan is inactive.</b> Your site stays up. Restart a plan whenever you like, and requests unlock again right away.</div>' +
        '<div class="actions" style="margin-top:14px"><button class="btn" type="button" data-open-picker="inactive">Restart a plan</button></div>';
    } else {
      html = head + '<p class="muted" style="margin-top:8px">You\'re in preview mode. Look around, and see what each plan includes on the Billing page.</p>' +
        '<div class="actions" style="margin-top:14px"><button class="btn" type="button" data-open-picker="free">Activate your plan</button></div>';
    }
    h.innerHTML = html;
  }

  /* ---------- 2. plan card (Overview) + billing card (Billing) ---------- */
  function trialEnds(p) {
    return p.trial_ends_at && new Date(p.trial_ends_at).getTime() > Date.now() ? p.trial_ends_at : null;
  }
  var TURNAROUND = { upkeep: 'about 5 business days', upkeep_large: '2–3 business days', managed: 'about 48 hours' };
  function requestHtml(p) {
    if (!isActive(p) || !state.history) return '';
    var m = window.SSDash.requestFlow(p, state.history, new Date());
    if (!m) return '';
    return '<div class="meter-block"><div class="meter-head"><span>Requests this billing month</span><b>' + m.sent + ' sent · ' + m.open + ' open</b></div>' +
      '<p class="small muted">Changes are unlimited — one request open at a time, live in ' + (TURNAROUND[p.plan] || 'a few business days') + '. Fixes are housekeeping and never count as a request.</p></div>';
  }
  function renderBilling(p) {
    var el = $('billingCard'); if (!el) return;
    renderPlan(p, el, true);
  }
  function renderPlan(p, target, full) {
    var el = target || $('planCard'), rows = [];
    rows.push(['Status', statusPill(p)]);
    if (planName(p)) rows.push(['Plan', esc(planName(p))]);
    if (p.locked_rate_cents) rows.push(['Your rate', money(p.locked_rate_cents) + (planName(p) ? '/mo' : '') + ' <span class="muted small">(locked)</span>']);
    if (trialEnds(p)) rows.push(['First month free', 'Trial ends ' + SS.fmtDate(trialEnds(p))]);
    if (isActive(p) && p.next_billing_date) rows.push(['Next billing', SS.fmtDate(p.next_billing_date)]);
    if (p.build) rows.push(['Your build', esc(SS.BUILDS[p.build] ? SS.BUILDS[p.build].name : p.build) + ' · paid']);
    var buttons = '';
    if (p.stripe_customer_id) buttons += '<button class="btn btn-ghost btn-sm" type="button" data-billing="1">Manage billing or cancel</button>';
    if (isActive(p) && p.account_type !== 'comp') {
      SS.PLAN_ORDER.forEach(function (k) {
        var order = SS.PLAN_ORDER.indexOf(k), cur = SS.PLAN_ORDER.indexOf(p.plan);
        if (order > cur) buttons += '<button class="btn btn-sm" type="button" data-start-plan="' + k + '">Upgrade to ' + esc(SS.PLANS[k].name) + '</button>';
      });
    }
    if (!isActive(p) && p.plan_status !== 'pending') buttons += '<button class="btn btn-sm" type="button" data-open-picker="' + (p.plan_status === 'inactive' ? 'inactive' : 'free') + '">' + (p.plan_status === 'inactive' ? 'Restart a plan' : 'Activate your plan') + '</button>';
    el.innerHTML = '<div class="card-head"><div><span class="eyebrow">' + (full ? 'Billing' : 'Your plan') + '</span><h2 id="' + (full ? 'billTitle' : 'planTitle') + '" style="margin-top:6px">' + (isActive(p) ? esc(planName(p)) + ' plan' : 'No active plan') + '</h2></div></div>' +
      (full ? '' : requestHtml(p)) +
      '<dl class="kv">' + rows.map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('') + '</dl>' +
      (buttons ? '<div class="actions" style="margin-top:16px">' + buttons + '</div>' : '') +
      '<p class="small muted" style="margin-top:14px">Month-to-month. Cancel anytime from billing, and you keep your site.</p>';
  }

  /* ---------- 3. website card ---------- */
  function renderSite(p) {
    var el = $('siteCard'), href = siteHref(p.domain), html;
    if (href) {
      html = '<div class="card-head"><div><span class="eyebrow">Your website</span><h2 id="siteTitle" style="margin-top:6px">' + esc(p.domain) + '</h2></div></div>' +
        '<p class="muted small">' + (isActive(p) ? 'Your site is live on your own domain, with hosting included.' : 'This is the site we\'ll manage once your plan is active.') + '</p>' +
        '<div class="actions" style="margin-top:14px"><a class="btn btn-ghost btn-sm" href="' + esc(href) + '" target="_blank" rel="noopener">Open my website ↗</a></div>' +
        '<div id="siteHealth" class="site-health"></div>';
    } else {
      html = '<div class="card-head"><div><span class="eyebrow">Your website</span><h2 id="siteTitle" style="margin-top:6px">Not built yet</h2></div></div>' +
        '<div class="empty">Your website will live here once your plan is active.</div>';
    }
    el.innerHTML = html;
    document.dispatchEvent(new CustomEvent('ss:site-rendered'));
  }

  /* ---------- profile form ---------- */
  function renderProfile(p) {
    var el = $('profileCard');
    if (!el) {
      el = document.createElement('section'); el.id = 'profileCard'; el.className = 'card';
      el.setAttribute('aria-labelledby', 'profTitle');
      $('detailsPanel').appendChild(el);
    }
    el.innerHTML = '<div class="card-head"><div><span class="eyebrow">Business profile</span><h2 id="profTitle" style="margin-top:6px">Your details</h2></div></div>' +
      '<form class="form" id="profForm" novalidate>' +
      '<div class="row two"><div class="field"><label for="pBiz">Business name</label><input id="pBiz" value="' + esc(p.business_name) + '" required></div>' +
      '<div class="field"><label for="pFirst">Your first name</label><input id="pFirst" value="' + esc(p.owner_first_name) + '" required></div></div>' +
      '<div class="row two"><div class="field"><label for="pEmail">Email</label><input id="pEmail" value="' + esc(p.email) + '" disabled><span class="hint">To change your sign-in email, write to hello@sunsteadstudio.com.</span></div>' +
      '<div class="field"><label for="pPhone">Phone</label><input id="pPhone" type="tel" value="' + esc(p.phone || '') + '" autocomplete="tel"></div></div>' +
      '<div class="field"><label for="pDomain">Website or domain</label><input id="pDomain" value="' + esc(p.domain || '') + '" placeholder="yourbusiness.com, or “none yet”"></div>' +
      '<div class="notice" id="profMsg" role="status" hidden></div>' +
      '<div class="actions"><button class="btn" type="submit" id="profBtn">Save my details</button></div></form>';
    $('profForm').addEventListener('submit', saveProfile);
  }
  async function saveProfile(e) {
    e.preventDefault();
    var msg = $('profMsg'), btn = $('profBtn');
    var patch = { business_name: $('pBiz').value.trim(), owner_first_name: $('pFirst').value.trim(), phone: $('pPhone').value.trim() || null, domain: $('pDomain').value.trim() || null };
    if (!patch.business_name || !patch.owner_first_name) { show(msg, 'Please add your business name and first name.', 'warn'); return; }
    btn.disabled = true;
    var r = await SS.client.from('profiles').update(patch).eq('id', state.profile.id).select().maybeSingle();
    btn.disabled = false;
    if (r.error) { show(msg, 'We couldn\'t save that just now. Please try again in a moment.', 'warn'); return; }
    state.profile = Object.assign(state.profile, patch);
    show(msg, 'Saved. Thanks — that\'s up to date.', 'ok');
    renderHero(state.profile); renderSite(state.profile);
  }

  /* ---------- 4. requests ---------- */
  function typeSub(k) {
    if (k === 'fix_request') return { text: 'Housekeeping · never counts as a request', free: true };
    var p = state.profile;
    if (p && isActive(p) && state.history) {
      var m = window.SSDash.requestFlow(p, state.history, new Date());
      if (m) return { text: m.open ? 'Queues behind your open request' : 'Becomes your open request · ' + (TURNAROUND[p.plan] || ''), free: false };
    }
    return { text: SUBS[k] || TYPES[k].hint, free: false };
  }
  function typeCard(k) {
    var on = state.type === k, s = typeSub(k);
    return '<button type="button" class="type-card" role="radio" aria-checked="' + on + '" aria-pressed="' + on + '" data-type="' + k + '">' + iconFor(k) + '<b>' + esc(TYPES[k].label) + '</b><span class="av' + (s.free ? ' free' : '') + '">' + esc(s.text) + '</span></button>';
  }
  function renderTypes(prefill) {
    state.locked = !isActive(state.profile);
    $('lockedNote').hidden = !state.locked;
    var plain = Object.keys(TYPES).filter(function (k) { return GUIDED.indexOf(k) === -1; });
    $('typePicker').innerHTML = '<span class="type-group">Guided</span><div class="type-grid">' + GUIDED.map(typeCard).join('') + '</div>' +
      '<span class="type-group">Describe it</span><div class="type-grid">' + plain.map(typeCard).join('') + '</div>';
    if (!state.type) { $('reqForm').hidden = true; return; }
    renderForm(prefill);
  }
  /* Request strip above the picker, mirroring the demo. */
  function renderRoundStrip() {
    var el = $('roundStrip'); if (!el || !state.profile) return;
    var p = state.profile, month = new Date().toLocaleString('en-US', { month: 'long' });
    if (!isActive(p)) {
      el.innerHTML = '<div class="round-strip"><div class="rs-l"><b>How requests work</b><span>On a plan, changes are unlimited — one request open at a time, and fixes never count as one.</span></div>' +
        '<button class="btn btn-sm" type="button" data-open-picker="free">See plans</button></div>';
      return;
    }
    if (!state.history) { el.innerHTML = ''; return; }
    var m = window.SSDash.requestFlow(p, state.history, new Date());
    if (!m) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="round-strip' + (m.open ? ' open' : '') + '"><div class="rs-l">' +
      (m.open
        ? '<b>One request open now</b><span>We\'re working on it — anything new queues behind it and starts when it ships. ' + m.sent + ' sent in ' + month + '.</span>'
        : '<b>No request open</b><span>Send a change whenever you need one — it becomes your open request, live in ' + (TURNAROUND[p.plan] || 'a few business days') + '. ' + m.sent + ' sent in ' + month + '.</span>') +
      '</div></div>';
  }
  function urgentFieldHtml() {
    if (!window.SSPlanCore || !window.SSPlanCore.hasFeature(state.profile, 'urgent_fixes')) return '';
    return '<div class="field"><label class="checkline"><input type="checkbox" id="f_urgent"> <span><b>This is urgent.</b> Something is wrong right now — a closure, wrong hours, a wrong price. We treat urgent requests as same-day.</span></label></div>';
  }
  function expectedText(createdAt, urgent) {
    if (!window.SSPlanCore) return '';
    var d = window.SSPlanCore.expectedLive(createdAt, state.profile, urgent);
    return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }
  function renderEditorForm(prefill) {
    var t = TYPES[state.type], form = $('reqForm');
    state.reviewing = null;
    form.hidden = false;
    form.innerHTML = '<div><h3>' + esc(t.label) + '</h3><p class="muted small" style="margin-top:4px">' + esc(window.SSEditors.HINTS[state.type] || t.hint) + '</p></div>' +
      '<div id="formErr" class="notice warn" role="alert" hidden></div>' +
      '<div id="edHolder" class="ed-holder"></div>' +
      '<section id="edSummary" class="ed-summary" aria-labelledby="sumTitle" hidden></section>' +
      urgentFieldHtml() +
      '<div class="actions" style="margin-top:6px" id="edActions">' +
        '<button class="btn" type="submit" id="submitBtn" ' + (state.locked ? 'aria-disabled="true" data-locked="1"' : '') + '>Review</button>' +
        '<span class="small muted">' + (state.locked ? 'Unlocks once you pick a plan.' : 'You\'ll see a summary before anything is sent.') + '</span>' +
      '</div>';
    return window.SSEditors.render(state.type, $('edHolder'), prefill);
  }
  function renderForm(prefill) {
    if (TYPES[state.type].editor) return renderEditorForm(prefill);
    var t = TYPES[state.type], form = $('reqForm');
    form.hidden = false;
    form.innerHTML = '<div><h3>' + esc(t.label) + '</h3><p class="muted small" style="margin-top:4px">' + esc(t.hint) + '</p></div>' +
      '<div id="formErr" class="notice warn" role="alert" hidden></div>' +
      t.fields.map(function (f) {
        var id = 'f_' + f.k, req = f.req ? ' *' : '';
        var input = f.select
          ? '<select id="' + id + '" name="' + f.k + '"><option value="">Choose…</option>' + f.select.map(function (o) { return '<option>' + o + '</option>'; }).join('') + '</select>'
          : f.area ? '<textarea id="' + id + '" name="' + f.k + '" maxlength="' + f.max + '"></textarea>'
          : '<input id="' + id + '" name="' + f.k + '" maxlength="' + f.max + '">';
        return '<div class="field" data-field="' + f.k + '"><label for="' + id + '">' + esc(f.label + req) + '</label>' + input + '<span class="err" id="err_' + f.k + '"></span></div>';
      }).join('') +
      '<div class="field"><span class="label">Photos or files <span class="muted">(optional, up to 3, 8 MB each)</span></span>' +
        '<label class="file-drop" for="files"><span>Add a photo of the menu, product, or page. JPG, PNG, or PDF.</span><input id="files" type="file" accept="image/*,application/pdf" multiple style="font-size:.9rem"></label>' +
        '<div class="file-list" id="fileList"></div></div>' +
      urgentFieldHtml() +
      '<div class="actions" style="margin-top:6px">' +
        '<button class="btn" type="submit" id="submitBtn" ' + (state.locked ? 'aria-disabled="true" data-locked="1"' : '') + '>Send request</button>' +
        '<span class="small muted">' + (state.locked ? 'Unlocks once you pick a plan.' : 'You\'ll get a confirmation email.') + '</span>' +
      '</div>';
    $('files').addEventListener('change', showFiles);
  }
  // Opens the Requests view with a request type chosen and, optionally, fields filled in.
  function openRequest(type, prefill) {
    if (!TYPES[type]) type = 'other';
    switchTab('requests');
    state.type = type; renderTypes(TYPES[type].editor ? prefill : null);
    if (!TYPES[type].editor) Object.keys(prefill || {}).forEach(function (k) {
      var f = document.getElementById('f_' + k);
      if (f && typeof prefill[k] === 'string') f.value = prefill[k].slice(0, Number(f.getAttribute('maxlength')) || 3000);
    });
    var form = $('reqForm');
    setTimeout(function () {
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      var first = form.querySelector('input,select,textarea'); if (first && !state.locked) first.focus({ preventScroll: true });
    }, 60);
  }

  function showFiles() {
    var list = $('fileList'), files = Array.prototype.slice.call($('files').files || []);
    var problem = '';
    if (files.length > MAX_FILES) problem = 'Up to 3 files per request. Remove one to continue.';
    files.forEach(function (f) { if (f.size > MAX_BYTES) problem = '“' + f.name + '” is larger than 8 MB. Try a smaller copy.'; });
    list.innerHTML = files.map(function (f) { return '<div><span>' + esc(f.name) + '</span><span class="muted">' + Math.round(f.size / 1024) + ' KB</span></div>'; }).join('') +
      (problem ? '<div class="err">' + esc(problem) + '</div>' : '');
  }
  function clearErrors() {
    document.querySelectorAll('#reqForm .field').forEach(function (f) { f.classList.remove('bad'); });
    document.querySelectorAll('#reqForm .err').forEach(function (e) { e.textContent = ''; });
    $('formErr').hidden = true;
  }
  function fieldErrors(fields) {
    Object.keys(fields || {}).forEach(function (k) {
      var wrap = document.querySelector('#reqForm [data-field="' + k + '"]');
      if (wrap) { wrap.classList.add('bad'); var e = $('err_' + k); if (e) e.textContent = fields[k]; }
    });
  }

  // Uploads files into the client's own folder; returns their storage paths in the same order.
  async function uploadFiles(files) {
    var paths = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i], safe = f.name.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80);
      // Keep a real extension so photos are recognised as photos everywhere.
      if (!/\.[a-z0-9]{2,5}$/i.test(safe) && /^image\/(\w+)/.test(f.type || '')) safe += '.' + f.type.split('/')[1].replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
      var path = state.profile.id + '/' + Date.now() + '-' + i + '-' + safe;
      var up = await SS.client.storage.from('request-files').upload(path, f, { upsert: false, contentType: f.type || undefined });
      if (up.error) throw new Error('upload');
      paths.push(path);
    }
    return paths;
  }

  // Guided editors: first submit shows the summary; "Send request" on the summary sends it.
  function reviewEditor() {
    var holder = $('edHolder'), r = window.SSEditors.collect(state.type, holder);
    $('formErr').hidden = true;
    if (!r.ok) {
      var first = window.SSEditors.showErrors(holder, r.errors);
      show($('formErr'), 'Almost there — check the highlighted parts.', 'warn');
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    window.SSEditors.showErrors(holder, {});
    state.reviewing = r;
    var box = $('edSummary');
    box.innerHTML = '<h3 id="sumTitle">Here\'s what you\'re sending</h3><p class="small muted">' + esc(r.title || '') + (r.files.length ? ' · ' + r.files.length + ' file' + (r.files.length === 1 ? '' : 's') : '') + '</p>' +
      window.SSEditors.summary(state.type, r.details) +
      '<div class="actions"><button type="button" class="btn" id="confirmSend">Send request</button><button type="button" class="btn btn-ghost" id="editAgain">Change something</button></div>';
    box.hidden = false; holder.hidden = true; $('edActions').hidden = true;
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('confirmSend').focus({ preventScroll: true });
  }
  function editAgain() {
    state.reviewing = null;
    state.submitToken = null; // edited content is a new attempt, not a retry
    $('edSummary').hidden = true; $('edHolder').hidden = false; $('edActions').hidden = false;
    $('edHolder').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function sendEditor() {
    var r = state.reviewing; if (!r) return;
    var btn = $('confirmSend'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      var paths = await uploadFiles(r.files);
      var details = JSON.parse(JSON.stringify(r.details));
      details.urgent = !!($('f_urgent') && $('f_urgent').checked);
      if (state.type === 'photo_drop') details.photos.forEach(function (p, i) { p.path = paths[i]; });
      await finishSubmit(state.type, details, paths);
    } catch (err) {
      editAgain();
      show($('formErr'), err.message === 'upload' ? 'One of your files didn\'t upload. Try a smaller file.' : 'That didn\'t go through. Please try again in a moment.', 'warn');
    } finally {
      if ($('confirmSend')) { btn.disabled = false; btn.textContent = 'Send request'; }
    }
  }
  // One idempotency token per submit attempt: a double-click, a second tab, or a retry
  // after a flaky connection reuses it, and the server turns the repeat into the same
  // request instead of a duplicate. Editing the request or a successful send mints a new one.
  function submitToken() {
    if (!state.submitToken) {
      state.submitToken = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
        : 'tok-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    }
    return state.submitToken;
  }
  async function finishSubmit(type, details, paths) {
    var r = await SS.api('submit-request', { type: type, details: details, attachments: paths, client_token: submitToken() });
    if (r.status === 403 && r.data.code === 'plan_required') { await refreshProfile(); SS.planPicker(state.profile, r.data.error); return; }
    if (r.status === 422 && r.data.fields) {
      if (TYPES[type].editor) { editAgain(); window.SSEditors.showErrors($('edHolder'), r.data.fields); } else fieldErrors(r.data.fields);
      show($('formErr'), r.data.error || 'Please fix the highlighted fields.', 'warn'); return;
    }
    if (!r.ok) { if (TYPES[type].editor) editAgain(); show($('formErr'), r.data.error || 'That didn\'t go through. Please try again in a moment.', 'warn'); return; }
    show($('reqSuccess'), 'Got it — your request is in. Reference ' + r.data.id.slice(0, 8) + '. It\'s now Submitted, and you\'ll get an email when it moves.' + (details.urgent && window.SSPlanCore && window.SSPlanCore.hasFeature(state.profile, 'urgent_fixes') ? ' You marked it urgent — we\'re treating it as same-day.' : ' Expected live by ' + expectedText(new Date().toISOString(), false) + '.') , 'ok');
    state.type = null; state.reviewing = null; state.submitToken = null; $('reqForm').hidden = true; renderTypes();
    $('reqSuccess').scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.SSData.reset('files');
    loadHistory(r.data.id);
  }

  async function submitRequest(e) {
    e.preventDefault();
    if (state.locked) { SS.planPicker(state.profile, 'That needs an active plan.'); return; }
    if (TYPES[state.type].editor) { reviewEditor(); return; }
    clearErrors();
    var t = TYPES[state.type], details = {}, missing = {};
    t.fields.forEach(function (f) {
      var v = (document.getElementById('f_' + f.k).value || '').trim();
      details[f.k] = v;
      if (f.req && !v) missing[f.k] = 'Please add this so we know what to change.';
    });
    details.urgent = !!($('f_urgent') && $('f_urgent').checked);
    if (Object.keys(missing).length) { fieldErrors(missing); show($('formErr'), 'Almost there — fill in the highlighted boxes.', 'warn'); $('formErr').hidden = false; return; }
    var files = Array.prototype.slice.call($('files').files || []);
    if (files.length > MAX_FILES || files.some(function (f) { return f.size > MAX_BYTES; })) { show($('formErr'), 'Check your files: up to 3, each 8 MB or smaller.', 'warn'); return; }

    var btn = $('submitBtn'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      var paths = await uploadFiles(files);
      await finishSubmit(state.type, details, paths);
    } catch (err) {
      show($('formErr'), err.message === 'upload' ? 'One of your files didn\'t upload. Try a smaller file or a JPG, PNG, or PDF.' : 'That didn\'t go through. Please try again in a moment.', 'warn');
      $('formErr').hidden = false;
    } finally {
      btn.disabled = false; btn.textContent = 'Send request';
    }
  }

  /* ---------- 5. history ---------- */
  async function loadHistory(highlightId) {
    var body = $('historyBody');
    var r = await SS.client.from('requests').select('id,title,type,status,details,attachments,preview_url,approved_at,created_at,updated_at').eq('account_id', state.profile.id).order('created_at', { ascending: false }).limit(100);
    if (r.error) { body.innerHTML = '<div class="notice warn">We couldn\'t load your requests just now. Refresh the page to try again.</div>'; return; }
    state.history = r.data; renderStats(); renderPlan(state.profile); renderRoundStrip(); renderTypes();
    document.dispatchEvent(new CustomEvent('ss:history'));
    renderHistoryList(highlightId);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function trackHtml(q) {
    var idx = { submitted: 0, in_progress: 1, preview_ready: 2, approved: 3, done: 4 }[q.status];
    if (idx === undefined) return '';
    var labels = ['Submitted', 'In progress', 'Preview', 'Live'];
    return '<div class="track" aria-hidden="true">' + labels.map(function (l, i) {
      return '<span class="' + (i < idx ? 'done' : i === idx && idx < 4 ? 'now' : idx === 4 ? 'done' : '') + '">' + l + '</span>';
    }).join('') + '</div>';
  }
  function renderHistoryList(highlightId) {
    var body = $('historyBody'), list = state.history || [];
    var counts = {
      open: list.filter(function (q) { return q.status !== 'done'; }).length,
      approve: list.filter(function (q) { return q.status === 'preview_ready'; }).length,
      all: list.length
    };
    var F = [['open', 'Open'], ['approve', 'Needs approval'], ['all', 'All']];
    $('histFilters').innerHTML = F.map(function (f) {
      return '<button type="button" class="filt" data-hist-filter="' + f[0] + '" aria-pressed="' + (state.histFilter === f[0]) + '">' + f[1] + ' <sup>' + pad2(counts[f[0]]) + '</sup></button>';
    }).join('');
    if (!list.length) {
      body.innerHTML = '<div class="empty">No requests yet. When you send one, it shows here with its status.</div>';
      return;
    }
    var rows = list.filter(function (q) {
      return state.histFilter === 'all' ? true : state.histFilter === 'approve' ? q.status === 'preview_ready' : q.status !== 'done';
    }).slice().sort(function (a, b) {
      return (b.status === 'preview_ready') - (a.status === 'preview_ready') || new Date(b.created_at) - new Date(a.created_at);
    });
    if (!rows.length) {
      body.innerHTML = '<div class="empty">Nothing here right now. <button type="button" class="linkbtn" data-hist-filter="all">Show all requests</button></div>';
      return;
    }
    body.innerHTML = '<ul class="reqs">' + rows.map(function (q) {
      var label = (TYPES[q.type] && TYPES[q.type].label) || 'Request';
      return '<li' + (q.id === highlightId ? ' style="background:rgba(242,194,48,.18);margin:0 -8px;padding-left:8px;padding-right:8px;border-radius:10px"' : '') + '>' +
        '<div class="top"><div class="req-t"><span class="ty">' + esc(label) + '</span>' +
        '<a class="title req-link req-title" href="#/requests/' + esc(q.id) + '">' + esc(q.title) + '</a>' +
        '<div class="meta">Sent ' + SS.fmtDate(q.created_at) + (q.updated_at !== q.created_at ? ' · Updated ' + SS.fmtDate(q.updated_at) : '') + (q.status !== 'done' && window.SSPlanCore ? ' · Expected live by ' + expectedText(q.created_at, !!(q.details && q.details.urgent)) : '') + '</div></div>' +
        (q.details && q.details.urgent ? '<span class="pill urgent">URGENT</span>' : '') + '<span class="pill ' + esc(q.status) + '">' + esc(SS.statusLabel(q.status)) + '</span></div>' +
        trackHtml(q) +
        (q.status === 'preview_ready' ? '<div class="req-actions"><a class="btn btn-sm" href="#/requests/' + esc(q.id) + '">Review preview →</a></div>' : '') +
        '</li>';
    }).join('') + '</ul>';
  }

  /* ---------- 6. plans and builds ---------- */
  var PLAN_TAGS = { upkeep: 'For sites that rarely change.', upkeep_large: 'For sites that change often.', managed: 'We improve it without being asked.' };
  var FEATURES = [
    { label: 'Unlimited changes — one request open at a time', plans: ['upkeep', 'upkeep_large', 'managed'] },
    { label: 'Typical turnaround', values: { upkeep: 'About 5 business days', upkeep_large: '2–3 business days', managed: 'About 48 hours' } },
    { label: 'Same-day urgent fixes — closures, hours, wrong prices', plans: ['upkeep_large', 'managed'] },
    { label: 'Housekeeping fixes — broken links, typos, wrong prices', plans: ['upkeep', 'upkeep_large', 'managed'] },
    { label: 'Hosting included', plans: ['upkeep', 'upkeep_large', 'managed'] },
    { label: 'Monthly site health check & short report', plans: ['upkeep', 'upkeep_large', 'managed'] },
    { label: 'Your own dashboard for requests', plans: ['upkeep', 'upkeep_large', 'managed'] },
    { label: 'Monthly report — visits, form submissions, what we fixed', plans: ['managed'] },
    { label: 'Quarterly section refresh — planned and done by us', plans: ['managed'] },
    { label: 'Google Business Profile kept in sync (with your access)', plans: ['managed'] },
    { label: 'Quarterly planning review', plans: ['managed'] }
  ];
  function renderPlans(p) {
    if (!state.planTab || !SS.PLANS[state.planTab]) state.planTab = p.plan || 'upkeep';
    var tabs = SS.PLAN_ORDER.map(function (k) {
      var on = state.planTab === k;
      return '<button type="button" class="tab' + (on ? ' is-on' : '') + '" data-plantab="' + k + '" aria-selected="' + on + '">' + esc(SS.PLANS[k].name) + (isActive(p) && p.plan === k ? ' · yours' : '') + '</button>';
    }).join('');
    var k = state.planTab, pl = SS.PLANS[k], current = isActive(p) && p.plan === k;
    var lower = isActive(p) && p.plan && SS.PLAN_ORDER.indexOf(k) < SS.PLAN_ORDER.indexOf(p.plan);
    var action = current ? '<span class="pill active">Your plan</span>' :
      lower ? '<span class="small" style="opacity:.7">Your current plan already covers more than this.</span>' :
      '<button class="btn btn-sm" type="button" data-start-plan="' + k + '">' + (isActive(p) ? 'Upgrade to ' : 'Activate ') + esc(pl.name) + '</button>';
    var feats = FEATURES.map(function (f) {
      if (f.values) return '<li><span class="ck"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><span>' + esc(f.label) + ' — <b>' + esc(f.values[k]) + '</b></span></li>';
      if (f.plans.indexOf(k) !== -1) return '<li><span class="ck"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><span>' + esc(f.label) + '</span></li>';
      var firstIn = f.plans[0];
      return '<li class="locked"><span class="lk"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></span><span>' + esc(f.label) + '</span><span class="in">In ' + esc(SS.PLANS[firstIn].name) + '</span></li>';
    }).join('');
    $('plansGrid').innerHTML = '<div class="plan-tabs" role="tablist" aria-label="Choose a plan to explore">' + tabs + '</div>' +
      '<div class="plan-detail' + (k === 'managed' ? ' dark' : '') + '">' +
        '<div class="pd-head"><div><h3 style="font-size:1.5rem">' + esc(pl.name) + '</h3><p class="pd-tag">' + esc(PLAN_TAGS[k]) + '</p></div>' +
        '<div class="pd-price">' + money(pl.cents) + '<small>per month</small></div></div>' +
        '<ul class="feats">' + feats + '</ul>' +
        '<div class="pd-actions">' + action + '<span class="small" style="opacity:.7">First month free. Then ' + money(pl.cents) + '/mo, month-to-month.</span></div>' +
      '</div>';
    $('buildsGrid').innerHTML = Object.keys(SS.BUILDS).map(function (b) {
      var bd = SS.BUILDS[b];
      return '<div class="build"><b>' + esc(bd.name) + '</b>' + money(bd.cents) + ' one-time</div>';
    }).join('');
  }

  /* ---------- views (routing lives in shell.js) + activity stats ---------- */
  var VIEW_OF = { overview: 'overview', requests: 'requests', messages: 'messages', files: 'files', plans: 'billing', billing: 'billing', details: 'settings', settings: 'settings' };
  function switchTab(name) {
    state.tab = VIEW_OF[name] || 'overview';
    window.SSShell.go(state.tab, { keepScroll: false });
  }
  function renderStats() {
    var el = $('statsCard'); if (!el || !state.profile) return;
    var list = state.history || [], counts = { submitted: 0, in_progress: 0, done: 0, preview_ready: 0 };
    list.forEach(function (q) {
      if (q.status === 'preview_ready' || q.status === 'approved') counts.in_progress++;
      else if (counts[q.status] !== undefined) counts[q.status]++;
      if (q.status === 'preview_ready') counts.preview_ready++;
    });
    function stat(v, label) { return '<div class="stat"><b>' + v + '</b><span>' + label + '</span></div>'; }
    el.innerHTML = '<div class="card-head"><div><span class="eyebrow">Your activity</span></div></div>' +
      '<div class="stats">' +
      stat(list.length, 'Requests sent') +
      stat(counts.in_progress, 'In progress') +
      (counts.preview_ready ? stat(counts.preview_ready, 'Waiting on you') : '') +
      stat(counts.done, 'Completed') +
      stat(esc(SS.fmtDate(state.profile.created_at)), 'Member since') +
      '</div>';
  }

  /* ---------- Portal add-on ($199/mo) ---------- */
  function renderAddon(p) {
    var el = $('addonCard'); if (!el) return;
    var st = p.portal_addon_status || 'none', body, btn = '';
    if (st === 'active') {
      body = '<span class="pill active">Active</span> <span class="small muted">Since ' + esc(SS.fmtDate(p.portal_addon_since)) + ' · ' + money(p.portal_addon_rate_cents || 19900) + '/mo</span>' +
        '<p class="small muted" style="margin-top:8px">We build, host and run your client portal. To change or cancel it, use Manage billing, or email us.</p>';
    } else if (st === 'pending') {
      body = '<div class="notice warn" style="margin-top:4px"><b>Your add-on checkout isn\'t finished.</b> It starts once the payment goes through.</div>';
      btn = '<button class="btn btn-sm" type="button" data-start-addon="portal_management">Finish checkout</button>';
    } else {
      body = '<p class="small" style="margin-top:4px">Your own client portal for your customers — build included, and we host and run it. <b>$199/mo</b>, month-to-month, on top of your plan.' + (st === 'inactive' ? ' <span class="muted">Your add-on has ended.</span>' : '') + '</p>';
      btn = isActive(p) ? '<button class="btn btn-sm" type="button" data-start-addon="portal_management">' + (st === 'inactive' ? 'Restart the add-on' : 'Add Portal Management') + '</button>'
        : '<span class="small muted">Goes with an active plan — pick a plan first.</span>';
    }
    el.innerHTML = '<div class="card-head"><div><span class="eyebrow">Add-on</span><h2 id="addonTitle" style="margin-top:6px">Portal Management</h2></div></div>' + body +
      (btn ? '<div class="actions" style="margin-top:12px">' + btn + '</div>' : '');
  }
  async function startAddon(key, btn) {
    btn.disabled = true; var old = btn.textContent; btn.textContent = 'Opening checkout…';
    var r = await SS.api('start-checkout', { addon: key });
    if (!r.ok || !r.data.url) { btn.disabled = false; btn.textContent = old; window.SSShell.toast((r.data && r.data.error) || 'We couldn\'t open checkout just now. Please try again in a moment.', 'warn'); return; }
    location.href = r.data.url;
  }

  /* ---------- billing ---------- */
  async function openBilling(btn) {
    btn.disabled = true; var old = btn.textContent; btn.textContent = 'Opening billing…';
    var r = await SS.api('billing-portal', {});
    if (!r.ok || !r.data.url) {
      btn.disabled = false; btn.textContent = old;
      SS.openDialog('<h2>Billing isn\'t available right now</h2><p class="muted" style="margin-top:10px">' + esc(r.data.error || 'Please try again in a minute, or email hello@sunsteadstudio.com.') + '</p>');
      return;
    }
    location.href = r.data.url;
  }

  /* ---------- wiring ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('#scrim')) return; // the pop-up handles its own clicks
    var addon = t.closest('[data-start-addon]');
    if (addon) { startAddon(addon.getAttribute('data-start-addon'), addon); return; }
    if (t.closest('#confirmSend')) { sendEditor(); return; }
    if (t.closest('#editAgain')) { editAgain(); return; }
    var start = t.closest('[data-start-plan]');
    if (start) { SS.startCheckout(start.getAttribute('data-start-plan'), start); return; }
    var picker = t.closest('[data-open-picker]');
    if (picker) { SS.planPicker(state.profile, picker.getAttribute('data-open-picker') === 'inactive' ? 'Your plan is inactive. Pick one to restart.' : 'That needs an active plan.'); return; }
    var billing = t.closest('[data-billing]');
    if (billing) { openBilling(billing); return; }
    var ptab = t.closest('[data-plantab]');
    if (ptab) { state.planTab = ptab.getAttribute('data-plantab'); renderPlans(state.profile); return; }
    var qt = t.closest('[data-quicktype]');
    if (qt) { openRequest(qt.getAttribute('data-quicktype')); return; }
    var reqLink = t.closest('a[href="#requests"]');
    if (reqLink) { e.preventDefault(); switchTab('requests'); $('requests').scrollIntoView({ behavior: 'smooth' }); return; }
    var hf = t.closest('[data-hist-filter]');
    if (hf) { state.histFilter = hf.getAttribute('data-hist-filter'); renderHistoryList(); return; }
    var type = t.closest('[data-type]');
    if (type) { state.type = type.getAttribute('data-type'); renderTypes(); var f = $('reqForm'); f.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); var first = f.querySelector('input,select,textarea'); if (first && !state.locked) first.focus(); return; }
    var sub = t.closest('#submitBtn');
    if (sub && sub.getAttribute('aria-disabled') === 'true') { e.preventDefault(); SS.planPicker(state.profile, 'That needs an active plan.'); }
  });
  $('signOut').addEventListener('click', async function () { await SS.client.auth.signOut(); location.replace('/portal/index.html'); });

  // The form's submit: attached once, delegated so re-rendering doesn't lose it.
  $('app').addEventListener('submit', function (e) { if (e.target.id === 'reqForm') submitRequest(e); if (e.target.id === 'profForm') saveProfile(e); });

  /* ---------- load ---------- */
  async function refreshProfile() {
    state.profile = await SS.loadProfile(state.session.user.id);
    return state.profile;
  }
  function renderAll() {
    var p = state.profile;
    renderHero(p); renderPlan(p); renderBilling(p); renderAddon(p); renderSite(p); renderPlans(p); renderTypes(); renderRoundStrip();
    renderProfile(p); renderStats();
    if (!window.SSShell.has('billing')) { $('planCard').hidden = true; }
    $('adminLink').hidden = !p.is_admin;
  }

  // After Stripe returns, the webhook activates the account. Poll briefly so the client sees it happen.
  function waitForActivation() {
    var tries = 0;
    var note = document.createElement('div');
    note.className = 'notice ok'; note.style.marginBottom = '16px';
    note.innerHTML = '<b>Payment received.</b> Activating your account…';
    $('app').insertAdjacentElement('afterbegin', note);
    state.pollTimer = setInterval(async function () {
      tries++;
      await refreshProfile();
      if (isActive(state.profile) || tries > 40) {
        clearInterval(state.pollTimer);
        if (isActive(state.profile)) { renderAll(); note.className = 'notice ok'; note.innerHTML = '<b>You\'re live.</b> Your ' + esc(planName(state.profile)) + ' plan is active.'; }
        else { note.className = 'notice warn'; note.innerHTML = '<b>Still activating.</b> This can take a few minutes. Refresh the page shortly, or email hello@sunsteadstudio.com if it doesn\'t show up.'; }
        return;
      }
    }, 3000);
  }

  async function init() {
    if (!SS.setup($('setup'))) { $('loading').hidden = true; return; }
    var session = await SS.requireSession();
    if (!session) return;
    state.session = session;
    try {
      await refreshProfile();
    } catch (err) {
      $('loading').hidden = true;
      $('setup').innerHTML = '<div class="notice warn">We couldn\'t load your account. Refresh the page, or email hello@sunsteadstudio.com.</div>';
      return;
    }
    if (!state.profile) {
      $('loading').hidden = true;
      $('setup').innerHTML = '<div class="notice warn">Your account is still being set up. Refresh in a moment, or email hello@sunsteadstudio.com.</div>';
      return;
    }
    $('loading').hidden = true;
    $('app').hidden = false;
    renderAll();
    window.SSShell.start();
    document.dispatchEvent(new CustomEvent('ss:ready'));
    loadHistory();
    if (new URLSearchParams(location.search).get('checkout') === 'return' && !isActive(state.profile)) waitForActivation();
  }
  window.SSApp = { state: state, TYPES: TYPES, openRequest: openRequest, refreshProfile: refreshProfile, renderAll: renderAll, isActive: isActive, siteHref: siteHref, loadHistory: loadHistory, uploadFiles: uploadFiles };

  window.SSShell.addProvider(function () {
    if (!state.profile) return [];
    var items = Object.keys(TYPES).map(function (k) {
      return { group: 'Actions', label: 'New request: ' + TYPES[k].label, keywords: TYPES[k].hint + ' change ask', run: function () { openRequest(k); } };
    });
    if (window.SSShell.has('billing')) {
      if (state.profile.stripe_customer_id) items.push({ group: 'Actions', label: 'Manage billing or cancel', keywords: 'card invoice stripe payment', run: function () { switchTab('billing'); var b = document.querySelector('#billingCard [data-billing]'); if (b) openBilling(b); } });
      if (!isActive(state.profile)) items.push({ group: 'Actions', label: 'Activate a plan', keywords: 'upkeep managed subscribe', run: function () { SS.planPicker(state.profile, 'That needs an active plan.'); } });
    }
    if (window.SSShell.has('messages')) items.push({ group: 'Actions', label: 'Message Sunstead', keywords: 'chat question ask talk contact', run: function () { switchTab('messages'); } });
    if (window.SSShell.has('files')) items.push({ group: 'Actions', label: 'Upload a file', keywords: 'photo document logo files library', run: function () { switchTab('files'); } });
    items.push({ group: 'Actions', label: 'Edit my business details', keywords: 'profile phone domain name settings', run: function () { switchTab('settings'); } });
    items.push({ group: 'Actions', label: 'Sign out', keywords: 'log out leave', run: function () { $('signOut').click(); } });
    (state.history || []).slice(0, 50).forEach(function (q) {
      items.push({ group: 'Your requests', label: q.title, hint: SS.statusLabel(q.status), keywords: q.type, run: function () { location.hash = '#/requests/' + q.id; } });
    });
    return items;
  });

  // Start after every script on the page has run, so views listening for ss:ready never miss it.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  SS.client && SS.client.auth.onAuthStateChange(function (event) { if (event === 'SIGNED_OUT') location.replace('/portal/index.html'); });
})();
