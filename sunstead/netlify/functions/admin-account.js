// Owner-only account actions:
//  comp   — create and activate a complimentary (friends & family) account with no payment
//  set    — set plan, plan status, account type, or locked rate by hand
//  link   — attach an unmatched Stripe payment to an account, then apply it
//  clear_lock — end a sign-in pause now (Admin -> Security)
//  reset_mfa  — remove a client's authenticator and backup codes, for an owner who lost both phone and
//               codes; they sign in with their password and set two-step up again. Emails the owner.
//  admin_mfa  — the admin two-step requirement, on or off. Turning it on needs this admin's own two-step
//               on, this session to have the code, and saved backup codes, so nobody is locked out.
//  ip_block / ip_unblock — the block list (Admin -> Security). A blocked connection gets 403 from sign-in,
//               password reset, signup and the preview link. An admin can't block the connection they
//               are on. Both are written to the audit log.
//  suspect_remove — delete an account the new-account check flagged. Only an account with an open flag,
//               no plan, no payments and no admin rights; the caller must send the account's email back.
//  suspect_real   — the flagged account is a real person: close the flag and send the welcome that was held.
const sb = require('../lib/supabase');
const { PLANS, identify } = require('../lib/catalog');
const { applyPaidCheckout } = require('../lib/apply');
const { json, bearer, parseBody } = require('../lib/http');
const { audit } = require('../lib/audit');

const site = () => (process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, '');

// Admins only (and, once the owner turns the requirement on, only with the two-step code entered):
// admin-data.adminGate, below.

// The open "new account to check" flag for one account, or null.
async function suspectFlag(db, id) {
  const rows = await db('GET', `risk_flags?select=id,source_id,detail&kind=eq.other&source_id=eq.${encodeURIComponent(`fake:${id}`)}&resolved_at=is.null&limit=1`);
  return (rows && rows[0]) || null;
}
const closeFlag = (db, flag, by) => db('PATCH', `risk_flags?id=eq.${encodeURIComponent(flag.id)}`, { body: { resolved_at: new Date().toISOString(), resolved_by: by }, prefer: 'return=minimal' });

exports.handler = async (event, context, deps = {}) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const gate = await (deps.adminGate || require('../lib/admin-data').adminGate)(bearer(event));
  const admin = gate.admin;
  if (!admin) return json(403, { error: 'Not allowed.', reason: gate.reason });
  const body = parseBody(event) || {};

  if (body.action === 'comp') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(422, { error: 'Enter a valid email address.' });
    const plan = PLANS[body.plan];
    if (!plan) return json(422, { error: 'Pick a plan.' });
    const rate = Number.isFinite(Number(body.rate_dollars)) ? Math.round(Number(body.rate_dollars) * 100) : plan.cents;
    // Tell the new-account webhook this one is ours (netlify/lib/fake-account.js).
    await require('../lib/fake-account').mark(sb.db, email);
    try {
      await sb.inviteUser(email, {
        business_name: String(body.business || '').slice(0, 120),
        owner_first_name: String(body.first || '').slice(0, 60),
        comp: 'true',
      }, `${site()}/portal/reset.html`);
    } catch (e) {
      return json(409, { error: `${e.message}. If this client already has an account, use "Set plan" on their record instead.` });
    }
    const rows = await sb.db('GET', `profiles?select=*&email=ilike.${encodeURIComponent(email)}`);
    const profile = rows && rows[0];
    if (!profile) return json(500, { error: 'The account was invited but its profile didn\'t appear. Check the profiles table.' });
    const updated = await sb.updateProfile(profile.id, {
      account_type: 'comp', plan: plan.key, plan_status: 'active', locked_rate_cents: rate,
      pending_plan: null,
    });
    await audit({ station: 'ADMIN', kind: 'account.comp', actor: admin.email, businessId: profile.id, target: email, outcome: 'done', payload: { plan: plan.key, rate }, detail: `Complimentary ${plan.name} account at $${rate / 100}/mo` });
    return json(200, { ok: true, account: updated });
  }

  if (body.action === 'set') {
    const patch = {};
    if (body.plan === null || PLANS[body.plan]) patch.plan = body.plan;
    if (['none', 'pending', 'active', 'inactive'].includes(body.plan_status)) patch.plan_status = body.plan_status;
    if (['free', 'paid', 'comp'].includes(body.account_type)) patch.account_type = body.account_type;
    if (body.locked_rate_dollars !== undefined && body.locked_rate_dollars !== '') {
      patch.locked_rate_cents = Math.round(Number(body.locked_rate_dollars) * 100);
    }
    if (!body.account_id) return json(422, { error: 'Pick a client first.' });
    const before = await sb.getProfile(body.account_id);
    const updated = await sb.updateProfile(body.account_id, patch);
    const changes = Object.keys(patch).filter((k) => !before || before[k] !== patch[k]).map((k) => `${k}: ${before ? before[k] : '?'} → ${patch[k]}`);
    await audit({ station: 'ADMIN', kind: 'account.set', actor: admin.email, businessId: body.account_id, outcome: 'done', payload: patch, detail: changes.join('; ') || 'No change' });
    return json(200, { ok: true, account: updated });
  }

  if (body.action === 'link') {
    const rows = await sb.db('GET', `unmatched_payments?select=*&id=eq.${encodeURIComponent(body.payment_id)}`);
    const pay = rows && rows[0];
    if (!pay || pay.resolved_account_id) return json(404, { error: 'That payment is already matched or no longer exists.' });
    // Recognised by the Payment Link or Price stored with the payment (never the amount). A payment that
    // came in before its product's IDs were filled in netlify/lib/stripe-ids.js matches once they are.
    const payload = pay.payload || {};
    const product = identify({ mode: pay.mode, paymentLinkId: payload.payment_link, priceId: payload.price_id });
    if (!product) return json(422, { error: 'We can\'t tell which Sunstead product this payment was for (its payment link and price aren\'t in the Stripe ID list). Set the plan by hand instead.' });
    await applyPaidCheckout({
      accountId: body.account_id,
      product,
      amountCents: pay.amount_cents,
      mode: pay.mode,
      customerId: pay.payload && pay.payload.customer,
      subscriptionId: pay.payload && pay.payload.subscription,
      nextBillingDate: null,
    });
    await sb.db('PATCH', `unmatched_payments?id=eq.${encodeURIComponent(pay.id)}`, {
      body: { resolved_account_id: body.account_id }, prefer: 'return=minimal',
    });
    await audit({ station: 'ADMIN', kind: 'payment.linked', actor: admin.email, businessId: body.account_id, item: pay.id, outcome: 'done', payload: { mode: pay.mode, amount_cents: pay.amount_cents }, detail: `Unmatched ${pay.mode} payment linked and applied` });
    return json(200, { ok: true });
  }

  if (body.action === 'clear_lock') {
    const key = String(body.lock_key || '');
    if (!/^(acct:[0-9a-f]{64}|ip:[0-9a-fA-F:.]{3,64})$/.test(key)) return json(422, { error: 'Pick a pause to clear.' });
    await require('../lib/auth-guard').clear(sb.db, key, admin.email);
    await audit({ station: 'ADMIN', kind: 'auth.unlocked', actor: admin.email, target: key.startsWith('ip:') ? key.slice(3) : 'an account', outcome: 'done', detail: 'sign-in pause cleared by an admin' });
    return json(200, { ok: true });
  }

  if (body.action === 'reset_mfa') {
    const gotrue = require('../lib/gotrue');
    const mfa = require('../lib/mfa');
    const id = String(body.account_id || '');
    const target = await sb.getProfile(id);
    if (!target) return json(404, { error: 'That account no longer exists.' });
    if (target.is_admin) return json(422, { error: 'Admin accounts reset their own two-step sign-in.' });
    const listed = await gotrue.adminListFactors(id);
    const factors = (listed.data && (listed.data.factors || listed.data)) || [];
    for (const f of [].concat(factors)) {
      const d = await gotrue.adminDeleteFactor(id, f.id);
      if (d.error && d.status !== 404) return json(502, { error: 'Supabase didn\'t remove the authenticator. Try again in a minute.' });
    }
    await mfa.deleteBackupCodes(id);
    await audit({ station: 'ADMIN', kind: 'mfa.reset_by_admin', actor: admin.email, businessId: id, target: target.email, outcome: 'done', detail: `${[].concat(factors).length} authenticator(s) removed; backup codes cleared` });
    await require('../lib/security-email').notify(target.email, 'mfaOff');
    return json(200, { ok: true });
  }

  if (body.action === 'admin_mfa') {
    const mfa = require('../lib/mfa');
    const on = body.value === 'on';
    if (on) {
      const left = gate.user && gate.user.mfa_enrolled ? await mfa.backupCodesLeft(gate.user.id) : 0;
      if (!gate.user || !gate.user.mfa_enrolled || gate.user.aal !== 'aal2' || left < 1) {
        return json(409, { error: 'Turn on two-step sign-in for your own account first, sign in with the code, and save your backup codes. Then turn this on.' });
      }
    }
    await sb.db('POST', 'app_settings?on_conflict=key', { body: { key: 'admin_mfa_required', value: on ? 'on' : 'off', updated_at: new Date().toISOString(), updated_by: admin.email }, prefer: 'resolution=merge-duplicates,return=minimal' });
    await audit({ station: 'ADMIN', kind: 'settings.admin_mfa', actor: admin.email, outcome: 'done', detail: `admin two-step requirement turned ${on ? 'on' : 'off'}` });
    return json(200, { ok: true, value: on ? 'on' : 'off' });
  }

  if (body.action === 'ip_block' || body.action === 'ip_unblock') {
    const abuse = require('../lib/abuse');
    const db = deps.db || sb.db;
    const ip = abuse.cleanIp(body.ip);
    if (!ip) return json(422, { error: 'Enter one address, like 203.0.113.7.' });
    try {
      if (body.action === 'ip_block') {
        const mine = abuse.cleanIp(require('../lib/auth-guard').clientIp(event));
        if (mine && mine === ip) return json(409, { error: 'That is the connection you are on right now. Blocking it would lock you out.' });
        const row = await abuse.block(db, ip, { by: admin.email, reason: body.reason });
        await audit({ station: 'ADMIN', kind: 'ip.blocked', actor: admin.email, target: ip, outcome: 'done', detail: row.reason || 'no reason given' });
        return json(200, { ok: true, ip });
      }
      const lifted = await abuse.unblock(db, ip, { by: admin.email });
      if (!lifted) return json(404, { error: 'That address isn\'t blocked.' });
      await audit({ station: 'ADMIN', kind: 'ip.unblocked', actor: admin.email, target: ip, outcome: 'done', detail: 'block lifted by an admin' });
      return json(200, { ok: true, ip });
    } catch (e) {
      console.error('admin-account', body.action, e.message);
      return json(502, { error: 'The block list didn\'t save. If the Dec 13 database update hasn\'t run yet, run it first.' });
    }
  }

  if (body.action === 'suspect_remove' || body.action === 'suspect_real') {
    const db = deps.db || sb.db;
    const id = String(body.account_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json(422, { error: 'Pick an account first.' });
    const target = await (deps.getProfile || sb.getProfile)(id);
    if (!target) return json(404, { error: 'That account no longer exists.' });
    const flag = await suspectFlag(db, id);
    if (!flag) return json(409, { error: 'That account isn\'t waiting for a check any more.' });

    if (body.action === 'suspect_real') {
      await closeFlag(db, flag, admin.email);
      let welcome = 'not needed';
      if (target.account_type === 'free' && !target.stripe_customer_id) {
        const pack = require('../lib/email-pack');
        const sent = await (deps.mailer || require('../lib/mailer')).send('welcomeFree', { to: target.email, fields: { first: target.owner_first_name, business_suffix: pack.businessSuffix(target.business_name) }, eventKey: `welcome:${id}`, businessId: id });
        welcome = sent.status;
      }
      await audit({ station: 'ADMIN', kind: 'account.suspect_cleared', actor: admin.email, businessId: id, target: target.email, outcome: 'done', detail: `marked as a real account; welcome email: ${welcome}` });
      return json(200, { ok: true, welcome });
    }

    // Removal deletes a sign-in, so it is fenced: never an admin, never an account with a plan or a
    // payment, and the caller repeats the account's email so a stale screen can't remove the wrong one.
    if (target.is_admin) return json(422, { error: 'An owner account can\'t be removed here.' });
    if (target.stripe_customer_id || target.account_type !== 'free' || target.plan || !['none', null, undefined, ''].includes(target.plan_status)) {
      return json(409, { error: 'That account has a plan or a payment on it, so it isn\'t removed here. Open the client and decide there.' });
    }
    if (String(body.confirm_email || '').trim().toLowerCase() !== String(target.email || '').trim().toLowerCase()) {
      return json(422, { error: 'The email didn\'t match the account. Reload and try again.' });
    }
    try {
      await (deps.deleteBusiness || require('../lib/account-data').deleteBusiness)(id);
    } catch (e) {
      console.error('admin-account suspect_remove', e.message);
      await audit({ station: 'ADMIN', kind: 'account.suspect_removed', actor: admin.email, businessId: id, target: target.email, outcome: 'failed', detail: String(e.message).slice(0, 200) });
      return json(502, { error: 'The account wasn\'t removed. Try again in a minute.' });
    }
    await closeFlag(db, flag, admin.email).catch(() => {});
    await audit({ station: 'ADMIN', kind: 'account.suspect_removed', actor: admin.email, target: target.email, outcome: 'done', detail: `flagged account removed (${String(flag.detail || '').slice(0, 200)})` });
    return json(200, { ok: true });
  }

  return json(422, { error: 'Unknown action.' });
};
