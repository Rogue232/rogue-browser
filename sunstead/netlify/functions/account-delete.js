// Delete my account (portal Account -> Your data). Owner only. A request needs a fresh step-up; a
// cancel doesn't.
//
// POST { action: 'request', confirm: 'DELETE' }
//   The plan is cancelled at the end of the period already paid (Stripe cancel_at_period_end, so the
//   website stays up and nothing more is charged), export stays open for 30 days after that, and
//   privacy-run deletes the account 60 days after it. A confirmation email goes to the account address
//   and the owner (hello@) is told, for the domain transfer. Nothing is deleted today.
// POST { action: 'cancel' }
//   Stops a scheduled deletion. Before the plan ends, the subscription is kept going as if nothing
//   happened.
const sb = require('../lib/supabase');
const mfa = require('../lib/mfa');
const { stripeRequest } = require('../lib/stripe');
const { resolveBusiness } = require('../lib/access');
const { audit } = require('../lib/audit');
const { notify, day } = require('../lib/security-email');
const { sendEmail, OWNER } = require('../lib/email');
const { json, bearer, parseBody } = require('../lib/http');
const abuse = require('../lib/abuse');

const DAY = 86400000;
const enc = encodeURIComponent;

async function openRequest(db, businessId) {
  const rows = await db('GET', `deletion_requests?select=*&business_id=eq.${enc(businessId)}&status=eq.scheduled&limit=1`);
  return (rows && rows[0]) || null;
}

exports.handler = async (event, context, deps = {}) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await (deps.userFromToken || sb.userFromToken)(bearer(event));
  if (!user) return json(401, { error: 'signed_out' });
  const access = await resolveBusiness(user, null);
  if (!access || access.role !== 'owner') return json(403, { error: 'owner_only' });
  const profile = access.profile;
  if (profile.is_admin) return json(409, { error: 'admin_account' });
  const db = deps.db || sb.db;
  const now = deps.now || Date.now();
  const stripe = deps.stripeRequest || stripeRequest;
  const send = deps.notify || notify;
  const b = parseBody(event) || {};

  // Scheduling a deletion and taking it back each send email and touch Stripe: limited per account and
  // per connection (netlify/lib/abuse.js), counted only when the request is one that would go through.
  const limit = () => abuse.gate(event, 'account.delete', { account: user.id }, { db, now, failOpen: true, actor: user.id });

  if (b.action === 'request') {
    // Stopping a deletion is always safe; asking for one needs a fresh step-up.
    const gate = await mfa.stepUpGate(user, { db, now });
    if (gate) return json(403, gate);
    if (b.confirm !== 'DELETE') return json(400, { error: 'confirm_required' });
    const existing = await openRequest(db, user.id);
    if (existing) return json(200, { request: existing });
    const stop = await limit();
    if (stop) return stop;
    let planEnds = now;
    let hadPlan = false;
    if (profile.stripe_subscription_id) {
      try {
        const sub = await stripe('POST', `subscriptions/${enc(profile.stripe_subscription_id)}`, { cancel_at_period_end: 'true' }, process.env.STRIPE_SECRET_KEY);
        if (sub && sub.status !== 'canceled' && sub.current_period_end) { planEnds = Math.max(now, sub.current_period_end * 1000); hadPlan = true; }
      } catch (e) {
        if (e.status !== 404) {
          await audit({ station: 'ACCOUNT', kind: 'deletion.requested', outcome: 'failed', actor: user.id, businessId: user.id, detail: `Stripe cancel failed: ${e.message}` });
          return json(502, { error: 'billing_unavailable' });
        }
      }
    }
    const row = {
      business_id: user.id, user_id: user.id, email: user.email, business_name: profile.business_name || null,
      requested_at: new Date(now).toISOString(), plan_ends_at: new Date(planEnds).toISOString(),
      export_until: new Date(planEnds + 30 * DAY).toISOString(), delete_after: new Date(planEnds + 60 * DAY).toISOString(), status: 'scheduled',
    };
    const made = await db('POST', 'deletion_requests', { body: row, prefer: 'return=representation' });
    const request = (made && made[0]) || row;
    await audit({ station: 'ACCOUNT', kind: 'deletion.requested', outcome: 'done', actor: user.id, businessId: user.id, target: user.email, detail: `plan ends ${row.plan_ends_at.slice(0, 10)}; export until ${row.export_until.slice(0, 10)}; deletion ${row.delete_after.slice(0, 10)}` });
    await send(user.email, 'deletionScheduled', { business: profile.business_name, planEndsAt: row.plan_ends_at, exportUntil: row.export_until, deleteAfter: row.delete_after, hadPlan });
    await sendEmail({ to: OWNER, subject: `Account deletion requested: ${profile.business_name || user.email}`, text: `${profile.business_name || 'A client'} (${user.email}) asked to delete their account.\n\nPlan ends: ${day(row.plan_ends_at)}\nExport open until: ${day(row.export_until)}\nDeleted on: ${day(row.delete_after)} (automatically, by privacy-run)\n\nIf they have a domain with us, start the transfer back to them (Terms section 9).` }).catch(() => null);
    return json(200, { request });
  }

  if (b.action === 'cancel') {
    const existing = await openRequest(db, user.id);
    if (!existing) return json(404, { error: 'no_request' });
    const stop = await limit();
    if (stop) return stop;
    if (Date.parse(existing.plan_ends_at) > now && profile.stripe_subscription_id) {
      await stripe('POST', `subscriptions/${enc(profile.stripe_subscription_id)}`, { cancel_at_period_end: 'false' }, process.env.STRIPE_SECRET_KEY).catch(() => null);
    }
    await db('PATCH', `deletion_requests?id=eq.${enc(existing.id)}&status=eq.scheduled`, { body: { status: 'cancelled', cancelled_at: new Date(now).toISOString() }, prefer: 'return=minimal' });
    await audit({ station: 'ACCOUNT', kind: 'deletion.cancelled', outcome: 'done', actor: user.id, businessId: user.id, target: user.email, detail: 'cancelled by the owner' });
    await send(user.email, 'deletionCancelled');
    return json(200, { ok: true });
  }

  return json(400, { error: 'unknown_action' });
};
