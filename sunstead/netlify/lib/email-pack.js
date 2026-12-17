// The approved email texts: Approval Pack v3.8 (Dec 17, 2026: the legal rebuild on top of v3.7, Dec 16),
// word for word. The pack itself is docs/email-pack-v3.8.md and a test compares every text here against it, so a wording change has to be
// made there first, with the owner's approval, and then here.
//
// Rules this file keeps (the pack's Fields Glossary and build notes):
//   - Fields are filled by code and nothing else varies.
//   - No field is ever sent undefined. render() returns { ok: false, missing } and the caller holds
//     and flags the send (netlify/lib/mailer.js).
//   - Every conditional field has exactly the values the glossary allows; each one is a function below.
//   - Rates come from the client's record, never typed here.
//   - Every client email ends with the studio name and mailing address, and no personal name.
//   - Class 1 texts only. A Class 2 message (price, refund or cancellation conversation) is written by
//     the owner; nothing in this file starts one.
const ADDRESS = '26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559';
const SITE = 'https://sunsteadstudio.com'; // printed in full in the pack
// Every account email links the three legal pages under the address (v3.8). The lead alert keeps its own
// short footer: the business owner replies to it and forwards it to customers.
const LEGAL_LINKS = `Terms: ${SITE}/terms/\nPrivacy: ${SITE}/privacy/\nCancelling: ${SITE}/cancel/`;
const FOOTER = `— Sunstead Studio\n${ADDRESS}\n${LEGAL_LINKS}`;
const ALERT_FOOTER = `— Sunstead Studio (we keep your website working; this alert is part of it)\n${ADDRESS}`;
const DASH = `${SITE}/portal/dashboard.html`;
// One line on cancelling and files, in the welcome emails (#1 and F1).
const CANCEL_SUMMARY = `Cancelling stops the next charge, and your site files unlock once you've paid the build-only price in total. How it works: ${SITE}/cancel/`;
const TZ = 'America/New_York';             // the studio's time zone: every date in an email is read in it

// Plan names are the catalog's (netlify/lib/catalog.js), never typed here. An account may still carry a
// key that is no longer sold; it keeps that key's own rules (FREE_MONTH below) but is never named in a
// template that prints {plan}.
const catalog = require('./catalog');
const PLAN_NAMES = Object.fromEntries(catalog.OFFERED_PLANS.map((k) => [k, catalog.PLANS[k].name]));
const FREE_MONTH = (k) => !!(catalog.PLANS[k] && catalog.PLANS[k].kind === 'plan' && catalog.PLANS[k].freeMonth);
const BUILD_TYPES = ['one-pager', 'website'];
const REVIEW_DAYS = { 'one-pager': 5, website: 10 };
const STATUSES = {
  submitted: ['Submitted', 'It\'s back in the queue.'],
  in_progress: ['In progress', 'We\'ve started working on it.'],
  preview_ready: ['Preview ready', 'Your preview is ready. Open your dashboard to look it over, then approve it or ask for tweaks.'],
  approved: ['Approved', 'It\'s approved, and we\'re putting it live.'],
  done: ['Done', 'It\'s done and live on your site.'],
};

/* ------------------------------------------------------------------ formatting */
// "$150", "$2,500", "$149.50". null for anything that isn't an amount.
function money(cents) {
  const n = Number(cents);
  if (cents == null || cents === '' || !Number.isFinite(n)) return null;
  const whole = Number.isInteger(n / 100);
  return '$' + (n / 100).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}
// "January 13, 2027" in the studio's time zone. null for anything that isn't a date.
function day(value) {
  if (value == null || value === '') return null;
  // A plain calendar date ("2027-01-13", a billing date) is that day, whatever the time zone.
  const plain = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = value instanceof Date ? value : new Date(typeof value === 'number' ? value : String(value));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { timeZone: plain ? 'UTC' : TZ, year: 'numeric', month: 'long', day: 'numeric' });
}
const text = (v) => (v == null ? '' : String(v)).trim();
const planKey = (plan) => (PLAN_NAMES[plan] || FREE_MONTH(plan) ? plan : Object.keys(PLAN_NAMES).find((k) => PLAN_NAMES[k] === plan) || null);

/* ------------------------------------------------------------------ conditional fields (glossary values, verbatim) */
// Each returns the sentence, '' where the glossary allows an empty string, or null when it can't be
// said truthfully from what was given (the send is then held).
const businessSuffix = (business) => (text(business) ? ` for ${text(business)}` : '');
const submitterName = (name) => (text(name) ? ` — ${text(name)}` : '');
const fileCountPhrase = (n) => (n === 1 ? 'a file' : `${n} files`);
const fileList = (names) => names.map((n) => `- ${n}`).join('\n');
const reviewDays = (buildType) => REVIEW_DAYS[buildType] || null;

// F1's domain bullet. mode: 'register' (we register it, in their name) | 'own' (they already own it).
function f1Domain(mode, domain) {
  const d = text(domain);
  if (!d) return null;
  if (mode === 'register') return `we'll register ${d} for you, registered in your name`;
  if (mode === 'own') return `you already own ${d}. When your site is ready, we'll send you one simple step to connect it`;
  return null;
}
function freeMonthLine(plan) {
  const k = planKey(plan);
  if (FREE_MONTH(k)) return 'One less thing to count: your free month doesn\'t start until your site is live, so none of this waiting uses it up.';
  if (k === 'front_desk') return 'Front Desk has no free month. Billing starts when your phone service goes live, and we\'ll confirm that date with you.';
  return null;
}
// F4. interval: 'month' | 'year' (yearly is for a free-month plan only). Every amount and date comes from the record.
function firstChargeLine({ plan, interval = 'month', monthly_rate, trial_end_date, annual_amount, setup_fee, next_charge_date } = {}) {
  const k = planKey(plan);
  if (FREE_MONTH(k)) {
    if (!text(trial_end_date)) return null;
    if (interval === 'year') {
      if (!text(annual_amount)) return null;
      return `Your first month is free. Your first annual charge of ${annual_amount} is on ${trial_end_date}, and we'll email you a few days before. It renews yearly, and you can cancel anytime before renewal.`;
    }
    if (!text(monthly_rate)) return null;
    return `Your first month is free. Your first charge of ${monthly_rate} is on ${trial_end_date}, and we'll email you a few days before. Month-to-month, cancel anytime.`;
  }
  if (k === 'front_desk') {
    if (!text(monthly_rate) || !text(setup_fee) || !text(next_charge_date)) return null;
    return `Front Desk has no free month. You're billed ${monthly_rate}/mo from when your phone service went live, and your ${setup_fee} setup fee is paid. Your next charge is on ${next_charge_date}. Month-to-month, cancel anytime.`;
  }
  return null;
}
// F5-B completes "Since you cancelled in your first 30 days,"; F5-C stands as its own bullet.
function chargeStatusLine(template, { plan, end_date, setup_fee } = {}) {
  const k = planKey(plan);
  const c = template === 'F5C';
  if (FREE_MONTH(k)) {
    return c
      ? 'No monthly charge has landed yet, so there is no paid period to run out. Your site comes down today.'
      : 'your site comes down today. No monthly charge has landed yet, so there is no paid period to run out.';
  }
  if (k === 'front_desk') {
    if (!text(end_date) || !text(setup_fee)) return null;
    return c
      ? `Front Desk has no free month. Charges already paid stand as paid, and the ${setup_fee} setup fee is non-refundable once your line was provisioned. Your phone service and site run until ${end_date}, then come down.`
      : `your phone service and site run until ${end_date}, the end of your current paid period, then come down. Front Desk has no free month, so the charges already paid stand as paid, and the ${setup_fee} setup fee is non-refundable once your line was provisioned.`;
  }
  return null;
}
// How the domain is held: 'sunstead_registered' | 'client_owned' | 'transferred_in' | 'none'.
// neverLive: F5-D's "registered but never live" wording for a domain Sunstead registered.
function domainLine(hold, domain, { neverLive = false } = {}) {
  if (hold === 'none') return '';
  const d = text(domain);
  if (!d) return null;
  if (neverLive && hold === 'sunstead_registered') return `Your domain ${d} is registered in your name; we'll send the simple steps to move it wherever you like.`;
  if (hold === 'sunstead_registered') return `Your domain ${d} is yours: we'll transfer it to you free and send the simple steps when you tell us where it's going.`;
  if (hold === 'client_owned') return `Your domain ${d} is registered in your own account, so there's nothing to transfer — it stays exactly where it is.`;
  if (hold === 'transferred_in') return `Your domain ${d} was transferred into our management, so we'll transfer it back free to a registrar account you control and send the simple steps when you tell us where it's going. It stays registered in your name throughout.`;
  return null;
}
function domainStep(hold, domain) {
  const d = text(domain);
  if (!d) return null;
  if (hold === 'client_owned') return 'Point your domain\'s nameservers to the values in the guide — the domain stays registered in your account; nothing transfers.';
  if (hold === 'sunstead_registered') return `Approve the transfer in the email from the registrar — it moves ${d} into your own account, registered in your name.`;
  if (hold === 'transferred_in') return `Approve the transfer-back in the email from the registrar — it returns ${d} to an account you control, registered in your name.`;
  return null;
}
// The files rule (owner, Dec 16, 2026): the files unlock once the build fee and the paid plan months have
// reached the build-only price. unlocked: true | false; files_balance: what is left to pay, from
// catalog.filesBalance. Anything unknown returns null, so the email is held and flagged.
function filesLine({ unlocked, files_balance, files_offer_expiry_date } = {}) {
  if (!text(files_offer_expiry_date)) return null;
  if (unlocked === true) return `Your complete site files are unlocked — we'll send them within 7 days of your reply telling us where to send them. Reply within 60 days of cancelling (by ${files_offer_expiry_date}); after that date we may delete them.`;
  if (unlocked === false) {
    if (!text(files_balance)) return null;
    return `Your site files unlock once you've paid the build-only price in total. Your remaining balance is ${files_balance}. Pay it within 60 days of cancelling (by ${files_offer_expiry_date}) and the files are yours; after that date we may delete them. Your domain stays yours either way.`;
  }
  return null;
}
// openInvoice: { amount, invoice_date } when one is unpaid, otherwise null/undefined.
function balanceLine(openInvoice) {
  if (!openInvoice) return 'Nothing else is owed and there are no further charges.';
  if (!text(openInvoice.amount) || !text(openInvoice.invoice_date)) return null;
  return `One invoice is still open: ${openInvoice.amount} from ${openInvoice.invoice_date}. That's the only amount outstanding.`;
}
function refundLine({ refund_amount, refund_date } = {}) {
  if (!text(refund_amount) || !text(refund_date)) return null;
  return `Your ${refund_amount} build-fee refund was issued on ${refund_date}.`;
}
function noRefundLine({ build_fee_amount, build_fee_date } = {}) {
  if (!text(build_fee_amount) || !text(build_fee_date)) return null;
  return `Your ${build_fee_amount} build fee was paid on ${build_fee_date}. Under the terms you agreed to, it isn't refunded in this case, and nothing further is owed by either side.`;
}
// items: [{ issue, date_found, date_fixed }]
// H1: what a 14-day-unpaid invoice pauses, by plan. The site and the form alerts are never in this list.
function pausedList(plan) {
  if (plan === 'front_desk') return 'small updates, your monthly report and call answering';
  if (plan === 'core' || plan === 'autopilot') return 'small updates and your monthly report';
  return null;
}
// H2: one sentence on money. A complimentary account is never told it pays anything.
function compLine(accountType) {
  return accountType === 'comp'
    ? 'Your account is complimentary, so nothing here changes what you pay: nothing is billed to you.'
    : 'Your plan and your price stay the same.';
}
function issueList(items) {
  if (!Array.isArray(items) || !items.length) return null;
  if (items.some((i) => !text(i.issue) || !text(i.date_found) || !text(i.date_fixed))) return null;
  return items.map((i) => `- ${text(i.issue)}: found ${i.date_found}, fixed ${i.date_fixed}`).join('\n');
}

/* ------------------------------------------------------------------ the texts */
// need: fields that must be filled. oneOf: [field, allowed values]. Everything else a template reads is
// either derived here or allowed to be an empty string by the glossary.
const T = {
  /* ---- A. client-facing, Class 1 ---- */
  welcomeFree: {
    need: ['first'],
    subject: () => 'Your Sunstead account is ready',
    body: (f) => `Hi ${f.first},

Thanks for signing up${f.business_suffix || ''}. Your account is ready.

Right now you're in preview mode. You can look around your dashboard, edit your business details, and see exactly what the ${PLAN_NAMES.core} plan includes. Sending change requests unlocks once you start ${PLAN_NAMES.core}.

Your preview is free. If you like it, you'll see the exact price before you pay anything. Nothing is charged until you approve it.

Open your dashboard: ${DASH}

When your site goes live, your first month of ${PLAN_NAMES.core} is free. The free month starts then, not before. Your plan is month-to-month and you can cancel anytime from your dashboard or by replying to this email. Your domain and your content always stay yours.

${CANCEL_SUMMARY}

Questions? Reply to this email or write to hello@sunsteadstudio.com.

${FOOTER}`,
  },
  welcomePaid: { // legacy only: activating a site that is already live
    need: ['first', 'plan'], oneOf: [['plan', Object.values(PLAN_NAMES)]],
    subject: () => 'Your plan is active',
    body: (f) => `Hi ${f.first},

Your ${f.plan} plan is active. Thanks for trusting us with your website.

Your first request takes about a minute:
1. Sign in at ${SITE}/portal/
2. Pick a request type (hours, prices, photos, a fix, or something else)
3. Fill in the short form, attach a photo if it helps, and send it

You'll get an email when we start on it, when a preview is ready for your OK, and again when it's done.

Questions? Reply to this email or write to hello@sunsteadstudio.com.

${FOOTER}`,
  },
  requestConfirmation: {
    need: ['first', 'title', 'id'],
    subject: (f) => `Got it: ${f.title}`,
    body: (f) => `Hi ${f.first},

We received your request and it's in your queue as Submitted.

Request: ${f.title}
Reference: ${f.id}

You can follow it in your dashboard:
${DASH}
We'll email you when it moves to In progress, when a preview is ready for your OK, and when it's Done.

${FOOTER}`,
  },
  statusChange: {
    need: ['first', 'title', 'status', 'id'], oneOf: [['status', Object.keys(STATUSES)]],
    subject: (f) => `${STATUSES[f.status][0]}: ${f.title}`,
    body: (f) => `Hi ${f.first},

About your request "${f.title}":
${STATUSES[f.status][1]}

Open the request: ${DASH}#/requests/${f.id}

${FOOTER}`,
  },
  clientRequestReply: {
    need: ['first', 'title', 'quoted_reply_text', 'id'],
    subject: (f) => `Sunstead replied: ${f.title}`,
    body: (f) => `Hi ${f.first},

We left a note on your request "${f.title}":

${f.quoted_reply_text}

Reply from your dashboard: ${DASH}#/requests/${f.id}

${FOOTER}`,
  },
  clientNewMessage: {
    need: ['first', 'quoted_message_text'],
    subject: () => 'New message from Sunstead',
    body: (f) => `Hi ${f.first},

${f.quoted_message_text}

Reply from your dashboard: ${DASH}#/messages

${FOOTER}`,
  },
  clientNewFiles: {
    need: ['first', 'names'],
    check: (f) => (Array.isArray(f.names) && f.names.length && f.names.every((n) => text(n)) ? [] : ['names']),
    subject: (f) => (f.names.length === 1 ? `New file from Sunstead: ${f.names[0]}` : `${f.names.length} new files from Sunstead`),
    body: (f) => `Hi ${f.first},

We added ${fileCountPhrase(f.names.length)} to your Files:
${fileList(f.names)}

Open them in your dashboard: ${DASH}#/files

${FOOTER}`,
  },
  addonActive: { // dormant: the portal product is quoted-only
    need: ['first'],
    subject: () => 'Portal Management is active',
    body: (f) => `Hi ${f.first},

Thanks. Your Portal Management add-on is active. We'll be in touch to start building your client portal, and we'll host and run it for you from there.

You can see it on the Billing page of your dashboard:
${DASH}#/billing

${FOOTER}`,
  },
  formLeadOwner: {
    need: ['submitted_fields'],
    subject: (f) => `New quote request from your website${f.submitter_name || ''}`,
    body: (f) => `A new request just came in from the quote form on your website.

${f.submitted_fields}

You can reply to this email to reach the customer directly.

${ALERT_FOOTER}`,
  },

  /* ---- C. #20, the trial-ending reminder ---- */
  trialEnding: {
    need: ['first', 'trial_end_date', 'monthly_rate'],
    subject: (f) => `Your free month ends ${f.trial_end_date}. First monthly charge the same day`,
    body: (f) => `Hi ${f.first},

Your free first month ends on ${f.trial_end_date}. Starting that day, your plan bills ${f.monthly_rate}/mo to the card on file, that's the first monthly charge. Nothing about your site or your plan changes.

If you'd rather cancel before it, you can do that from your dashboard or by replying to this email. Your domain and your content stay yours either way.

${FOOTER}`,
  },

  /* ---- F. triggers ---- */
  F1: {
    need: ['first', 'domain_line', 'build_type', 'review_days', 'free_month_line'], oneOf: [['build_type', BUILD_TYPES]],
    subject: () => 'You\'re in. Here\'s what we need to build your site',
    body: (f) => `Hi ${f.first},

Your build-fee payment is in. Thank you. Stripe emails your receipt separately. We need a few things from you to build your site:

- Your logo, if you have one
- Photos of your work. Send us job photos by reply or through your dashboard
- Your services list and the areas you serve
- Your domain: ${f.domain_line}

Send what you have; it doesn't need to be perfect. Once we have it all, your finished ${f.build_type} site is ready for your review within ${f.review_days} business days, and we'll email you the moment it's ready to look at.

${f.free_month_line}

${CANCEL_SUMMARY}

Your dashboard: ${DASH}

${FOOTER}`,
  },
  F2: {
    need: ['first', 'missing_items'],
    subject: () => 'Still need a couple of things for your site',
    body: (f) => `Hi ${f.first},

We're still missing:

${f.missing_items}

The clock on your finished site for review starts once we have these, so send whatever you've got, it doesn't need to be perfect, and we'll work with it. Reply to this email or add them in your dashboard:
${DASH}

${FOOTER}`,
  },
  F3: {
    need: ['first', 'domain', 'domain_step', 'guide_link'],
    subject: (f) => `One step for your domain, ${f.domain}`,
    body: (f) => `Hi ${f.first},

Your site is built on our side. To connect your domain, there's one step only you can do. It takes about five minutes:

${f.domain_step}

Step-by-step guide: ${f.guide_link}

We check on our side automatically, so there's nothing to confirm. If you get stuck, reply and we'll walk you through it.

${FOOTER}`,
  },
  F3R: {
    need: ['first', 'guide_link'],
    subject: () => 'Your domain step is the only thing left',
    body: (f) => `Hi ${f.first},

Your site is ready on our side, and the domain step from our last email is the only thing between it and going live. The guide is here: ${f.guide_link}. Reply if anything's unclear and we'll help.

${FOOTER}`,
  },
  F4: {
    need: ['first', 'business', 'site_address', 'first_charge_line'],
    subject: (f) => `${f.business} is live: ${f.site_address}`,
    body: (f) => `Hi ${f.first},

Congrats. Your website is live: ${f.site_address}

What happens now:
- We keep an eye on it. If it goes down or something breaks, we fix it and you'll hear about it from us.
- Quote requests from your site are forwarded to your email as they come in, as an alert you can reply to directly.
- Each month you'll get a short report of how many quote requests your site brought in.

${f.first_charge_line}

Need a change? It takes about a minute:
1. Sign in at ${SITE}/portal/
2. Pick a request type (hours, prices, photos, a fix, or something else)
3. Fill in the short form, attach a photo if it helps, and send it

You'll get an email when we start on it, when a preview is ready for your OK, and again when it's done.

Your domain and content are always yours.

${FOOTER}`,
  },
  F5A: {
    need: ['first', 'end_date', 'files_line', 'balance_line'],
    subject: () => 'Your Sunstead plan is cancelled. What happens next',
    body: (f) => `Hi ${f.first},

Confirming your plan is cancelled. Here is what happens next:

${[`Your site stays live until ${f.end_date} (the end of your paid period). After ${f.end_date} the site goes offline unless you've moved it.`, f.files_line, f.domain_line, f.balance_line].filter(Boolean).map((l) => `- ${l}`).join('\n')}

If anything above looks wrong, reply to this email.

${FOOTER}`,
  },
  F5B: {
    need: ['first', 'refund_amount', 'refund_date', 'charge_status_line', 'files_line'],
    subject: () => 'Your Sunstead plan is cancelled. Your refund is on its way',
    body: (f) => `Hi ${f.first},

Your ${f.refund_amount} build fee was refunded on ${f.refund_date}. Since you cancelled in your first 30 days, ${f.charge_status_line}

${[f.files_line, f.domain_line].filter(Boolean).join('\n\n')}

If anything above looks wrong, reply to this email.

${FOOTER}`,
  },
  F5C: { // legacy promise only: never chosen by code, only by the owner
    need: ['first', 'refund_amount', 'refund_date', 'charge_status_line'],
    subject: () => 'Your Sunstead plan is cancelled. Your refund and files',
    body: (f) => `Hi ${f.first},

Confirming your plan is cancelled. Here is what happens next:

${[`Your ${f.refund_amount} build-fee refund was issued on ${f.refund_date}.`, f.charge_status_line, 'We\'ll send you your complete site files within 7 days. The offer you signed up under promised them, so they\'re yours.', f.domain_line].filter(Boolean).map((l) => `- ${l}`).join('\n')}

If anything above looks wrong, reply to this email.

${FOOTER}`,
  },
  F5D: {
    need: ['first'],
    // Exactly one money sentence: the client always gets one, and never two.
    check: (f) => ((text(f.refund_line) ? 1 : 0) + (text(f.no_refund_line) ? 1 : 0) === 1 ? [] : ['refund_line or no_refund_line']),
    subject: () => 'Your Sunstead plan is cancelled. Nothing further owed',
    body: (f) => `Hi ${f.first},

${['Confirming your plan is cancelled before your site went live, so there\'s no site to take down and no free month was used.', `${f.refund_line || ''}${f.no_refund_line || ''}`, f.domain_line].filter(Boolean).join('\n')}

If anything above looks wrong, reply to this email.

${FOOTER}`,
  },
  F6: {
    need: ['first', 'issue_list'],
    subject: () => 'We caught and fixed a problem on your site',
    body: (f) => `Hi ${f.first},

Our regular checks caught the following on your site, and it's all fixed. No action needed from you:

${f.issue_list}

${FOOTER}`,
  },
  F7: {
    need: ['first', 'request_title', 'date'],
    subject: (f) => `Your preview is waiting: ${f.request_title}`,
    body: (f) => `Hi ${f.first},

The preview for "${f.request_title}" has been ready since ${f.date}. It's waiting on your OK before it goes live. Take a look in your dashboard, then approve it or tell us what to tweak:
${DASH}

${FOOTER}`,
  },
  F8: {
    need: ['first', 'domain', 'renewal_date'],
    subject: (f) => `${f.domain} renews on ${f.renewal_date}`,
    body: (f) => `Hi ${f.first},

Your domain ${f.domain} renews on ${f.renewal_date}. It's covered while your plan is active, so there's nothing to pay and nothing to do. This is just so it's never a surprise. The domain stays registered in your name.

${FOOTER}`,
  },
  F9: {
    need: ['first', 'renewal_date', 'annual_amount', 'monthly_rate'],
    subject: (f) => `Your Sunstead year renews on ${f.renewal_date}`,
    body: (f) => `Hi ${f.first},

Your annual plan renews on ${f.renewal_date} at ${f.annual_amount} for the next year. That's ${catalog.ANNUAL_MULTIPLE}× your locked rate of ${f.monthly_rate}/mo, same as your first year. If you'd like to switch to monthly or cancel before then, you can do it from your dashboard or by replying to this email.

${FOOTER}`,
  },

  /* ---- internal: to the studio inbox or the digest, never to a client ---- */
  F10: {
    internal: true, need: ['business', 'date', 'stage', 'days_stalled', 'missing_items'],
    subject: (f) => `Onboarding stalled: ${f.business}`,
    body: (f) => `${f.business} signed up ${f.date} and has been stuck at ${f.stage} for ${f.days_stalled} days. Missing: ${f.missing_items}. Nudge ladder: day 3 / 7 / 14 touches, then Nick decides.`,
  },
  F11: {
    internal: true, need: ['business', 'last_lead_date', 'form_probe_status'], oneOf: [['form_probe_status', ['ok', 'failed']]],
    subject: (f) => `No leads in 60 days: ${f.business}`,
    body: (f) => `${f.business} has had no quote requests in 60 days. Last lead: ${f.last_lead_date}. Form probe status: ${f.form_probe_status}. Flagged for the monthly report, reported honestly, with what we're changing.`,
  },
  F12: {
    internal: true, need: ['business'],
    subject: (f) => `URGENT — cancellation reply from ${f.business}`,
    body: (f) => `${f.business} replied about cancelling. Nothing auto-replies to this. It's with Nick now. (Class 2: price/refund/cancellation conversations are always Nick's.)`,
  },

  /* ---- G. build-only: design and files, no plan ---- */
  B1: {
    need: ['first', 'build_type', 'build_only_fee', 'review_days'], oneOf: [['build_type', BUILD_TYPES]],
    subject: () => 'Your build-only site is confirmed. What happens next',
    body: (f) => `Hi ${f.first},

Thanks for approving your preview. Your build-only ${f.build_type} is confirmed at ${f.build_only_fee}, paid in full.

What happens next: we finish your site and send you the finished site for review within ${f.review_days} business days once we have everything we need from you. Two revision rounds are included.

What's included: the design and the complete site files, delivered to you. What's not included: hosting, updates, lead alerts, and phone answering, those come with a monthly plan, which you haven't bought. Your domain and content are yours.

${FOOTER}`,
  },
  B2: {
    need: ['first', 'build_type', 'review_link', 'files_delivery_link'], oneOf: [['build_type', BUILD_TYPES]],
    subject: () => 'Your finished site is ready for review',
    body: (f) => `Hi ${f.first},

Your finished ${f.build_type} site is ready for your review:
${f.review_link}

Take a look and reply with any changes. Two revision rounds are included. When you approve the final version, your complete site files are delivered here: ${f.files_delivery_link}

Reminder: this is a design-and-files build. Hosting, updates, lead alerts, and phone answering aren't included without a monthly plan.

${FOOTER}`,
  },
  B3: {
    need: ['first', 'files_delivery_link', 'build_type'], oneOf: [['build_type', BUILD_TYPES]],
    subject: () => 'Your site files are yours. Build complete',
    body: (f) => `Hi ${f.first},

Your build is complete and your complete site files are delivered: ${f.files_delivery_link}

Included in what you bought: the design and files for your ${f.build_type}, two revision rounds, and your domain registered in your name. Not included: hosting, updates, lead alerts, or phone answering.

If you'd like us to host it, keep it updated, and forward quote requests to your email as they come in, a monthly plan can be added. Reply and we'll set it up. No pressure either way; the files are yours regardless.

${FOOTER}`,
  },
  /* ---- H. legal and billing notices (v3.8) ---- */
  servicesPaused: {
    need: ['first', 'amount', 'invoice_date', 'paused_list', 'cancel_date'],
    subject: () => 'Your plan services are paused until your invoice is paid',
    body: (f) => `Hi ${f.first},

Your invoice of ${f.amount} from ${f.invoice_date} is still unpaid after 14 days, so your plan services are paused as of today. Your website stays online and your form alerts keep coming to your email.

Paused until the invoice is paid: ${f.paused_list}.

To pay it, open Plan & billing in your dashboard: ${DASH}
Services come back on once the payment goes through.

If the invoice is still unpaid on ${f.cancel_date}, 30 days after it first failed, your plan may be cancelled.

If anything above looks wrong, reply to this email.

${FOOTER}`,
  },
  legalNotice: {
    need: ['first', 'effective_date', 'comp_line'],
    subject: (f) => `Our terms are changing on ${f.effective_date}`,
    body: (f) => `Hi ${f.first},

We rewrote our Terms, Privacy Policy and cancellation page in plain language. They apply to your account from ${f.effective_date}, 30 days from today. Until then your current terms stay in force.

What changed:

- Site files. They now unlock once you've paid the build-only price in total (your build fee plus paid plan months), and you have 60 days after cancelling to pay any balance and take them. This replaces the old rule tied to one month of your plan fee.
- Cancelling. You can cancel in your account in two taps, or by email. Your site stays up to the end of the period you paid for, then goes offline. Your domain stays yours.
- Unpaid invoices. After 14 days unpaid, plan services pause while your site and form alerts stay on. After 30 days the plan may be cancelled.
- Yearly billing. A paid year runs to its end, and unused months are not refunded.
- Plan names. Core is now called ${PLAN_NAMES.core}. The service is the same.
- Privacy. The policy now lists every provider we use and how long we keep each kind of record.

${f.comp_line}

Read the new versions:
${SITE}/terms/
${SITE}/privacy/
${SITE}/cancel/
The version you agreed to stays at ${SITE}/terms/${f.previous_version || '2026-12-13'}/

The next time you sign in, your account asks you to accept the new terms. If you don't want to continue under them, you can cancel before ${f.effective_date}: ${SITE}/cancel/

Questions? Reply to this email.

${FOOTER}`,
  },
};

// Values code computes (dates, amounts, chosen sentences). A blank or a leaked placeholder in one of
// these is a bug upstream, so it holds the send. Words people typed (a title, a message) are not scanned.
const COMPUTED = /(^|[^a-z])(undefined|null|NaN|Invalid Date)([^a-z]|$)|\{[a-z_]+\}/i;
const TYPED = new Set(['first', 'business', 'title', 'request_title', 'quoted_reply_text', 'quoted_message_text', 'names', 'submitted_fields', 'submitter_name', 'missing_items', 'issue_list']);

// render('F4', fields) → { ok: true, subject, text } or { ok: false, missing: ['site_address', …] }.
function render(id, fields = {}) {
  const t = T[id];
  if (!t) return { ok: false, missing: ['template'], unknown: true };
  const f = { ...fields };
  const missing = [];
  for (const k of t.need) {
    const v = f[k];
    const filled = Array.isArray(v) ? v.length > 0 : typeof v === 'number' ? Number.isFinite(v) : text(v) !== '';
    if (!filled) missing.push(k);
    else if (!TYPED.has(k) && typeof v === 'string' && COMPUTED.test(v)) missing.push(k);
  }
  for (const [k, allowed] of t.oneOf || []) if (!missing.includes(k) && !allowed.includes(f[k])) missing.push(k);
  if (t.check) for (const k of t.check(f)) if (!missing.includes(k)) missing.push(k);
  if (missing.length) return { ok: false, missing };
  return { ok: true, subject: t.subject(f), text: t.body(f), internal: !!t.internal };
}

const IDS = Object.keys(T);
const CLIENT_IDS = IDS.filter((k) => !T[k].internal);

module.exports = {
  _T: T, // the raw texts, for the test that compares them with the pack
  render, IDS, CLIENT_IDS, ADDRESS, FOOTER, ALERT_FOOTER, SITE, DASH, TZ, PLAN_NAMES, BUILD_TYPES, REVIEW_DAYS, STATUSES,
  money, day, businessSuffix, submitterName, fileCountPhrase, fileList, reviewDays,
  f1Domain, freeMonthLine, firstChargeLine, chargeStatusLine, domainLine, domainStep, filesLine, balanceLine, refundLine, noRefundLine, issueList, pausedList, compLine,
  LEGAL_LINKS, CANCEL_SUMMARY,
};
