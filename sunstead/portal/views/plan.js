/* Plan & billing: the plan the client is on, what it includes (word for word as /plans/ says it),
   the billing facts, Stripe's billing page, and the plans above theirs. Prices are the locked ladder
   (netlify/lib/catalog.js; a test checks portal/app.js against it): Core $150/mo, Autopilot $250/mo,
   Front Desk $550/mo plus $350 one-time phone setup. Core and Autopilot start with a free month;
   Front Desk has no free month. */
(function () {
  'use strict';
  var SS = window.SS, C = window.SSC, P = window.SSPlanCore, esc = SS.esc;

  // upgrading: an active client moving up. The free month is for a new site, so it isn't promised here:
  // a new rate starts on the next billing cycle (Front Desk: when the phone line goes live).
  function terms(p, upgrading) {
    if (p.key === 'front_desk') return 'No free month: ' + SS.money(p.cents) + '/mo starts the day your phone line goes live. Phone setup is ' + SS.money(p.setupCents) + ' one-time.';
    if (upgrading) return SS.money(p.cents) + '/mo from your next billing cycle.';
    return 'First month free, then ' + SS.money(p.cents) + '/mo.';
  }
  function perks(list) {
    return '<ul class="ticks">' + list.map(function (x) { return '<li>' + C.icon('check') + '<span>' + esc(x) + '</span></li>'; }).join('') + '</ul>';
  }
  function planCard(p, cta, upgrading) {
    return '<article class="plan-card"><header><h3>' + esc(p.name) + '</h3><p class="pc-tag">' + esc(p.tagline) + '</p>' +
      '<p class="pc-price"><b>' + SS.money(p.cents) + '</b><span>/mo</span></p><p class="pc-terms">' + esc(terms(p, upgrading)) + '</p></header>' +
      perks(p.perks) + (cta || '') + '</article>';
  }

  function billingFacts(p) {
    var rows = [], plan = SS.planOf(p.plan), now = Date.now();
    var status = p.account_type === 'comp' && P.isActive(p) ? 'Complimentary' : { active: 'Active', pending: 'Payment not finished', inactive: 'Not active', none: 'No plan yet' }[p.plan_status] || 'No plan yet';
    rows.push(['Status', esc(status)]);
    if (plan) rows.push(['Monthly rate', SS.money(p.locked_rate_cents || plan.cents) + '/mo' + (p.locked_rate_cents && p.locked_rate_cents !== plan.cents ? ' <span class="muted">(your locked rate)</span>' : '')]);
    var paid = P.isActive(p) && p.account_type !== 'comp' && plan;
    var yearly = paid && p.billing_interval === 'year';
    if (yearly) rows.push(['Billed', 'Yearly: ' + SS.money((p.locked_rate_cents || plan.cents) * 10) + ' a year']);
    // The free month starts at go-live: until then there is no charge date, only the rule.
    if (paid && p.plan === 'front_desk') {
      // Front Desk has no free month. With no payment date on file the phone line isn't live yet.
      if (!p.next_billing_date) rows.push(['First monthly payment', 'Starts the day your phone line goes live']);
    } else if (paid && 'go_live_at' in p && !p.go_live_at) {
      rows.push(['First month free', 'Starts the day your site goes live']);
      rows.push([yearly ? 'First yearly payment' : 'First monthly payment', 'About day 31 after your site goes live. We email you the exact date first.']);
    } else if (p.trial_ends_at && new Date(p.trial_ends_at).getTime() > now) {
      rows.push(['First month free', 'Until ' + esc(C.day(p.trial_ends_at))]);
    }
    if (P.isActive(p) && p.next_billing_date) rows.push(['Next payment', esc(C.day(p.next_billing_date))]);
    if (p.build) rows.push(['Your build', esc(SS.buildName(p.build)) + ', paid']);
    return '<dl class="kv">' + rows.map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('') + '</dl>';
  }

  function show() {
    var el = C.root('plan'), st = C.state, p = st.profile, ro = st.readOnly;
    var plan = SS.planOf(p.plan), active = P.isActive(p);
    var out = C.head({ title: 'Plan & billing', sub: 'Month to month. Your domain is always yours. Payments go through Stripe: Sunstead never sees your card.' });

    if (active && plan) {
      var actions = '';
      if (!ro && p.stripe_customer_id) actions += '<button class="btn btn-ghost" type="button" data-billing>Update card, invoices or cancel</button>';
      out += '<section class="panel plan-now" aria-labelledby="planNowH"><div class="pn-top"><div><h2 id="planNowH">' + esc(plan.name) + '</h2><p class="pn-tag">' + esc(plan.tagline) + '</p></div>' +
        '<p class="pn-price"><b>' + SS.money(p.locked_rate_cents || plan.cents) + '</b><span>/mo</span></p></div>' +
        '<div class="pn-body"><div><h3>What\'s included</h3>' + perks(plan.perks) + '</div><div><h3>Billing</h3>' + billingFacts(p) +
        (actions ? '<div class="actions">' + actions + '</div>' : '') +
        (st.ent.legacy ? '<p class="small muted">You\'re on an earlier plan at a locked rate. It works like Core. To change it, email <a class="link" href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>.</p>' : '') +
        '<p class="small muted">A new rate starts on your next billing cycle.' + (plan.key === 'front_desk' ? ' Moving down from Front Desk ends phone answering at the end of the paid period.' : '') + '</p></div></div></section>';
      var ups = SS.upgradeTargets(p.plan);
      if (ups.length && p.account_type !== 'comp') {
        out += C.panel({ id: 'planUp', title: ups.length === 1 ? 'The plan above yours' : 'Plans above yours', sub: 'Each one includes everything in the plan before it.',
          body: '<div class="plan-cards">' + ups.map(function (u) { return planCard(u, ro ? '' : '<button class="btn btn-block" type="button" data-start-plan="' + esc(u.key) + '">Move to ' + esc(u.name) + '</button>', true); }).join('') + '</div>' });
      }
    } else {
      var pending = p.plan_status === 'pending' && SS.PLANS[p.pending_plan];
      out += '<section class="panel callout"><h2>' + (pending ? 'Your payment isn\'t finished yet' : p.plan_status === 'inactive' ? 'Your plan isn\'t active' : 'Pick your plan') + '</h2>' +
        '<p>' + (pending ? 'Your ' + esc(pending.name) + ' plan starts as soon as the payment goes through.' : 'Three plans. Each one includes everything in the plan before it.') + '</p>' +
        (pending && !ro ? '<div class="actions"><button class="btn" type="button" data-start-plan="' + esc(pending.key) + '">Finish checkout</button></div>' : '') + '</section>' +
        (plan || p.stripe_customer_id ? C.panel({ id: 'planBill', title: 'Billing', body: billingFacts(p) + (!ro && p.stripe_customer_id ? '<div class="actions"><button class="btn btn-ghost" type="button" data-billing>Update card or see invoices</button></div>' : '') }) : '') +
        '<div class="plan-cards">' + SS.OFFERED_PLANS.map(function (k) { var x = SS.PLANS[k]; return planCard(x, ro ? '' : '<button class="btn btn-block" type="button" data-start-plan="' + esc(k) + '">Start ' + esc(x.name) + '</button>'); }).join('') + '</div>';
    }

    out += C.panel({ id: 'planMore', title: 'Need more than your plan?', body: '<dl class="kv">' +
      '<div><dt>An extra page</dt><dd>' + SS.money(SS.EXTRA_PAGE_CENTS) + ' each</dd></div>' +
      '<div><dt>A redesign, a new feature, more locations</dt><dd>Quoted free before any work starts</dd></div></dl>' +
      '<p class="small muted">' + (st.ent.changes && !ro ? 'Ask with a <a class="link" href="#/changes/new">Something bigger request</a>. It never uses one of your 2 changes.' : 'Email <a class="link" href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a> and Sunstead replies with a quote.') + '</p>' });
    el.innerHTML = out;
  }

  async function openBilling(btn) {
    if (C.state.readOnly) return;
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Opening Stripe…';
    // Billing asks "Confirm it's you" first (a code, or the password); SSTrust asks once and tries again.
    var call = function () { return SS.api('billing-portal'); };
    var r = window.SSTrust ? await window.SSTrust.guarded(call) : await call();
    if (r.ok && r.data.url) { location.href = r.data.url; return; }
    btn.disabled = false; btn.textContent = label;
    if (r.cancelled) return;
    window.SSShell.toast((r.data && r.data.error) || 'Billing is unavailable right now. Please try again in a minute.', 'warn');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-billing]');
    if (b) openBilling(b);
  });

  window.SSViews.plan = { show: show };
})();
