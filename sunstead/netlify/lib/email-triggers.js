// When each approved email goes out, and the facts it is filled from.
//
// The texts are in email-pack.js and never change here. This file answers two questions for each:
// "has its moment come?" and "what does this client's record say?". Every amount, date and sentence
// is read from the record: the locked rate, trial_ends_at, the build fee that was paid, how the
// domain is held. A fact that isn't on record is left empty, and the mailer then HOLDS the email and
// flags it (never a blank, never a guess).
//
// Class 1 only. These emails state facts after the event. Nothing here opens a price, refund or
// cancellation conversation with a client: when a client writes about cancelling, F12 tells the
// owner and nothing answers the client. F5-C is never chosen by code.
const sb = require('./supabase');
const mail = require('./email');
const pack = require('./email-pack');
const mailer = require('./mailer');
const tiers = require('./tiers');
const { audit } = require('./audit');
const catalog = require('./catalog');
const { EXTRAS } = catalog;
const P = require('../../portal/lib/plan-core.js');

const HOUR = 3600000, DAY = 86400000;
const enc = encodeURIComponent;
const text = (v) => (v == null ? '' : String(v)).trim();
const INTAKE = [
  ['logo', 'Your logo, if you have one'],
  ['photos', 'Photos of your work'],
  ['services', 'Your services list and the areas you serve'],
];
// A message that is about leaving or money back: the owner hears at once, nothing replies.
const CANCEL_WORDS = /\b(cancel(?:s|led|ed|ling|ing|lation|ation)?|refund(?:s|ed|ing)?|money back|charge ?back|close my account|stop (?:my|the|our) (?:plan|service|subscription|billing))\b/i;

/* ------------------------------------------------------------------ reading the record */
const one = async (db, path) => ((await db('GET', path).catch(() => null)) || [])[0] || null;
const many = async (db, path) => (await db('GET', path).catch(() => null)) || [];
const setupOf = (db, id) => one(db, `client_setup?select=*&business_id=eq.${id}&limit=1`);
const profileOf = (db, id) => one(db, `profiles?select=*&id=eq.${id}&limit=1`);
const paidPreview = (db, id) => one(db, `previews?select=*&business_id=eq.${id}&status=eq.paid&order=paid_at.desc&limit=1`);

const first = (p) => text(p && p.owner_first_name);
const tier = (p) => P.tier(p);
const rate = (p) => (p && Number(p.locked_rate_cents) > 0 ? pack.money(p.locked_rate_cents) : null);
const annual = (p) => (p && Number(p.locked_rate_cents) > 0 ? pack.money(Number(p.locked_rate_cents) * catalog.ANNUAL_MULTIPLE) : null);
const setupFee = (p) => pack.money(p && p.setup_fee_cents != null ? p.setup_fee_cents : null);
const BUILD_KEY = { 'one-pager': 'one_pager_launch', website: 'website_launch' };
// A plan that starts with a free month (the catalog says which), sold today or carried from before.
const hasFreeMonth = (t) => !!(catalog.PLANS[t] && catalog.PLANS[t].kind === 'plan' && catalog.PLANS[t].freeMonth);
const buildType = (p, preview) => {
  if (p && pack.BUILD_TYPES.includes(p.build_type)) return p.build_type;
  const b = preview && preview.build;
  return b === 'one_pager_launch' ? 'one-pager' : b === 'website_launch' ? 'website' : null;
};
// How the domain is held. A client with no domain on record has none involved.
const domainHold = (p, preview) => {
  if (!text(p && p.domain) && !text(preview && preview.domain)) return 'none';
  if (p && p.domain_hold) return p.domain_hold;
  if (preview && preview.domain_mode === 'register') return 'sunstead_registered';
  if (preview && preview.domain_mode === 'own') return 'client_owned';
  return null;
};
const domainOf = (p, preview) => text(p && p.domain) || text(preview && preview.domain);
const siteAddress = (p, setup) => text(setup && setup.site_url) || (setup && setup.domain_connected_at && text(p.domain) ? `https://${text(p.domain).replace(/^https?:\/\//, '')}` : '');

/* ------------------------------------------------------------------ fields for each text */
// Each returns the fields for one template from the record as it is now. Used for the first send
// and for every retry of a held one. `kept` is what the held row stored (an owner's decision, a
// title someone typed).
const BUILDERS = {
  async F1({ account, db }) {
    const preview = await paidPreview(db, account.id);
    const hold = domainHold(account, preview);
    const mode = hold === 'sunstead_registered' ? 'register' : hold === 'client_owned' ? 'own' : null;
    const bt = buildType(account, preview);
    return { first: first(account), domain_line: pack.f1Domain(mode, domainOf(account, preview)), build_type: bt, review_days: pack.reviewDays(bt), free_month_line: pack.freeMonthLine(tier(account)) };
  },
  async B1({ account, db }) {
    const preview = await paidPreview(db, account.id);
    const bt = buildType(account, preview);
    return { first: first(account), build_type: bt, build_only_fee: pack.money(account.build_fee_cents), review_days: pack.reviewDays(bt) };
  },
  async B2({ account, setup, db }) {
    return { first: first(account), build_type: buildType(account, await paidPreview(db, account.id)), review_link: text(setup && setup.review_url), files_delivery_link: text(setup && setup.files_url) };
  },
  async B3({ account, setup, db }) {
    return { first: first(account), build_type: buildType(account, await paidPreview(db, account.id)), files_delivery_link: text(setup && setup.files_url) };
  },
  async F2({ account, setup, db }) {
    const missing = missingIntake(account, setup, await paidPreview(db, account.id));
    return { first: first(account), missing_items: missing.map((m) => `- ${m}`).join('\n') };
  },
  async F3({ account, setup, db }) {
    const preview = await paidPreview(db, account.id);
    return { first: first(account), domain: domainOf(account, preview), domain_step: pack.domainStep(domainHold(account, preview), domainOf(account, preview)), guide_link: text(setup && setup.dns_guide_url) };
  },
  async F3R({ account, setup }) {
    return { first: first(account), guide_link: text(setup && setup.dns_guide_url) };
  },
  async F4({ account, setup }) {
    const t = tier(account);
    const interval = account.billing_interval === 'year' ? 'year' : 'month';
    let line = null;
    if (t === 'front_desk') {
      // True only once the phone line is live and Stripe has given the next charge its date.
      if (setup && setup.front_desk_status === 'live') line = pack.firstChargeLine({ plan: t, monthly_rate: rate(account), setup_fee: setupFee(account), next_charge_date: pack.day(account.next_billing_date) });
    } else if (t && account.trial_ends_at && Date.parse(account.trial_ends_at) > Date.now()) {
      line = pack.firstChargeLine({ plan: t, interval, monthly_rate: rate(account), annual_amount: annual(account), trial_end_date: pack.day(account.trial_ends_at) });
    }
    return { first: first(account), business: text(account.business_name), site_address: siteAddress(account, setup), first_charge_line: line };
  },
  async trialEnding({ account }) {
    return { first: first(account), trial_end_date: pack.day(account.trial_ends_at), monthly_rate: rate(account) };
  },
  async F5A({ account, db }) {
    const facts = await cancelFacts(account, db);
    return {
      first: first(account), end_date: pack.day(account.cancel_effective_at),
      files_line: pack.filesLine({ unlocked: facts.files ? facts.files.unlocked : null, files_balance: facts.files && pack.money(facts.files.remainingCents), files_offer_expiry_date: facts.filesExpiry }),
      domain_line: facts.domainLine, balance_line: pack.balanceLine(facts.openInvoice),
    };
  },
  async F5B({ account, db }) {
    const facts = await cancelFacts(account, db);
    return {
      first: first(account), refund_amount: facts.refund && facts.refund.amount, refund_date: facts.refund && facts.refund.date,
      charge_status_line: pack.chargeStatusLine('F5B', { plan: tier(account), end_date: pack.day(account.cancel_effective_at), setup_fee: setupFee(account) }),
      files_line: pack.filesLine({ unlocked: facts.files ? facts.files.unlocked : null, files_balance: facts.files && pack.money(facts.files.remainingCents), files_offer_expiry_date: facts.filesExpiry }),
      domain_line: facts.domainLine,
    };
  },
  async F5C({ account, db }) {
    const facts = await cancelFacts(account, db);
    return {
      first: first(account), refund_amount: facts.refund && facts.refund.amount, refund_date: facts.refund && facts.refund.date,
      charge_status_line: pack.chargeStatusLine('F5C', { plan: tier(account), end_date: pack.day(account.cancel_effective_at), setup_fee: setupFee(account) }),
      domain_line: facts.domainLine,
    };
  },
  async F5D({ account, db, kept }) {
    const facts = await cancelFacts(account, db, { neverLive: true });
    // The money sentence: a refund that was issued is a fact; "no refund" is the owner's decision.
    const refund = facts.refund ? pack.refundLine({ refund_amount: facts.refund.amount, refund_date: facts.refund.date }) : '';
    const none = !refund && kept && kept.no_refund === true ? pack.noRefundLine({ build_fee_amount: pack.money(account.build_fee_cents), build_fee_date: pack.day(account.build_fee_paid_at) }) : '';
    return { first: first(account), refund_line: refund || '', no_refund_line: none || '', domain_line: facts.domainLine, no_refund: !!(kept && kept.no_refund) };
  },
  async F8({ account, setup, db }) {
    return { first: first(account), domain: domainOf(account, await paidPreview(db, account.id)), renewal_date: pack.day(setup && setup.domain_renews_at) };
  },
  async F9({ account }) {
    return { first: first(account), renewal_date: pack.day(account.next_billing_date), annual_amount: annual(account), monthly_rate: rate(account) };
  },
};

function missingIntake(account, setup, preview) {
  const got = (setup && setup.intake) || {};
  const list = INTAKE.filter(([k]) => !got[k]).map(([, words]) => words);
  if (!domainOf(account, preview) && !got.domain) list.push('The domain you want for your site');
  return list;
}

// What the record says about a cancellation: the refund (if one was issued), an unpaid invoice, the
// files balance (what is left to pay before the site files unlock), the 60-day files date and the
// domain sentence.
async function cancelFacts(account, db, { neverLive = false } = {}) {
  const preview = await paidPreview(db, account.id);
  const pays = await many(db, `payments?select=kind,amount_cents,occurred_at,stripe_object_id&business_id=eq.${account.id}&order=occurred_at.asc&limit=500`);
  const since = account.build_fee_paid_at ? Date.parse(account.build_fee_paid_at) : 0;
  const refunds = pays.filter((p) => p.kind === 'refund' && Number(p.amount_cents) > 0 && Date.parse(p.occurred_at) >= since);
  const last = refunds[refunds.length - 1];
  const refund = last ? { amount: pack.money(last.amount_cents), date: pack.day(last.occurred_at) } : null;
  const paidIds = new Set(pays.filter((p) => p.kind === 'invoice_paid').map((p) => p.stripe_object_id));
  const failed = pays.filter((p) => p.kind === 'invoice_failed' && !paidIds.has(p.stripe_object_id));
  const open = failed[failed.length - 1];
  const openInvoice = open ? { amount: pack.money(open.amount_cents), invoice_date: pack.day(open.occurred_at) } : null;
  // The files rule (owner, Dec 16, 2026): the files unlock once the build fee kept and the plan charges
  // paid have reached the build-only price (catalog.filesBalance). Plan charges are the paid invoices
  // at or after the day billing began: the build fee's own invoice, and a setup fee charged with it,
  // come before that day and are counted once, as the build fee, or not at all. A free month has no
  // invoice. A refund comes off what was paid. files is null when the build isn't on record, and the
  // email that needs it is then held and flagged.
  const start = billingStart(account, tier(account) === 'front_desk' ? await setupOf(db, account.id) : null);
  const planPaid = start == null ? 0 : pays.filter((p) => p.kind === 'invoice_paid' && Number(p.amount_cents) > 0 && Date.parse(p.occurred_at) >= start - HOUR)
    .reduce((n, p) => n + Number(p.amount_cents), 0);
  const refunded = refunds.reduce((n, p) => n + Number(p.amount_cents), 0);
  const build = BUILD_KEY[buildType(account, preview)];
  const buildFee = Math.max(0, Number(account.build_fee_cents) || 0);
  const extraPages = !build ? 0 : preview && preview.build === build ? Math.max(0, Number(preview.extra_pages) || 0)
    : Math.max(0, Math.round((buildFee - catalog.BUILDS[build].cents) / catalog.EXTRAS.extra_page.cents));
  // A build-only purchase already paid the build-only price: nothing to unlock later.
  const files = !build || !account.build_fee_paid_at ? null
    : catalog.filesBalance({ build, extraPages, buildPaidCents: Math.max(0, buildFee + planPaid - refunded), planPaidCents: 0 });
  const filesExpiry = account.cancelled_at ? pack.day(Date.parse(account.cancelled_at) + catalog.FILES_WINDOW_DAYS * DAY) : null;
  return { refund, openInvoice, files, filesExpiry, domainLine: pack.domainLine(domainHold(account, preview), domainOf(account, preview), { neverLive }) };
}
// When the plan's own billing began: the end of the free month, or the day the
// phone line went live (Front Desk, which has no free month).
function billingStart(account, setup) {
  if (tier(account) === 'front_desk') return setup && setup.front_desk_live_at ? Date.parse(setup.front_desk_live_at) : null;
  return account.trial_ends_at ? Date.parse(account.trial_ends_at) : null;
}

// One key per cancellation, the same whoever reports it (the button, Stripe, a retry).
const stamp = (v) => new Date(Date.parse(v)).toISOString();
const cancelKey = (account) => `cancel:${account.id}:${stamp(account.cancelled_at)}`;

/* ------------------------------------------------------------------ sending */
// Builds the fields from the record and hands them to the mailer. opts: { eventKey, kept, scheduled }.
async function fire(id, account, { eventKey, kept = null, scheduled = false, db = sb.db, sendEmail = mail.sendEmail, setup } = {}) {
  if (!account) return { status: 'none', why: 'no account' };
  if (setup === undefined) setup = await setupOf(db, account.id);
  const fields = await BUILDERS[id]({ account, setup, db, kept });
  return mailer.send(id, { to: account.email, fields, eventKey, businessId: account.id, scheduled, db, sendEmail });
}

// A held (or failed) email, tried again with the record as it is now.
async function retry(row, { db = sb.db, sendEmail = mail.sendEmail, scheduled = false } = {}) {
  const account = row.business_id ? await profileOf(db, row.business_id) : null;
  if (BUILDERS[row.template]) {
    if (!account) return { status: 'none', why: 'the client no longer exists' };
    // The free-month reminder and the site-live email have conditions of their own (annual billing,
    // a paid plan, a date still ahead): they go back through them, never straight to the text.
    if (row.template === 'trialEnding') {
      const key = account.trial_ends_at ? `trialend:${account.id}:${new Date(Date.parse(account.trial_ends_at)).toISOString()}` : null;
      if (key !== row.event_key) { await mailer.dismiss(row.id, 'the charge date changed', { db }); return { status: 'none', why: 'the charge date changed' }; }
      return trialEnding(account, { db, sendEmail, scheduled });
    }
    if (row.template === 'F4') return siteLive(account, { db, sendEmail, scheduled });
    return fire(row.template, account, { eventKey: row.event_key, kept: row.fields || null, scheduled, db, sendEmail });
  }
  // A text about one event (a request, a message): what was typed is kept on the row; the name and
  // address come fresh from the record.
  const fields = { ...(row.fields || {}) };
  if (account) fields.first = first(account);
  return mailer.send(row.template, { to: (account && account.email) || row.to_email, fields, eventKey: row.event_key, businessId: row.business_id, scheduled, db, sendEmail });
}

/* ------------------------------------------------------------------ the moments */
// After a paid checkout. launch: 'ready' (the preview goes live within the hour: the next email is
// F4, at go-live) or 'mockup' (the finished site comes for review: F1 says what we need). A build
// with no plan gets B1. Returns the mailer's result, or { status: 'none' }.
async function afterPayment(account, { sessionId, launch, filesOnly, hasPlan }, deps = {}) {
  const key = `paid:${sessionId || account.id}`;
  if (filesOnly) return fire('B1', account, { eventKey: key, ...deps });
  if (hasPlan && launch === 'mockup') return fire('F1', account, { eventKey: key, ...deps });
  return { status: 'none', why: 'the site is launching now: the next email is the site-live one' };
}

// The website was marked live (and, on Front Desk, the phone line too). Once per client.
async function siteLive(account, deps = {}) {
  if (!account || !account.go_live_at) return { status: 'none', why: 'not live' };
  if (!P.isActive(account) || account.account_type === 'comp') return { status: 'none', why: 'no paid plan, so the approved site-live email (which states the charge) does not apply' };
  if (tier(account) === 'front_desk') {
    // Its charge sentence is about the phone billing, so it waits (quietly) for the line to go live.
    const setup = deps.setup !== undefined ? deps.setup : await setupOf(deps.db || sb.db, account.id);
    if (!setup || setup.front_desk_status !== 'live') return { status: 'waiting', why: 'Front Desk: the site-live email states the phone billing, so it goes when the phone line is marked live' };
    if (!account.next_billing_date) return { status: 'waiting', why: 'Front Desk: waiting for Stripe to date the next charge' };
    return fire('F4', account, { eventKey: `golive:${account.id}`, ...deps, setup });
  }
  return fire('F4', account, { eventKey: `golive:${account.id}`, ...deps });
}

// #20: the free month is about to end. Stripe says so three days before (trial_will_end); the
// scheduled run asks again in case that event never arrived. Monthly plans with a free month only.
async function trialEnding(account, { now = Date.now(), db = sb.db, ...deps } = {}) {
  if (!account || !account.go_live_at || !account.trial_ends_at) return { status: 'none', why: 'no charge date' };
  if (!P.isActive(account) || account.account_type === 'comp') return { status: 'none', why: 'no paid plan' };
  const t = tier(account);
  if (!hasFreeMonth(t)) return { status: 'none', why: 'Front Desk has no free month' };
  if (account.cancelled_at) return { status: 'none', why: 'already cancelled' };
  const end = Date.parse(account.trial_ends_at);
  if (end <= now) return { status: 'none', why: 'the date has passed' };
  const eventKey = `trialend:${account.id}:${new Date(end).toISOString()}`;
  if (account.billing_interval === 'year') {
    // The approved reminder speaks of a monthly charge. An annual client must not be told that.
    return mailer.hold('trialEnding', { to: account.email, fields: {}, eventKey, businessId: account.id, db, why: 'Annual billing: the approved reminder only has monthly wording. Write to this client yourself before the charge date' });
  }
  return fire('trialEnding', account, { eventKey, db, ...deps });
}

// A cancellation, from wherever it came (the dashboard button, Stripe's billing page, an account
// deletion, the owner in Stripe). Records when, tells the owner, and sends the confirmation that
// fits the facts: F5-D before go-live, F5-B inside the refund window, F5-A after it.
// sub: the Stripe subscription as it is now. Never throws.
async function cancellation(account, sub, { source = 'stripe', now = Date.now(), db = sb.db, sendEmail = mail.sendEmail, save = (id, patch) => sb.updateProfile(id, patch) } = {}) {
  try {
    if (!account) return { status: 'none' };
    const unix = (s) => (s ? new Date(s * 1000).toISOString() : null);
    const periodEnd = sub && (sub.current_period_end ?? (sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].current_period_end));
    const ended = !!(sub && ['canceled', 'unpaid', 'incomplete_expired'].includes(sub.status));
    const cancelledAt = account.cancelled_at || (sub && unix(sub.canceled_at)) || new Date(now).toISOString();
    const effective = ended ? (unix(sub.ended_at) || new Date(now).toISOString()) : (unix(sub && sub.cancel_at) || unix(periodEnd) || new Date(now).toISOString());
    const fresh = !account.cancelled_at;
    if (!('cancelled_at' in account)) return { status: 'none', why: 'migration-finish-dec13.sql has not been run' };
    if (fresh || account.cancel_effective_at !== effective) {
      await save(account.id, { cancelled_at: cancelledAt, cancel_effective_at: effective });
    }
    const a = { ...account, cancelled_at: cancelledAt, cancel_effective_at: effective };
    const eventKey = cancelKey(a);
    const inWindow = !!(a.go_live_at && a.trial_ends_at && Date.parse(cancelledAt) < Date.parse(a.trial_ends_at));
    const id = !a.go_live_at ? 'F5D' : inWindow ? 'F5B' : 'F5A';
    if (fresh) {
      const what = id === 'F5D' ? 'They had not gone live. The build fee is your decision: refund it in Stripe and the confirmation sends by itself, or press "No refund" on their page.'
        : id === 'F5B' ? `They cancelled before ${pack.day(a.trial_ends_at)}, so the build fee is due back: refund it in Stripe. Their confirmation email sends by itself once the refund is recorded.`
          : `Their plan runs to ${pack.day(effective)}. The confirmation email has gone to them.`;
      const note = mail.templates.ownerCancelled({ business: a.business_name, email: a.email, plan: P.planName(a) || 'their plan', source, what });
      await mailer.raw('ownerCancelled', { to: mail.OWNER, subject: note.subject, text: note.text, replyTo: a.email, eventKey: `note-${cancelKey(a)}`, businessId: a.id, db, sendEmail });
      await audit({ station: 'BILLING', kind: 'billing.cancelled', outcome: 'done', businessId: a.id, item: sub && sub.id, detail: `Cancelled (${source}); service ends ${effective.slice(0, 10)}; confirmation ${id}` });
    }
    // Front Desk cancelled after the website went live but before the phone line did: the approved
    // wording speaks of a paid period that never began. The owner writes this one.
    if (tier(a) === 'front_desk' && a.go_live_at) {
      const setup = await setupOf(db, a.id);
      if (!setup || !setup.front_desk_live_at) return mailer.hold(id, { to: a.email, fields: {}, eventKey, businessId: a.id, db, why: 'Front Desk cancelled before the phone line went live: no approved wording fits, so write to this client yourself, then dismiss this' });
    }
    return await fire(id, a, { eventKey, db, sendEmail });
  } catch (e) {
    console.error('cancellation email', e.message);
    return { status: 'failed', error: e.message };
  }
}

// A cancellation taken back (the subscription is running again with no end set).
async function uncancelled(account, { save = (id, patch) => sb.updateProfile(id, patch) } = {}) {
  if (!account || !account.cancelled_at) return false;
  await save(account.id, { cancelled_at: null, cancel_effective_at: null }).catch(() => {});
  return true;
}

// F12: a client wrote something about cancelling or a refund. The owner hears now; nothing replies.
async function cancelMention(account, body, eventKey, { db = sb.db, sendEmail = mail.sendEmail } = {}) {
  if (!account || !CANCEL_WORDS.test(String(body || ''))) return { status: 'none' };
  const r = pack.render('F12', { business: text(account.business_name) || text(account.email) });
  if (!r.ok) return { status: 'none' };
  return mailer.raw('F12', { to: mail.OWNER, subject: r.subject, text: `${r.text}\n\nWhat they wrote:\n${mail.quote(body)}\n\nReply to this email to answer them directly.`, replyTo: account.email, eventKey, businessId: account.id, db, sendEmail });
}

/* ------------------------------------------------------------------ the scheduled run */
const sentRow = async (db, template, key) => one(db, `email_sends?select=id,status,sent_at,created_at&template=eq.${enc(template)}&event_key=eq.${enc(key)}&limit=1`);
const isoWeek = (ms) => { const d = new Date(ms); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); const y = d.getUTCFullYear(); return `${y}-W${String(Math.ceil(((d - Date.UTC(y, 0, 1)) / DAY + 1) / 7)).padStart(2, '0')}`; };

// Everything a clock decides. Returns counts by template, plus what it held and what it could not do.
async function run({ now = Date.now(), db = sb.db, sendEmail = mail.sendEmail } = {}) {
  const out = { sent: {}, held: 0, retried: 0, gate: 0, skipped: null };
  // No log table, no scheduled sends: without it nothing here could promise "once".
  try { await db('GET', 'email_sends?select=id&limit=1'); } catch (e) {
    return { ...out, skipped: mailer.noTable(e) ? 'migration-finish-dec13.sql has not been run' : `the email log could not be read: ${e.message}` };
  }
  const deps = { db, sendEmail, scheduled: true };
  const count = (id, r) => { if (r && (r.status === 'sent' || r.status === 'queued')) out.sent[id] = (out.sent[id] || 0) + 1; if (r && r.status === 'held' && r.first) out.held += 1; return r; };

  await mailer.sweepStuck({ db, now });

  // 1. Held and failed emails: try each again with today's facts.
  // (A week at most: after that it stays on the owner's list and nothing keeps knocking.)
  const waiting = await many(db, `email_sends?select=*&status=in.(held,failed)&created_at=gte.${enc(new Date(now - 7 * DAY).toISOString())}&order=created_at.asc&limit=200`);
  for (const row of waiting) {
    if (row.reason && /^Cut off mid-send/.test(row.reason)) continue; // a person decides that one
    const r = await retry(row, deps).catch((e) => ({ status: 'failed', error: e.message }));
    if (r.status === 'sent' || r.status === 'queued') { out.retried += 1; count(row.template, r); }
  }

  const profiles = await many(db, 'profiles?select=*&plan=not.is.null&limit=5000');
  const setups = Object.fromEntries((await many(db, 'client_setup?select=*&limit=5000')).map((s) => [s.business_id, s]));
  const active = profiles.filter((p) => P.isActive(p) && p.account_type !== 'comp' && !p.is_admin);

  for (const p of active) {
    const setup = setups[p.id] || null;
    const t = tier(p);
    // 2. #20, the backup: three days (and a little) before the charge.
    if (p.go_live_at && p.trial_ends_at && hasFreeMonth(t) && !p.cancelled_at) {
      const left = Date.parse(p.trial_ends_at) - now;
      if (left > 0 && left <= 3 * DAY + 4 * HOUR) count('trialEnding', await trialEnding(p, { now, ...deps, setup }));
      // The gate: a charge within two days and no reminder on its way is the owner's problem today.
      if (left > 0 && left <= 2 * DAY) {
        const row = await sentRow(db, 'trialEnding', `trialend:${p.id}:${new Date(Date.parse(p.trial_ends_at)).toISOString()}`);
        if (!row || row.status !== 'sent') {
          const why = !row ? 'no reminder was sent' : row.status === 'queued' ? 'the reminder is waiting in the outbox because Fleet Pause is on' : `the reminder is ${row.status}`;
          const made = await db('POST', 'risk_flags?on_conflict=kind,source_id', {
            body: { kind: 'other', source_id: `gate:trialend:${p.id}:${stamp(p.trial_ends_at)}`, business_id: p.id, title: `${p.business_name || p.email}: first charge on ${pack.day(p.trial_ends_at)} and ${why}`, detail: 'The client must hear before the charge. Send the reminder from their page (Emails), write to them yourself, or move the charge date in Stripe.' },
            prefer: 'resolution=ignore-duplicates,return=representation',
          }).catch(() => null);
          if (made && made[0]) {
            out.gate += 1;
            await sendEmail({ to: mail.OWNER, ...mail.templates.ownerChargeUnannounced({ business: p.business_name, email: p.email, date: pack.day(p.trial_ends_at), why }) }).catch(() => {});
          }
        }
      }
    }
    // 3. The site is live but the site-live email never went (held for the phone line, or missed).
    const liveSince = t === 'front_desk' ? (setup && setup.front_desk_status === 'live' && setup.front_desk_live_at) : p.go_live_at;
    if (p.go_live_at && liveSince && Date.parse(liveSince) > now - 14 * DAY) {
      const row = await sentRow(db, 'F4', `golive:${p.id}`);
      if (!row) count('F4', await siteLive(p, { ...deps, setup }));
    }
    // 4. F2: two days after F1, anything still missing, once.
    if (!p.go_live_at) {
      const f1 = await one(db, `email_sends?select=sent_at,status&template=eq.F1&business_id=eq.${p.id}&status=in.(sent,queued)&order=sent_at.desc&limit=1`);
      if (f1 && f1.sent_at && now - Date.parse(f1.sent_at) >= 2 * DAY && missingIntake(p, setup, await paidPreview(db, p.id)).length) {
        count('F2', await fire('F2', p, { eventKey: `f2:${p.id}`, ...deps, setup }));
      }
    }
    // 5. F3's reminder: two days after the domain step, domain still not connected, once.
    if (setup && !setup.domain_connected_at) {
      const f3 = await one(db, `email_sends?select=sent_at,status&template=eq.F3&business_id=eq.${p.id}&status=in.(sent,queued)&order=sent_at.desc&limit=1`);
      if (f3 && f3.sent_at && now - Date.parse(f3.sent_at) >= 2 * DAY) count('F3R', await fire('F3R', p, { eventKey: `f3r:${p.id}`, ...deps, setup }));
    }
    // 6. F8: a domain we hold renews within 30 days.
    if (setup && setup.domain_renews_at && ['sunstead_registered', 'transferred_in'].includes(p.domain_hold)) {
      const left = Date.parse(setup.domain_renews_at) - now;
      if (left > -DAY && left <= 30 * DAY) count('F8', await fire('F8', p, { eventKey: `f8:${p.id}:${setup.domain_renews_at}`, ...deps, setup }));
    }
    // 7. F9: an annual plan renews in 30 to 45 days (the first annual charge is not a renewal).
    if (p.billing_interval === 'year' && p.next_billing_date && p.trial_ends_at && Date.parse(p.trial_ends_at) < now && !p.cancelled_at) {
      const left = Date.parse(p.next_billing_date) - now;
      if (left > 0 && left <= 45 * DAY) {
        const r = count('F9', await fire('F9', p, { eventKey: `f9:${p.id}:${p.next_billing_date}`, ...deps, setup }));
        if (left < 30 * DAY && r && r.status === 'sent') {
          await db('POST', 'risk_flags?on_conflict=kind,source_id', { body: { kind: 'other', source_id: `f9late:${p.id}:${p.next_billing_date}`, business_id: p.id, title: `${p.business_name || p.email}: annual renewal notice went out late`, detail: `It renews on ${pack.day(p.next_billing_date)} and the notice went with fewer than 30 days to go.` }, prefer: 'resolution=ignore-duplicates,return=minimal' }).catch(() => {});
        }
      }
    }
  }

  // 8. F7: a change waiting for the client's OK for two days, once per request.
  const stale = await many(db, 'requests?select=id,account_id,title,status,updated_at&status=eq.preview_ready&limit=500');
  const byId = Object.fromEntries(profiles.map((p) => [p.id, p]));
  for (const q of stale) {
    const p = byId[q.account_id] || await profileOf(db, q.account_id);
    if (!p) continue;
    // "Ready since" is the moment its Preview-ready email went, not the last time anyone commented.
    const ready = await one(db, `email_sends?select=sent_at,created_at&template=eq.statusChange&event_key=ilike.${enc(`status:${q.id}:preview_ready:*`)}&order=created_at.desc&limit=1`);
    const since = (ready && (ready.sent_at || ready.created_at)) || q.updated_at;
    if (now - Date.parse(since) < 2 * DAY) continue;
    count('F7', await mailer.send('F7', { to: p.email, fields: { first: first(p), request_title: text(q.title), date: pack.day(since) }, eventKey: `f7:${q.id}`, businessId: p.id, ...deps }));
  }

  // 9. F6: last week's outages that we caught and fixed, one email per client per week.
  const weekAgo = new Date(now - 7 * DAY).toISOString();
  const fixed = await many(db, `incidents?select=id,business_id,kind,opened_at,closed_at&kind=eq.site_down&closed_at=gte.${enc(weekAgo)}&order=opened_at.asc&limit=1000`);
  const perClient = {};
  for (const i of fixed) if (i.business_id && i.closed_at) (perClient[i.business_id] = perClient[i.business_id] || []).push(i);
  // Sent on the first run of a new week (UTC Monday), for the week that just ended.
  if (new Date(now).getUTCDay() === 1) {
    for (const [biz, list] of Object.entries(perClient)) {
      const p = byId[biz];
      if (!p || !P.isActive(p)) continue;
      const issues = pack.issueList(list.map((i) => ({ issue: 'your site was unreachable', date_found: pack.day(i.opened_at), date_fixed: pack.day(i.closed_at) })));
      count('F6', await mailer.send('F6', { to: p.email, fields: { first: first(p), issue_list: issues }, eventKey: `f6:${biz}:${isoWeek(now - 7 * DAY)}`, businessId: biz, ...deps }));
    }
  }
  return out;
}

/* ------------------------------------------------------------------ the daily digest */
// One email a day to the owner: what went out yesterday (by text), what is held, who is stalled,
// who has had no leads for 60 days. Internal: F10 and F11 are lines in it, never client emails.
async function digest({ now = Date.now(), db = sb.db, sendEmail = mail.sendEmail } = {}) {
  const dayKey = new Date(now).toLocaleDateString('en-CA', { timeZone: pack.TZ }); // YYYY-MM-DD in the studio's day
  const since = new Date(now - DAY).toISOString();
  let rows;
  try { rows = (await db('GET', `email_sends?select=template,status,to_email,reason,business_id,created_at,sent_at&created_at=gte.${enc(new Date(now - 30 * DAY).toISOString())}&order=created_at.asc&limit=5000`)) || []; } catch (e) {
    return { status: 'skipped', reason: mailer.noTable(e) ? 'migration-finish-dec13.sql has not been run' : e.message };
  }
  const profiles = await many(db, 'profiles?select=*&limit=5000');
  const name = (id) => { const p = profiles.find((x) => x.id === id); return (p && (p.business_name || p.email)) || 'unknown client'; };
  const recent = rows.filter((r) => ['sent', 'queued'].includes(r.status) && pack.CLIENT_IDS.includes(r.template) && r.template !== 'formLeadOwner' && (r.sent_at || r.created_at) >= since);
  const byTemplate = {};
  for (const r of recent) byTemplate[r.template] = (byTemplate[r.template] || 0) + 1;
  // Lead alerts are counted from the leads themselves: one alert per stored submission.
  const leads = await many(db, `leads?select=classification&received_at=gte.${enc(since)}&limit=5000`);
  const alerts = leads.filter((l) => l.classification !== 'test').length, probes = leads.filter((l) => l.classification === 'test').length;
  const held = rows.filter((r) => r.status === 'held' || r.status === 'failed');
  const queued = rows.filter((r) => r.status === 'queued' && (r.sent_at || r.created_at) >= since).length;

  const lines = [];
  lines.push(`Emails to clients in the last 24 hours: ${recent.length}`);
  for (const [t, n] of Object.entries(byTemplate).sort()) lines.push(`- ${mailer.label(t)}: ${n}`);
  lines.push(`Lead alerts forwarded: ${alerts}${probes ? ` (plus ${probes} test ${probes === 1 ? 'probe' : 'probes'}, never counted as leads)` : ''}`);
  if (queued) lines.push(`Waiting in the outbox because Fleet Pause is on: ${queued}`);
  lines.push('');
  lines.push(held.length ? `Held, not sent (${held.length}):` : 'Held, not sent: none.');
  for (const r of held.slice(0, 30)) lines.push(`- ${name(r.business_id)}: ${mailer.label(r.template)} (${r.reason || r.status})`);

  // F10: paid, not live, and stuck for three days or more.
  const setups = Object.fromEntries((await many(db, 'client_setup?select=*&limit=5000')).map((s) => [s.business_id, s]));
  const stalled = [];
  for (const p of profiles.filter((x) => P.isActive(x) && x.account_type !== 'comp' && !x.is_admin && 'go_live_at' in x && !x.go_live_at && !x.cancelled_at)) {
    const setup = setups[p.id] || null;
    const since0 = Date.parse(p.build_fee_paid_at || p.created_at);
    const missing = missingIntake(p, setup, null);
    const stage = missing.length ? 'waiting on what we need from them' : setup && setup.dns_guide_url && !setup.domain_connected_at ? 'the domain step' : 'the build';
    const marks = [since0, setup && setup.updated_at ? Date.parse(setup.updated_at) : 0].filter(Boolean);
    const days = Math.floor((now - Math.max(...marks)) / DAY);
    if (days < 3) continue;
    const r = pack.render('F10', { business: text(p.business_name) || p.email, date: pack.day(since0), stage, days_stalled: days, missing_items: missing.length ? missing.join('; ') : 'nothing from the client' });
    if (r.ok) stalled.push(`- ${r.text}`);
  }
  lines.push('');
  lines.push(stalled.length ? 'Onboarding stalled:' : 'Onboarding stalled: none.');
  lines.push(...stalled);

  // F11: live for 60 days or more and no real quote request in 60 days.
  const quiet = [], unprobed = [];
  for (const p of profiles.filter((x) => P.isActive(x) && !x.is_admin && x.go_live_at && Date.parse(x.go_live_at) <= now - 60 * DAY)) {
    const got = await many(db, `leads?select=received_at,classification&business_id=eq.${p.id}&order=received_at.desc&limit=200`);
    const lastReal = got.find((l) => l.classification === 'real');
    if (lastReal && Date.parse(lastReal.received_at) > now - 60 * DAY) continue;
    const probe = got.find((l) => l.classification === 'test');
    if (!probe || Date.parse(probe.received_at) < now - 35 * DAY) { unprobed.push(`- ${p.business_name || p.email}: no quote requests in 60 days, and no test probe of their form in the last 35 days. Send a TEST-SWEEP through their form so this can be reported honestly.`); continue; }
    const r = pack.render('F11', { business: text(p.business_name) || p.email, last_lead_date: lastReal ? pack.day(lastReal.received_at) : 'none yet', form_probe_status: 'ok' });
    if (r.ok) quiet.push(`- ${r.text}`);
  }
  lines.push('');
  lines.push(quiet.length || unprobed.length ? 'No leads in 60 days:' : 'No leads in 60 days: none.');
  lines.push(...quiet, ...unprobed);

  // The exception queue by tier (netlify/lib/tiers.js). "Now" items were emailed the moment they were
  // found, so here they are only counted. "Today" items are listed every day; the small ones that can
  // wait are listed on Mondays, with what is open on the vulnerability board.
  const open = await many(db, 'risk_flags?select=kind,source_id,title,tier,opened_at&resolved_at=is.null&order=opened_at.asc&limit=500');
  const byTier = { now: [], today: [], digest: [] };
  for (const f of open) byTier[tiers.tierOf(f)].push(f);
  lines.push('');
  lines.push(byTier.today.length ? `Needs you today (${byTier.today.length}):` : 'Needs you today: nothing.');
  for (const f of byTier.today.slice(0, 20)) lines.push(`- ${f.title}`);
  if (byTier.now.length) lines.push(`Still open from earlier alerts: ${byTier.now.length} (each was emailed to you when it was found).`);
  const monday = new Date(now).toLocaleDateString('en-US', { weekday: 'long', timeZone: pack.TZ }) === 'Monday';
  if (monday) {
    const board = await many(db, 'vulnerabilities?select=severity,title,status&status=neq.verified&limit=500');
    lines.push('');
    lines.push(byTier.digest.length ? `This week's small things (${byTier.digest.length}):` : 'This week\'s small things: none.');
    for (const f of byTier.digest.slice(0, 20)) lines.push(`- ${f.title}`);
    if (board.length) {
      const n = (sev) => board.filter((v) => v.severity === sev).length;
      lines.push(`Vulnerability board: ${board.length} open (${n('urgent')} urgent, ${n('soon')} fix soon, ${n('small')} small, ${n('minor')} minor). Owner view → Fleet → Board.`);
    }
  }

  const text0 = `${lines.join('\n')}\n\nOwner view: ${mail.siteUrl()}/portal/admin.html`;
  return mailer.raw('digest', { to: mail.OWNER, subject: `Sunstead daily digest: ${recent.length} sent, ${held.length} held`, text: text0, eventKey: `digest:${dayKey}`, db, sendEmail, scheduled: true });
}

module.exports = { BUILDERS, INTAKE, CANCEL_WORDS, cancelKey, fire, retry, afterPayment, siteLive, trialEnding, cancellation, uncancelled, cancelMention, run, digest, missingIntake, cancelFacts, domainHold };
