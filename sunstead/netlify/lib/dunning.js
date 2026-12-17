// Unpaid invoices (owner, Dec 17, 2026; Terms section 3, "If a payment fails").
//
//   day 14 unpaid   plan services pause by themselves: small updates, the monthly report and, on Front
//                   Desk, call answering. The website and the form alerts stay on. The client gets one
//                   email (pack H1, servicesPaused). A Front Desk line is paused by hand, so the owner
//                   gets one item to do it.
//   day 30 unpaid   one item in the owner's exception queue. The plan "may be cancelled": only the
//                   owner cancels it, with one confirmed press (admin-client, action dunning_cancel).
//   paid            the pause lifts and both items close, at once from the Stripe webhook and again by
//                   this run in case the webhook was missed.
//
// The clock is the first time Stripe reported the invoice failed (`payments`, kind invoice_failed). An
// invoice counts as paid once an invoice_paid row carries the same Stripe id. A complimentary account
// has no invoices and is never touched. Nothing here charges, refunds or cancels.
const sb = require('./supabase');
const { audit } = require('./audit');
const pack = require('./email-pack');
const mailer = require('./mailer');
const { raiseFlag, settleFlag } = require('./fleet-pods');

const PAUSE_DAYS = 14;
const CANCEL_DAYS = 30;
const DAY = 86400000;
const enc = encodeURIComponent;
const noColumn = (e) => /services_paused/i.test(String((e && e.message) || ''));
const SOURCES = { cancel: (inv) => `dunning:${inv}`, line: (inv) => `dunning-line:${inv}` };

const paused = (profile) => !!(profile && profile.services_paused_at);
// What a paused client is told where a paused service would have been.
const PAUSED_MESSAGE = 'Your plan services are paused until your open invoice is paid. Your website and form alerts are still on. Pay the invoice in Plan & billing and this comes back.';

// Every invoice that failed and has not been paid since: [{ invoice, businessId, amountCents, failedAt }].
async function unpaid({ db = sb.db, now = Date.now() } = {}) {
  const since = new Date(now - 200 * DAY).toISOString();
  const rows = (await db('GET', `payments?select=business_id,kind,amount_cents,stripe_object_id,occurred_at&kind=in.(invoice_failed,invoice_paid)&occurred_at=gte.${enc(since)}&order=occurred_at.asc&limit=5000`)) || [];
  const by = new Map();
  for (const r of rows) {
    if (!r.stripe_object_id) continue;
    const cur = by.get(r.stripe_object_id) || { invoice: r.stripe_object_id, businessId: null, amountCents: null, failedAt: null, paid: false };
    if (r.kind === 'invoice_paid') cur.paid = true;
    else {
      if (!cur.failedAt) cur.failedAt = r.occurred_at;
      cur.amountCents = r.amount_cents;
      cur.businessId = cur.businessId || r.business_id;
    }
    by.set(r.stripe_object_id, cur);
  }
  return [...by.values()].filter((i) => i.failedAt && !i.paid && i.businessId);
}

// The pause lifts: the invoice was paid. Called by the Stripe webhook's invoice.paid and by run().
async function lift(invoice, { db = sb.db, now = Date.now(), by = 'stripe: invoice paid' } = {}) {
  let lifted = 0;
  try {
    const rows = (await db('PATCH', `profiles?services_paused_invoice=eq.${enc(invoice)}&services_paused_at=not.is.null`, { body: { services_paused_at: null, services_paused_invoice: null }, prefer: 'return=representation' })) || [];
    lifted = rows.length;
    for (const p of rows) await audit({ station: 'BILLING', kind: 'billing.services_resumed', outcome: 'done', businessId: p.id, item: invoice, detail: 'The open invoice was paid, so plan services are back on.' });
  } catch (e) { if (!noColumn(e)) console.error('[dunning] lift', e.message); }
  await settleFlag(db, { sourceId: SOURCES.cancel(invoice), by, now });
  await settleFlag(db, { sourceId: SOURCES.line(invoice), by, now });
  return { lifted };
}

// The daily run. Returns { unpaid, paused, flagged, lifted, held }.
async function run({ now = Date.now(), db = sb.db, send = mailer.send, sendEmail } = {}) {
  const out = { unpaid: 0, paused: 0, flagged: 0, lifted: 0, held: 0 };
  let open;
  try { open = await unpaid({ db, now }); } catch (e) { return { ...out, skipped: `payments could not be read: ${e.message}` }; }
  out.unpaid = open.length;

  for (const inv of open) {
    const days = Math.floor((now - Date.parse(inv.failedAt)) / DAY);
    if (days < PAUSE_DAYS) continue;
    const [p] = (await db('GET', `profiles?select=*&id=eq.${enc(inv.businessId)}&limit=1`)) || [];
    if (!p || p.account_type === 'comp' || p.plan_status !== 'active' || !p.plan) continue;
    if (!('services_paused_at' in p)) return { ...out, skipped: 'migration-legal-dec17.sql has not been run' };
    const name = p.business_name || p.email || 'A client';
    const cancelDate = pack.day(new Date(Date.parse(inv.failedAt) + CANCEL_DAYS * DAY).toISOString());

    if (!p.services_paused_at) {
      await db('PATCH', `profiles?id=eq.${enc(p.id)}&services_paused_at=is.null`, { body: { services_paused_at: new Date(now).toISOString(), services_paused_invoice: inv.invoice }, prefer: 'return=minimal' });
      out.paused += 1;
      await audit({ station: 'BILLING', kind: 'billing.services_paused', outcome: 'done', businessId: p.id, item: inv.invoice, detail: `Invoice unpaid ${days} days: plan services paused. The website and form alerts stay on.` });
      const fields = { first: p.owner_first_name, amount: pack.money(inv.amountCents), invoice_date: pack.day(inv.failedAt), paused_list: pack.pausedList(p.plan), cancel_date: cancelDate };
      const r = await send('servicesPaused', { to: p.email, fields, eventKey: `paused:${inv.invoice}`, businessId: p.id, db, ...(sendEmail ? { sendEmail } : {}) }).catch((e) => ({ status: 'failed', error: e.message }));
      if (r && r.status === 'held') out.held += 1;
      if (p.plan === 'front_desk') {
        await raiseFlag(db, { sourceId: SOURCES.line(inv.invoice), businessId: p.id, tier: 'today', now,
          title: `${name}: pause the phone line (invoice unpaid ${PAUSE_DAYS} days)`,
          detail: `Their invoice of ${pack.money(inv.amountCents) || 'an amount'} has been unpaid since ${pack.day(inv.failedAt)}. Their other plan services paused by themselves and they were emailed. The phone line is paused by hand: set it in their Front Desk line state. This item closes when the invoice is paid.` });
      }
    }
    if (days >= CANCEL_DAYS) {
      const res = await raiseFlag(db, { sourceId: SOURCES.cancel(inv.invoice), businessId: p.id, tier: 'today', now,
        title: `${name}: invoice unpaid ${CANCEL_DAYS} days. Cancel the plan?`,
        detail: `Their invoice of ${pack.money(inv.amountCents) || 'an amount'} first failed on ${pack.day(inv.failedAt)} and is still unpaid. Under the terms the plan may be cancelled now. Nothing is cancelled by itself: open their page and press "Cancel for non-payment", or leave it and this item stays open until the invoice is paid.` });
      if (res && res.created) out.flagged += 1;
    }
  }

  // The net under the webhook: a pause whose invoice is no longer unpaid lifts here.
  try {
    const still = new Set(open.map((i) => i.invoice));
    const rows = (await db('GET', 'profiles?select=id,services_paused_invoice&services_paused_at=not.is.null&limit=500')) || [];
    for (const p of rows) if (p.services_paused_invoice && !still.has(p.services_paused_invoice)) out.lifted += (await lift(p.services_paused_invoice, { db, now, by: 'daily billing run: invoice paid' })).lifted;
  } catch (e) { if (!noColumn(e)) console.error('[dunning] sweep', e.message); }
  return out;
}

// The open invoice behind a pause or a 30-day item, for the owner's cancel action.
async function openFor(profileId, { db = sb.db, now = Date.now() } = {}) {
  const list = (await unpaid({ db, now })).filter((i) => i.businessId === profileId).map((i) => ({ ...i, days: Math.floor((now - Date.parse(i.failedAt)) / DAY) }));
  return list.sort((a, b) => b.days - a.days)[0] || null;
}

module.exports = { run, lift, unpaid, openFor, paused, PAUSED_MESSAGE, PAUSE_DAYS, CANCEL_DAYS, SOURCES };
