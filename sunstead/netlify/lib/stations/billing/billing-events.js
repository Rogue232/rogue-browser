// D7.4 / D7.5 / D7.6 · billing exceptions, the recording half. Stripe tells us when an invoice is paid
// or fails, when a charge is refunded and when a payment is disputed. Each one becomes a `payments` row
// (the client's billing history in the admin view). A failed payment, a refund and a dispute also open a
// risk flag in the admin exception queue, oldest first. A paid invoice closes its own failed-payment flag.
//
// Read-only toward Stripe and the client: nothing here charges, refunds, cancels, responds to a dispute
// or emails a client. A failed payment and a dispute email the studio inbox once, when first seen. Those stay Nick's decision (ORCHESTRA X3).
// Decision 10 (owner, Dec 17, 2026): an invoice unpaid 14 days pauses plan services (the site and form alerts stay on), and after
// 30 days the owner gets one item to cancel. That clock is netlify/lib/dunning.js, run daily; a paid invoice lifts the pause from here.
const sb = require('../../supabase');
const { audit } = require('../../audit');

const STATION = { invoice_failed: 'D7.4', refund: 'D7.5', dispute: 'D7.6', invoice_paid: 'D7.3' };

async function accountByCustomer(customerId) {
  if (!customerId) return null;
  const rows = await sb.db('GET', `profiles?select=id,business_name,email&stripe_customer_id=eq.${encodeURIComponent(customerId)}&limit=1`);
  return rows && rows[0] ? rows[0] : null;
}
const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : new Date().toISOString());
const dollars = (c) => (c == null ? 'an amount' : `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0 })}`);

// Returns true when this call opened the item (false when it was already there).
async function flag(kind, sourceId, account, title, detail) {
  const made = await sb.db('POST', 'risk_flags?on_conflict=kind,source_id', {
    body: { kind, source_id: sourceId, business_id: account ? account.id : null, title, detail },
    prefer: 'resolution=ignore-duplicates,return=representation',
  });
  return !!(made && made.length);
}
// A failed payment and a dispute can't wait for the digest: the studio inbox is told the moment the
// item is opened (once per invoice or dispute). To the studio only; the client is never emailed here.
async function tellOwner(title, detail) {
  try {
    const mail = require('../../email');
    await mail.sendEmail({ to: mail.OWNER, from: mail.ALERT_FROM, ...mail.templates.podProblem({ title, detail, pod: 'Stripe', queued: true }) });
  } catch (e) { console.error('[billing-events] owner alert not sent:', e.message); }
}

// evt: a verified Stripe event of one of the four types below. Returns { kind } or null when not ours.
async function handle(evt) {
  const o = evt.data && evt.data.object ? evt.data.object : {};
  let kind, amount, customer, objectId = o.id, description, when = iso(o.created);
  if (evt.type === 'invoice.paid') { kind = 'invoice_paid'; amount = o.amount_paid; customer = o.customer; description = o.lines && o.lines.data && o.lines.data[0] ? o.lines.data[0].description : 'Invoice paid'; }
  else if (evt.type === 'invoice.payment_failed') { kind = 'invoice_failed'; amount = o.amount_due; customer = o.customer; description = `Payment failed${o.attempt_count ? ` (attempt ${o.attempt_count})` : ''}`; }
  else if (evt.type === 'charge.refunded') { kind = 'refund'; amount = o.amount_refunded; customer = o.customer; description = 'Refund issued'; }
  else if (evt.type === 'charge.dispute.created') { kind = 'dispute'; amount = o.amount; customer = null; description = `Dispute opened${o.reason ? `: ${String(o.reason).replace(/_/g, ' ')}` : ''}`; }
  else return null;

  // A dispute names the charge, not the customer: look the charge up through the payments we stored.
  let account = await accountByCustomer(customer);
  if (!account && kind === 'dispute' && o.charge) {
    const prior = await sb.db('GET', `payments?select=business_id&stripe_object_id=eq.${encodeURIComponent(o.charge)}&limit=1`).catch(() => []);
    if (prior && prior[0] && prior[0].business_id) account = { id: prior[0].business_id };
  }
  await sb.db('POST', 'payments?on_conflict=stripe_event_id', {
    body: { stripe_event_id: evt.id, business_id: account ? account.id : null, kind, amount_cents: amount == null ? null : amount, currency: o.currency || 'usd', stripe_object_id: objectId, description: String(description || '').slice(0, 300), occurred_at: when },
    prefer: 'resolution=ignore-duplicates,return=minimal',
  });

  const who = account && account.business_name ? account.business_name : 'A client';
  if (kind === 'invoice_failed') {
    const title = `${who}: payment of ${dollars(amount)} failed`;
    if (await flag('payment_failed', objectId, account, title, description)) await tellOwner(title, `${description}. Stripe retries on its own schedule. If it is still unpaid after 14 days their plan services pause by themselves (the site and form alerts stay on) and they are emailed; after 30 days you get an item asking whether to cancel.`);
  }
  if (kind === 'refund') await flag('refund', objectId, account, `${who}: ${dollars(amount)} refunded`, 'Check the reason and whether the plan should change.');
  if (kind === 'dispute') {
    const title = `${who}: ${dollars(amount)} disputed`, detail = `${description}. Respond in Stripe before the deadline${o.evidence_details && o.evidence_details.due_by ? ` (${iso(o.evidence_details.due_by).slice(0, 10)})` : ''}.`;
    if (await flag('dispute', objectId, account, title, detail)) await tellOwner(title, detail);
  }
  if (kind === 'invoice_paid') {
    await sb.db('PATCH', `risk_flags?kind=eq.payment_failed&source_id=eq.${encodeURIComponent(objectId)}&resolved_at=is.null`, {
      body: { resolved_at: new Date().toISOString(), resolved_by: 'stripe: invoice paid' }, prefer: 'return=minimal',
    }).catch(() => {});
    await require('../../dunning').lift(objectId).catch((e) => console.error('[billing-events] pause not lifted:', e.message));
  }
  await audit({ station: STATION[kind], kind: `billing.${kind}`, item: objectId, businessId: account ? account.id : null, outcome: 'done', payload: { id: evt.id, type: evt.type, amount }, detail: description });
  return { kind };
}

const TYPES = ['invoice.paid', 'invoice.payment_failed', 'charge.refunded', 'charge.dispute.created'];
module.exports = { handle, TYPES };
