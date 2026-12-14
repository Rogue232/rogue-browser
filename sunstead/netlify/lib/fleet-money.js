// Fleet → Money. Every figure here is read from Stripe at the moment the screen is opened; nothing is
// stored, estimated or filled in. Without a Stripe key the answer is { connected: false } and the
// screen says so. A real zero is returned as 0 and shown as $0.
//
// Read-only: lists subscriptions, charges and open invoices. Nothing here can charge or refund.
const { stripeRequest } = require('./stripe');

const DAY = 86400;
const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : null);
// A subscription's price as cents per month (a yearly price is spread over 12).
function monthly(sub) {
  let cents = 0;
  for (const it of (sub.items && sub.items.data) || []) {
    const p = it.price || {};
    const unit = (p.unit_amount || 0) * (it.quantity || 1);
    const r = p.recurring || {};
    const n = r.interval_count || 1;
    if (r.interval === 'year') cents += unit / (12 * n);
    else if (r.interval === 'week') cents += (unit * 52) / (12 * n);
    else if (r.interval === 'day') cents += (unit * 365) / (12 * n);
    else cents += unit / n;
  }
  return Math.round(cents);
}
const perCharge = (sub) => ((sub.items && sub.items.data) || []).reduce((s, it) => s + ((it.price && it.price.unit_amount) || 0) * (it.quantity || 1), 0);
const intervalOf = (sub) => { const it = sub.items && sub.items.data && sub.items.data[0]; return (it && it.price && it.price.recurring && it.price.recurring.interval) || 'month'; };
const periodEnd = (sub) => sub.current_period_end || ((sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].current_period_end) || null);

// accounts: the roster's clients (so a Stripe customer can be named). deps: { stripe, env, now }.
async function summary({ accounts = [], env = process.env, now = new Date(), stripe } = {}) {
  if (!env.STRIPE_SECRET_KEY && !stripe) return { connected: false, reason: 'no_key' };
  const call = stripe || ((method, path, params) => stripeRequest(method, path, params, env.STRIPE_SECRET_KEY));
  const t = Math.floor(now.getTime() / 1000);
  let subs, charges, open;
  try {
    [subs, charges, open] = await Promise.all([
      call('GET', 'subscriptions', { status: 'all', limit: '100' }),
      call('GET', 'charges', { 'created[gte]': String(t - 30 * DAY), limit: '100' }),
      call('GET', 'invoices', { status: 'open', limit: '100' }),
    ]);
  } catch (e) {
    return { connected: false, reason: 'error', error: String(e.message || e).slice(0, 200) };
  }
  const byCustomer = {};
  for (const a of accounts) if (a.stripeCustomerId) byCustomer[a.stripeCustomerId] = a;
  const who = (customer) => { const a = byCustomer[typeof customer === 'string' ? customer : (customer && customer.id)]; return a ? { business: a.business, key: a.key, plan: a.plan, planName: a.planName } : { business: null, key: null, plan: null, planName: null }; };

  const list = subs.data || [];
  const paying = list.filter((s) => s.status === 'active' || s.status === 'past_due');
  const trialing = list.filter((s) => s.status === 'trialing');
  const mix = {};
  let unmatched = 0;
  for (const s of paying.concat(trialing)) {
    const w = who(s.customer);
    if (!w.key) unmatched += 1;
    const k = w.plan || 'unmatched';
    mix[k] = mix[k] || { plan: w.plan, name: w.planName || 'Not matched to an account', count: 0, paying: 0, mrrCents: 0 };
    mix[k].count += 1;
    if (s.status !== 'trialing') { mix[k].paying += 1; mix[k].mrrCents += monthly(s); }
  }
  const good = (charges.data || []).filter((c) => c.status === 'succeeded' && c.paid);
  const renewals = [];
  for (const s of paying.concat(trialing)) {
    if (s.cancel_at_period_end) continue;
    const at = s.status === 'trialing' ? s.trial_end : periodEnd(s);
    if (!at || at < t || at > t + 30 * DAY) continue;
    renewals.push({ ...who(s.customer), date: iso(at), amountCents: perCharge(s), interval: intervalOf(s), first: s.status === 'trialing' });
  }
  renewals.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const failed = (open.data || []).filter((i) => (i.attempt_count || 0) > 0 && i.amount_remaining > 0).map((i) => ({
    ...who(i.customer), invoice: i.number || null, amountCents: i.amount_remaining, attempts: i.attempt_count, since: iso(i.created), nextAttempt: iso(i.next_payment_attempt),
  }));
  const any = list[0] || (charges.data || [])[0] || (open.data || [])[0] || null;
  return {
    connected: true, source: 'Stripe', asOf: now.toISOString(), livemode: any ? !!any.livemode : null,
    truncated: !!(subs.has_more || charges.has_more || open.has_more),
    mrrCents: paying.reduce((s, x) => s + monthly(x), 0), payingCount: paying.length,
    trialing: { count: trialing.length, cents: trialing.reduce((s, x) => s + monthly(x), 0) },
    collected30Cents: good.reduce((s, c) => s + (c.amount_captured != null ? c.amount_captured : c.amount) - (c.amount_refunded || 0), 0), collectedCount: good.length,
    refunded30Cents: (charges.data || []).reduce((s, c) => s + (c.amount_refunded || 0), 0),
    failed, renewals, unmatched,
    planMix: Object.values(mix).sort((a, b) => b.mrrCents - a.mrrCents || b.count - a.count),
    subscriptions: list.length,
  };
}

module.exports = { summary, monthly };
