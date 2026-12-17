/* Plan & billing: the plan the client is on, what it includes (word for word as /plans/ says it),
   the billing facts, Stripe's billing page, and the plans above theirs. Prices are the locked ladder
   (netlify/lib/catalog.js; `npm run build` writes them into portal/app.js and a test checks it). Lead Catch
   starts with a free month; Front Desk has no free month and a one-time phone setup. */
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

  // A cancellation that hasn't taken effect yet: the day the plan ends, from the record.
  function endingOn(p) {
    if (!p.cancelled_at || !p.cancel_effective_at || !P.isActive(p)) return null;
    return new Date(p.cancel_effective_at).getTime() > Date.now() ? p.cancel_effective_at : null;
  }

  function billingFacts(p) {
    var rows = [], plan = SS.planOf(p.plan), now = Date.now();
    var status = p.account_type === 'comp' && P.isActive(p) ? 'Complimentary' : { active: 'Active', pending: 'Payment not finished', inactive: 'Not active', none: 'No plan yet' }[p.plan_status] || 'No plan yet';
    rows.push(['Status', esc(status)]);
    if (plan && p.account_type === 'comp' && P.isActive(p)) rows.push(['Monthly rate', 'Nothing is billed: your plan is complimentary']);
    else if (plan) rows.push(['Monthly rate', SS.money(p.locked_rate_cents || plan.cents) + '/mo' + (p.locked_rate_cents && p.locked_rate_cents !== plan.cents ? ' <span class="muted">(your locked rate)</span>' : '')]);
    var paid = P.isActive(p) && p.account_type !== 'comp' && plan;
    var yearly = paid && p.billing_interval === 'year';
    if (yearly) rows.push(['Billed', 'Yearly: ' + SS.money((p.locked_rate_cents || plan.cents) * SS.OFFER.annualMultiple) + ' a year']);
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
    var ending = endingOn(p);
    if (ending) rows.push(['Plan ends', esc(C.day(ending)) + ' <span class="muted">(cancelled)</span>']);
    else if (P.isActive(p) && p.next_billing_date) rows.push(['Next payment', esc(C.day(p.next_billing_date))]);
    if (p.build) rows.push(['Your build', esc(SS.buildName(p.build)) + ', paid']);
    return '<dl class="kv">' + rows.map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('') + '</dl>';
  }

  function show() {
    var el = C.root('plan'), st = C.state, p = st.profile, ro = st.readOnly;
    var plan = SS.planOf(p.plan), active = P.isActive(p);
    var comp = p.account_type === 'comp' && active, yearly = active && !comp && p.billing_interval === 'year';
    var out = C.head({ title: 'Plan & billing', sub: (comp ? 'Your plan is complimentary: nothing is billed.' : yearly ? 'Billed once a year.' : 'Month to month.') + ' Your domain is always yours.' + (comp ? '' : ' Payments go through Stripe: Sunstead never sees your card.') });

    if (active && plan) {
      var actions = '';
      var ending = endingOn(p), paying = p.account_type !== 'comp' && p.stripe_customer_id;
      // An invoice unpaid 14 days pauses plan services; the site and form alerts stay on (Terms, section 3).
      if (p.services_paused_at && !comp) out += '<section class="panel callout callout-bad" aria-labelledby="planPausedH"><h2 id="planPausedH">Your plan services are paused</h2>' +
        '<p>An invoice has been unpaid for 14 days, so small updates and your monthly report' + (plan.key === 'front_desk' ? ', and call answering,' : '') + ' are paused. Your website and form alerts are still on. Services come back once the invoice is paid.</p>' +
        (!ro && p.stripe_customer_id ? '<div class="actions"><button class="btn" type="button" data-billing>Pay the open invoice</button></div>' : '') +
        '<p class="small muted"><a href="/terms/#billing" target="_blank" rel="noopener">What the terms say about unpaid invoices</a></p></section>';
      if (ending) out += '<section class="panel callout" aria-labelledby="planEndH"><h2 id="planEndH">Your plan is cancelled</h2>' +
        '<p>It runs to ' + esc(C.day(ending)) + ', which is already paid for. Nothing is charged after that. You can change your mind any time before then.</p>' +
        (ro ? '' : '<div class="actions"><button class="btn" type="button" data-plan-keep>Keep my plan</button></div>') + '</section>';
      if (!ro && p.stripe_customer_id) actions += '<button class="btn btn-ghost" type="button" data-billing>Update card or see invoices</button>';
      if (!ro && paying && !ending) actions += '<button class="btn btn-ghost" type="button" data-plan-cancel>Cancel plan</button>';
      out += '<section class="panel plan-now" aria-labelledby="planNowH"><div class="pn-top"><div><h2 id="planNowH">' + esc(plan.name) + '</h2><p class="pn-tag">' + esc(plan.tagline) + '</p></div>' +
        '<p class="pn-price"><b>' + (comp ? SS.money(0) : SS.money((p.locked_rate_cents || plan.cents) * (yearly ? SS.OFFER.annualMultiple : 1))) + '</b><span>' + (yearly ? '/yr' : '/mo') + '</span></p></div>' +
        '<div class="pn-body"><div><h3>What\'s included</h3>' + perks(plan.perks) + '</div><div><h3>Billing</h3>' + billingFacts(p) +
        (actions ? '<div class="actions">' + actions + '</div>' : '') +
        (st.ent.legacy ? '<p class="small muted">You\'re on an earlier plan at a locked rate. It works like ' + esc(SS.PLANS.core.name) + '. To change it, email <a class="link" href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>.</p>' : '') +
        '<p class="small muted">' + (comp ? '' : 'If you move to another plan, the new rate starts on your next billing cycle.') + (plan.key === 'front_desk' ? ' Moving down from Front Desk ends phone answering at the end of the paid period.' : '') + '</p></div></div></section>';
      var ups = SS.upgradeTargets(p.plan);
      if (ups.length && p.account_type !== 'comp') {
        out += C.panel({ id: 'planUp', title: ups.length === 1 ? 'The plan above yours' : 'Plans above yours', sub: 'Each one includes everything in the plan before it.',
          body: '<div class="plan-cards">' + ups.map(function (u) { return planCard(u, ro ? '' : '<button class="btn btn-block" type="button" data-start-plan="' + esc(u.key) + '">Move to ' + esc(u.name) + '</button>', true); }).join('') + '</div>' });
      }
    } else {
      var pending = p.plan_status === 'pending' && SS.PLANS[p.pending_plan];
      out += '<section class="panel callout"><h2>' + (pending ? 'Your payment isn\'t finished yet' : p.plan_status === 'inactive' ? 'Your plan isn\'t active' : 'Pick your plan') + '</h2>' +
        '<p>' + (pending ? 'Your ' + esc(pending.name) + ' plan starts as soon as the payment goes through.' : 'Each plan includes everything in the plan before it.') + '</p>' +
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
  // "Cancel plan": the server reads Stripe and says, in sentences, what cancelling would do today.
  // Nothing changes until the client presses the confirm button inside the dialog.
  var MAIL = 'Email <a class="link" href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a> and we\'ll take care of it.';
  function askCancel() {
    if (C.state.readOnly) return;
    SS.openDialog('<h2>Cancel your plan?</h2><div data-cancel-body aria-live="polite"><p class="muted dlg-lead">Checking your plan…</p></div>', async function (dialog, close) {
      var body = dialog.querySelector('[data-cancel-body]');
      var r = await SS.api('plan-cancel', { action: 'look' });
      if (!dialog.isConnected) return;
      var d = r.data || {};
      if (!r.ok || !d.can) {
        var why = d.why === 'already' && d.endsOn ? 'Your plan is already cancelled. It runs to ' + esc(d.endsOn) + '.' : esc(d.message || d.error || 'We couldn\'t read your plan just now.');
        body.innerHTML = '<p class="dlg-lead">' + why + '</p>' + (d.message || d.why === 'already' ? '' : '<p class="small muted">' + MAIL + '</p>') +
          '<div class="actions"><button type="button" class="btn btn-ghost" data-no>Close</button></div>';
        body.querySelector('[data-no]').addEventListener('click', function () { close(); });
        return;
      }
      // Two taps: this is the first, with the two facts a client asks for (when service ends, and their
      // files balance) above what cancelling does. The second press cancels.
      var bal = d.balance;
      body.innerHTML = '<dl class="dlg-facts"><div><dt>Service ends</dt><dd>' + esc(d.mode === 'now' ? 'Today' : d.endsOn) + '</dd></div>' +
        (bal ? '<div><dt>Files balance</dt><dd>' + esc(bal.known ? bal.balance : 'Not on record yet') + '</dd></div>' : '') + '</dl>' +
        '<ul class="dlg-list">' + d.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
        '<p class="dlg-links"><a class="link" href="/cancel/" target="_blank" rel="noopener">How cancelling works<span class="sr-only"> (opens in a new tab)</span></a>' +
        '<a class="link" href="/terms/#cancelling" target="_blank" rel="noopener">Terms<span class="sr-only"> (opens in a new tab)</span></a></p>' +
        '<div class="notice warn" role="alert" hidden></div>' +
        '<div class="actions"><button type="button" class="btn btn-danger" data-yes>' + (d.mode === 'now' ? 'Cancel my plan today' : 'Cancel my plan') + '</button>' +
        '<button type="button" class="btn btn-ghost" data-no>Keep my plan</button></div>';
      var yes = body.querySelector('[data-yes]'), msg = body.querySelector('.notice'), label = yes.textContent;
      body.querySelector('[data-no]').addEventListener('click', function () { close(); });
      body.querySelector('[data-no]').focus();
      yes.addEventListener('click', async function () {
        yes.disabled = true; yes.textContent = 'Cancelling…'; msg.hidden = true;
        // No "Confirm it's you" step here: cancelling is two taps (owner, Dec 17, 2026).
        var c = await SS.api('plan-cancel', { action: 'cancel', confirm: 'CANCEL' });
        if (c.ok && c.data.cancelled) {
          close();
          window.SSShell.toast(c.data.mode === 'now' ? 'Your plan is cancelled. We emailed you to confirm.' : 'Your plan is cancelled. It runs to ' + c.data.endsOn + '.', 'ok');
          setTimeout(function () { location.reload(); }, 1400);
          return;
        }
        yes.disabled = false; yes.textContent = label;
        if (c.cancelled) return;
        msg.textContent = (c.data && (c.data.message || c.data.error)) || 'That didn\'t go through, so nothing changed. Please try again in a minute.';
        msg.hidden = false;
      });
    });
  }

  async function keepPlan(btn) {
    if (C.state.readOnly) return;
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Keeping your plan…';
    var call = function () { return SS.api('plan-cancel', { action: 'keep' }); };
    var r = window.SSTrust ? await window.SSTrust.guarded(call) : await call();
    if (r.ok && r.data.kept) {
      window.SSShell.toast('Your plan carries on as before.', 'ok');
      setTimeout(function () { location.reload(); }, 1200);
      return;
    }
    btn.disabled = false; btn.textContent = label;
    if (r.cancelled) return;
    window.SSShell.toast((r.data && (r.data.message || r.data.error)) || 'That didn\'t go through. Please try again in a minute.', 'warn');
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-billing]');
    if (b) { openBilling(b); return; }
    if (e.target.closest('[data-plan-cancel]')) { askCancel(); return; }
    var k = e.target.closest('[data-plan-keep]');
    if (k) keepPlan(k);
  });

  window.SSViews.plan = { show: show };
})();
