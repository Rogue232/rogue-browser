// PENDING ATTORNEY REVIEW before first paying client.
//
// The legal text of sunsteadstudio.com, in one place: Terms of Service, Privacy Policy and the
// Cancellation page. Written from the owner's plain-language source text (Dec 17, 2026). His wording and
// meaning are kept; nothing here adds a promise or a clause he did not give. Where the source is silent a
// visible TODO stands in the text instead of a guess, and `npm run ship:check` refuses to build the
// production bundle while one remains.
//
// Everything reads this file: the public pages (site-src/legal.mjs), the version table
// (legal-versions.json, written by `npm run legal:publish`), the agreement log (agreements.js) and the
// lawyer's export (`npm run legal:export`). Every price comes from the catalog. No price is typed here.
//
// A block is { p }, { ul }, { h3, id }, { table }, { ledger }, { todo } or { note }. `src` names the line
// of the owner's source the block carries ('L62'), 'owner Dec 17' for an answer he gave that day, 'catalog'
// for a price table, or 'kept' for a fact carried over from the Dec 13 version because the source is
// silent on it. `lawyer` is his own [LAWYER] note on that line: it goes in the export, never on the page.
const crypto = require('crypto');
const catalog = require('./catalog');

const { PLANS, BUILDS, EXTRAS, FILES_WINDOW_DAYS, ANNUAL_MULTIPLE, dollars } = catalog;

// How the business is named (owner, Dec 17, 2026): a sole proprietor with no LLC, and no personal name printed
// anywhere on the site, the Terms or the Privacy Policy.
const ENTITY = 'Sunstead Studio, a Florida business';
const COUNTY = 'Hillsborough County';
const EMAIL = 'hello@sunsteadstudio.com';
const ADDRESS = 'Sunstead Studio, 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559';
const MAIL = `<a href="mailto:${EMAIL}">${EMAIL}</a>`;

const lc = PLANS.core, fd = PLANS.front_desk, rr = PLANS.revenue_recovery;
const $ = dollars;
const P = {
  lc: $(lc.cents), lcYear: $(lc.cents * ANNUAL_MULTIPLE),
  fd: $(fd.cents), fdSetup: $(catalog.setupCents('front_desk')),
  rr: $(rr.cents), rrSetup: $(catalog.setupCents('revenue_recovery')),
  onePager: $(BUILDS.one_pager_launch.cents), website: $(BUILDS.website_launch.cents),
  onePagerOnly: $(BUILDS.one_pager_launch.noPlanCents), websiteOnly: $(BUILDS.website_launch.noPlanCents),
  page: $(EXTRAS.extra_page.cents),
};

// A worked files example, every figure from the catalog: a build, a plan and a number of paid months.
function example(planKey, buildKey, months) {
  const plan = PLANS[planKey], build = BUILDS[buildKey];
  const bal = catalog.filesBalance({ build: buildKey, buildPaidCents: build.cents, planPaidCents: plan.cents * months });
  const setup = catalog.setupCents(planKey);
  return {
    plan: plan.name, build: build.name.toLowerCase(), months,
    rows: [
      ['Build fee', $(build.cents)],
      [`${months} paid ${months === 1 ? 'month' : 'months'} at ${$(plan.cents)}`, $(plan.cents * months)],
      ['Paid in total', $(bal.paidCents), 'sum'],
      [`Build-only price of a ${build.name.toLowerCase()}`, $(bal.targetCents)],
      ['Balance to take your files', $(bal.remainingCents), 'total'],
    ],
    aside: setup ? `The ${$(setup)} setup fee doesn’t count.` : 'The free first month doesn’t count.',
    paid: $(bal.paidCents), remaining: $(bal.remainingCents), fee: $(build.cents), planPaid: $(plan.cents * months),
    unlockMonths: catalog.filesUnlockMonths(planKey, buildKey),
  };
}
const EX = {
  lc: example('core', 'website_launch', 4),
  fd: example('front_desk', 'website_launch', 2),
  rr: example('revenue_recovery', 'website_launch', 1),
};

const PRICE_TABLE = {
  caption: 'Prices today',
  head: ['What', 'Price'],
  rows: [
    ['One-pager, with a plan', P.onePager],
    ['Website, with a plan', P.website],
    ['Extra page', P.page],
    [lc.name, `${P.lc} a month, or ${P.lcYear} a year`],
    [fd.name, `${P.fd} a month, plus ${P.fdSetup} setup`],
    [rr.name, `${P.rr} a month, plus ${P.rrSetup} setup, while in pilot`],
  ],
};

/* ====================================================================== Terms of Service */
function terms() {
  return {
    key: 'terms', title: 'Terms of Service', path: '/terms/',
    intro: `These are the terms between you and ${ENTITY} in Lutz, Florida. They are written to be read. If anything here is unclear, email ${MAIL} before you pay.`,
    summary: {
      title: 'The short version',
      items: [
        { q: 'What happens if I cancel?', a: 'Cancel anytime from your account or by email. It stops the next charge, and service runs to the end of the period you paid for. Cancel within 30 days of go-live and we refund your build fee.', links: [['#cancelling', 'Cancelling and refunds'], ['/cancel/', 'How to cancel']] },
        { q: 'Who owns my website and domain?', a: 'Your domain is always yours, registered in your name. Your content is always yours. Your site files unlock when your total paid reaches the build-only price, or sooner if you pay the balance.', links: [['#files', 'Your site files'], ['#domain', 'Your domain']] },
        { q: 'What do you do with my customers’ calls and emails?', a: 'We use them only to run your service. We process your customers’ data for you and never sell it or use it to market anything of our own. Call recordings are deleted after 90 days.', links: [['#calls', 'Calls and recording'], ['/privacy/#customers', 'Your customers’ data']] },
      ],
    },
    sections: [
      { id: 'service', title: 'The service', blocks: [
        { p: `${ENTITY} in Lutz, Florida, builds and runs websites for local businesses.`, src: 'L44, owner Dec 17 (named as a Florida business)', lawyer: 'The owner is a sole proprietor with no LLC and asked that no personal name be printed. How the business should be named, and Florida fictitious-name registration.' },
        { p: 'Every plan is month-to-month, or yearly if you pay yearly. There is no contract term.', src: 'L46' },
        { p: 'We do not send text messages for you or to you.', src: 'L48' },
      ] },
      { id: 'plans', title: 'Plans', blocks: [
        { h3: `${lc.name}: ${P.lc} a month or ${P.lcYear} a year`, id: 'lead-catch' },
        { p: 'Your website, hosting, daily checks, SEO basics, Google Business Profile setup help, form alerts emailed to you as they come in, a monthly leads-caught report, and 2 small updates a month (about 15 minutes each; unused updates don’t roll over). Your first month is free.', src: 'L51' },
        { h3: `${fd.name}: ${P.fd} a month plus ${P.fdSetup} setup`, id: 'front-desk' },
        { p: `${lc.name} plus an AI phone assistant that answers calls you miss or that come after hours, takes the caller’s details and emails you a summary. There is no free month. The setup fee covers building and testing your line and does not count toward your files.`, src: 'L53' },
        { h3: `${rr.name}: ${P.rr} a month plus ${P.rrSetup} setup, while in pilot`, id: 'revenue-recovery' },
        { p: `${fd.name} plus follow-up emails on estimates you gave, reminder emails to past customers, a maintenance-plan signup page that bills through your own Stripe account, and a monthly report of jobs you mark as won from those emails. Setup does not count toward your files.`, src: 'L55' },
        { table: PRICE_TABLE, src: 'catalog' },
        { h3: 'Build-only (design and files only)', id: 'build-only' },
        { p: `Without a plan, a one-pager is ${P.onePagerOnly} and a website is ${P.websiteOnly}. Your preview is free: nothing is charged until you approve it. When you approve, you pay the build-only price and we deliver the finished site and its complete files. Hosting, updates, form alerts and phone answering are not included without a plan.`, src: 'owner Dec 17 (approved; from the Dec 13 Terms)', lawyer: 'No refund rule is stated for a build-only purchase.' },
      ] },
      { id: 'billing', title: 'Billing and your free month', blocks: [
        { p: 'Your build fee is due when you approve your preview and we start the live site.', src: 'L60' },
        { p: `<strong>${lc.name}.</strong> Your first month is free, starting the day your site goes live. We email you before the first charge. Your card is charged on day 31, the day your free month ends, and then monthly, or yearly if you pay yearly.`, src: 'L62', lawyer: 'Confirm free-trial and auto-renewal disclosure wording.' },
        { p: `<strong>${fd.name}.</strong> The ${P.fdSetup} setup fee is billed with your build fee when you approve your preview. The ${P.fd} a month starts the day your phone line goes live.`, src: 'owner Dec 17 (replaces L64 for Front Desk)' },
        { p: `<strong>${rr.name}.</strong> The first month and the setup fee are billed at signup.`, src: 'L64' },
        { p: '<strong>If a payment fails.</strong> Stripe retries it and we email you. If it is still unpaid after 14 days, plan services pause (updates, reports, call answering, recovery emails) but your site and form alerts stay on. After 30 days unpaid the plan may be cancelled.', src: 'L66, owner Dec 17' },
      ] },
      { id: 'cancelling', title: 'Cancelling and refunds', blocks: [
        { p: `Cancel anytime from your account or by emailing ${MAIL}. Cancelling stops the next charge; service runs to the end of the period you paid for. There are no refunds for partial months.`, src: 'L71' },
        { p: `Your site stays up to the end of the period you paid for, then goes offline. Your domain stays yours, and we keep your site files for ${FILES_WINDOW_DAYS} days.`, src: 'owner Dec 17' },
        { p: 'During your free month, the plan ends the day you cancel.', src: 'owner Dec 17' },
        { p: 'If you cancel within 30 days of go-live, we refund your build fee. You keep your domain. The site files stay with us unless you pay the files balance.', src: 'L73' },
        { p: `<strong>Yearly ${lc.name}.</strong> Cancel anytime; it runs to the end of the paid year. Unused months are not refunded. The full year counts toward your files the day you pay.`, src: 'L75, owner Dec 17' },
        { p: 'Setup fees are refunded only if you cancel before we start setup work.', src: 'L77' },
        { p: 'We never refund by automated process; refunds are made by the owner.', src: 'L79, owner Dec 17 (no personal name printed)' },
        { p: 'The <a href="/cancel/">cancellation page</a> walks through each step, with an example for every plan.', src: 'pointer' },
      ] },
      { id: 'files', title: 'Your site files', blocks: [
        { p: `Your site files unlock when your total paid reaches the build-only price: ${P.onePagerOnly} for a one-pager, ${P.websiteOnly} for a website, plus ${P.page} per extra page. Your build fee and your paid plan months count. Free months and setup fees don’t.`, src: 'L82' },
        { p: 'Leave before that and you can take your files by paying the remaining balance.', src: 'L84' },
        { ledger: EX.lc, src: 'L84' },
        { p: `After you cancel, you have ${FILES_WINDOW_DAYS} days to pay the remaining balance and take your files; after that we may delete them.`, src: 'L86' },
      ] },
      { id: 'domain', title: 'Your domain', blocks: [
        { p: 'Your domain is always yours, registered in your name. We never hold it. When you leave we help move it wherever you want, free.', src: 'L87' },
      ] },
      { id: 'ownership', title: 'Your content and who owns what', blocks: [
        { p: 'Your content (business name, logo, photos, words) is always yours.', src: 'L89' },
        { p: 'Our code and design are licensed to you while you’re on a plan and become yours when your files unlock.', src: 'L89' },
      ] },
      { id: 'credit', title: 'Footer credit and portfolio', blocks: [
        { p: 'A small “Site by Sunstead Studio” credit sits in the footer. It comes off when you take your files.', src: 'L91' },
        { p: 'We only show your site in our portfolio if you said yes at checkout.', src: 'L93' },
      ] },
      { id: 'calls', title: `Call answering and recording (${fd.name})`, blocks: [
        { p: 'Maya, the phone assistant, tells every caller at the start that they’re speaking with an AI assistant and that the call is recorded. Florida requires every party’s consent to record a call (Fla. Stat. 934.03), so the disclosure comes before anything else.', src: 'L96', lawyer: 'Confirm the exact disclosure line and that staying on the line counts as consent.' },
        { p: 'Maya only answers calls. She never makes outbound calls or sends texts.', src: 'L98' },
        { p: 'Maya can mishear or miss things. She is not an emergency service; she does not send emergency alerts. Callers with emergencies should call 911.', src: 'L100', lawyer: 'Liability wording for missed or misheard calls.' },
        { p: 'Recordings and transcripts are kept 90 days, then deleted.', src: 'L102' },
      ] },
      { id: 'recovery-emails', title: `Emails to your customers (${rr.name})`, blocks: [
        { p: 'Recovery emails go out in your business name, to your own customers, about work you quoted or did. You are the sender under CAN-SPAM; we send for you.', src: 'L105' },
        { p: 'You confirm you have a real customer relationship with everyone on the lists you give us and the right to email them.', src: 'L107' },
        { p: 'Every email carries your business’s physical address and a working unsubscribe link. Unsubscribes are honored immediately and kept for good. We stop a sequence the moment a customer replies.', src: 'L109', lawyer: 'Sender and address rules when we send for the client.' },
        { p: 'You approve the templates before anything sends.', src: 'L111' },
      ] },
      { id: 'your-stripe', title: `Your own Stripe (${rr.name})`, blocks: [
        { p: 'Maintenance-plan payments go straight to your own Stripe account. Sunstead never holds or touches your customers’ money.', src: 'L114' },
        { p: 'You set your plan prices and terms and handle your customers’ refunds and cancellations. We help you write clear terms for your plan page.', src: 'L116', lawyer: 'State auto-renewal laws for the client’s maintenance plans.' },
      ] },
      { id: 'acceptable-use', title: 'Acceptable use', blocks: [
        { p: 'We don’t build or run websites for illegal activity, defamation or deceptive practices. We may decline or end service for a site that falls into those.', src: 'owner Dec 17 (approved; from the Dec 13 Terms)' },
      ] },
      { id: 'limits', title: 'No guarantee and limits of liability', blocks: [
        { p: 'We help people who are already trying to reach you get through to you. We don’t promise a number of leads, calls, jobs, rankings or revenue.', src: 'L57' },
        { p: 'Our total liability is capped at what you paid us in the 3 months before a claim.', src: 'L130', lawyer: 'Cap, warranty disclaimer, indemnity.' },
        { p: 'The service is provided as is. We are not liable for indirect losses such as lost profits or lost customers. Nothing in these terms limits liability that the law does not allow to be limited.', src: 'owner Dec 17 (approved; from the Dec 13 Terms)', lawyer: 'Warranty disclaimer wording. There is no indemnity clause on the page: the owner left it to the attorney.' },
      ] },
      { id: 'price-changes', title: 'Price changes', blocks: [
        { p: 'We won’t raise your monthly price while you stay on your plan. If prices change for new clients, yours stays.', src: 'L68' },
      ] },
      { id: 'changes', title: 'Changes to these terms', blocks: [
        { p: 'We email you 30 days before any material change to these terms.', src: 'L132' },
        { p: 'Each version has a date and a number at the top of this page, and the version before it stays readable.', src: 'owner Dec 17' },
      ] },
      { id: 'law', title: 'Governing law', blocks: [
        { p: `Florida law governs these terms. Disputes are handled in ${COUNTY}, Florida.`, src: 'L134, owner Dec 17 (Hillsborough County)', lawyer: 'Governing law and venue.' },
      ] },
      { id: 'contact', title: 'Contact', blocks: [
        { p: `Email ${MAIL}, or write to ${ADDRESS}.`, src: 'kept' },
      ] },
    ],
  };
}

/* ====================================================================== Privacy Policy */
const PROVIDERS = [
  ['Stripe', 'Payments and billing'],
  ['Supabase', 'Accounts, the client dashboard, and lead and call records'],
  ['Resend', 'The emails the service sends'],
  ['Netlify', 'Hosting, website forms and the server code that runs the service'],
  ['Cloudflare', 'DNS and network delivery'],
  ['Google (Analytics)', 'Visit statistics on our site and on the websites we run for clients'],
  ['Porkbun (domains)', 'Domain registration'],
  ['Retell', `Answers, records and transcribes ${fd.name} calls`],
  ['Telnyx', 'Phone numbers and call routing'],
  ['ElevenLabs', 'The phone assistant’s voice'],
  ['OpenAI', 'The language model behind the phone conversation'],
  ['Anthropic', 'Helps us write and build a client’s website from the materials the client sends'],
];
const RETENTION = [
  ['Leads and call summaries', `Your account’s life, plus ${FILES_WINDOW_DAYS} days`],
  ['Call recordings and transcripts', '90 days'],
  ['Billing and tax records', '7 years'],
  ['Logs', '30 days'],
  ['Analytics', '14 months'],
];

function privacy() {
  return {
    key: 'privacy', title: 'Privacy Policy', path: '/privacy/',
    intro: `What ${ENTITY} in Lutz, Florida, collects, why, who handles it, and how long we keep it.`,
    summary: {
      title: 'The short version',
      items: [
        { q: 'What do you do with what you collect?', a: 'We use it only to run your service.', links: [['#why', 'Why we collect it']] },
        { q: 'What about my customers’ calls and emails?', a: 'We process your customers’ data for you and never sell it or use it to market anything of our own.', links: [['#customers', 'Your customers’ data']] },
        { q: 'How long do you keep recordings?', a: 'Call recordings and transcripts are kept 90 days, then deleted.', links: [['#retention', 'How long we keep it']] },
      ],
    },
    sections: [
      { id: 'collect', title: 'What we collect', blocks: [
        { ul: ['Your account and billing details.', 'Your site’s form submissions.', `${fd.name} call recordings and summaries.`, `The customer lists you give us for ${rr.name}.`], src: 'L119' },
        { p: 'If you fill in a form on our own site, we get what you type into it: your name, email, phone if you give it, business details and your message.', src: 'kept' },
        { p: 'Payments run through Stripe. We never see your full card number.', src: 'kept' },
      ] },
      { id: 'why', title: 'Why we collect it', blocks: [
        { p: 'We use what we collect only to run your service.', src: 'L119' },
      ] },
      { id: 'providers', title: 'Who processes it', blocks: [
        { p: 'These service providers handle data for us. Each gets only what its job needs.', src: 'L123' },
        { table: { caption: 'Service providers', head: ['Provider', 'What it does'], rows: PROVIDERS }, src: 'L123 (names), kept (what each does)' },
      ] },
      { id: 'retention', title: 'How long we keep it', blocks: [
        { table: { caption: 'Retention schedule', head: ['What', 'Kept for'], rows: RETENTION }, src: 'L125' },
      ] },
      { id: 'customers', title: 'Your customers’ data', blocks: [
        { p: 'We process your customers’ data for you and never sell it or use it to market anything of our own.', src: 'L121' },
        { p: `${rr.name} emails go out in your business name, to your own customers. You are the sender; we send for you.`, src: 'L105' },
      ] },
      { id: 'recordings', title: 'Call recordings', blocks: [
        { p: `On ${fd.name}, Maya tells every caller at the start that they’re speaking with an AI assistant and that the call is recorded.`, src: 'L96' },
        { p: 'Recordings and transcripts are kept 90 days, then deleted.', src: 'L102' },
      ] },
      { id: 'analytics', title: 'Analytics', blocks: [
        { p: 'We use Google Analytics on sunsteadstudio.com, the client portal and the websites we run for clients, to see how visitors use them: pages viewed, approximate location, device type and how they arrived. It uses cookies and sends this to Google, which processes it for us. We do not use it to identify individual visitors.', src: 'L123, kept' },
        { p: 'We keep analytics for 14 months. You can block it by blocking cookies or with Google’s opt-out browser add-on. We set no advertising cookies and run no ad trackers.', src: 'L125, kept' },
      ] },
      { id: 'rights', title: 'Your rights and requests', blocks: [
        { p: `Ask us anytime to see, export or delete your data at ${MAIL}.`, src: 'L127' },
        { p: 'If we ever learn of a breach that touches your data or your customers’ data, we tell you within 10 days and help you notify anyone affected.', src: 'L127', lawyer: 'Matches Fla. Stat. 501.171 agent duty.' },
      ] },
      { id: 'contact', title: 'Contact', blocks: [
        { p: `Email ${MAIL}, or write to ${ADDRESS}.`, src: 'kept' },
      ] },
    ],
  };
}

/* ====================================================================== Cancellation */
function cancellation() {
  return {
    key: 'cancellation', title: 'How cancelling works', path: '/cancel/',
    intro: 'Cancel anytime, online, in two taps. No call or email needed.',
    sections: [
      { id: 'how', title: 'How to cancel', blocks: [
        { steps: ['Sign in to your account and open Plan &amp; billing.', 'Press Cancel plan. You see the date your service ends and your files balance.', 'Press Cancel my plan. We email you a confirmation.'], src: 'L71' },
        { p: `Or email ${MAIL} and we cancel it for you.`, src: 'L71' },
        { cta: ['/portal/', 'Sign in to cancel'] },
      ] },
      { id: 'when', title: 'When it takes effect', blocks: [
        { p: 'Cancelling stops the next charge. Service runs to the end of the period you paid for. There are no refunds for partial months.', src: 'L71' },
        { p: 'During your free month, the plan ends the day you cancel.', src: 'owner Dec 17' },
        { p: `On yearly ${lc.name}, it runs to the end of the paid year. Unused months are not refunded.`, src: 'L75, owner Dec 17' },
        { p: 'Your site stays up to the end of the period you paid for, then goes offline.', src: 'owner Dec 17' },
      ] },
      { id: 'keep', title: 'What you keep', blocks: [
        { ul: [
          '<strong>Your domain.</strong> It is always yours, registered in your name. When you leave we help move it wherever you want, free.',
          '<strong>Your content.</strong> Your business name, logo, photos and words are always yours.',
          `<strong>Your site files,</strong> once your total paid has reached the build-only price, or when you pay the balance within ${FILES_WINDOW_DAYS} days of cancelling.`,
        ], src: 'L87, L89, L82, L86' },
      ] },
      { id: 'refunds', title: 'Refunds', blocks: [
        { p: 'If you cancel within 30 days of go-live, we refund your build fee. You keep your domain. The site files stay with us unless you pay the files balance.', src: 'L73' },
        { p: 'Setup fees are refunded only if you cancel before we start setup work.', src: 'L77' },
        { p: 'We never refund by automated process; refunds are made by the owner.', src: 'L79, owner Dec 17 (no personal name printed)' },
      ] },
      { id: 'files-balance', title: 'Your files balance', blocks: [
        { p: `Your site files unlock when your total paid reaches the build-only price: ${P.onePagerOnly} for a one-pager, ${P.websiteOnly} for a website, plus ${P.page} per extra page. Your build fee and your paid plan months count. Free months and setup fees don’t.`, src: 'L82' },
        { p: `The balance is what is left. After you cancel, you have ${FILES_WINDOW_DAYS} days to pay it and take your files; after that we may delete them. Your account shows your balance before you confirm.`, src: 'L84, L86' },
      ] },
      { id: 'examples', title: 'An example for each plan', blocks: [
        { p: 'Each example is a website. The figures are today’s prices.', src: 'L84' },
        { ledgers: [EX.lc, EX.fd, EX.rr], src: 'L84, catalog' },
      ] },
    ],
  };
}

/* ====================================================================== text, hashes, lists */
const DOCS = { terms, privacy, cancellation };
const doc = (key) => DOCS[key]();

const untag = (s) => String(s).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const ledgerText = (l) => [`Example: ${l.build} on ${l.plan}, ${l.months} paid ${l.months === 1 ? 'month' : 'months'}.`, ...l.rows.map((r) => `${r[0]}: ${r[1]}`), l.aside];

// The words of one block, one line per paragraph, list item or table row.
function blockText(b) {
  if (b.p) return [untag(b.p)];
  if (b.h3) return [untag(b.h3)];
  if (b.ul) return b.ul.map((x) => `- ${untag(x)}`);
  if (b.steps) return b.steps.map((x, i) => `${i + 1}. ${untag(x)}`);
  if (b.table) return [b.table.caption, ...b.table.rows.map((r) => r.map(untag).join(': '))];
  if (b.ledger) return ledgerText(b.ledger);
  if (b.ledgers) return b.ledgers.flatMap(ledgerText);
  if (b.todo) return [`TODO: ${untag(b.todo)}`];
  return [];
}

// The document as plain text: what a client agrees to, and what the SHA-256 hash is taken over.
function plainText(key) {
  const d = doc(key);
  const out = [d.title, '', untag(d.intro), ''];
  if (d.summary) {
    out.push(d.summary.title);
    d.summary.items.forEach((i) => out.push(`${untag(i.q)} ${untag(i.a)}`));
    out.push('');
  }
  d.sections.forEach((s, n) => {
    out.push(`${n + 1}. ${untag(s.title)}`);
    s.blocks.forEach((b) => out.push(...blockText(b)));
    out.push('');
  });
  return out.join('\n').trim() + '\n';
}
const hash = (key) => crypto.createHash('sha256').update(plainText(key), 'utf8').digest('hex');

// Every TODO still standing in a document, and every placeholder. The production bundle waits on these.
function todos(key) {
  const d = doc(key);
  return d.sections.flatMap((s, n) => s.blocks.filter((b) => b.todo).map((b) => ({ document: key, section: `${n + 1}. ${untag(s.title)}`, todo: untag(b.todo) })));
}
// Every block with where it came from: the clause table in the handback and in the lawyer's export.
function clauses(key) {
  const d = doc(key);
  return d.sections.flatMap((s, n) => s.blocks.filter((b) => b.src && !b.todo).map((b) => ({
    document: key, section: `${n + 1}. ${untag(s.title)}`, src: b.src, lawyer: b.lawyer || null, text: blockText(b).join(' '),
  })));
}

module.exports = { ENTITY, COUNTY, EMAIL, ADDRESS, PROVIDERS, RETENTION, EX, DOC_KEYS: Object.keys(DOCS), doc, plainText, hash, todos, clauses, untag, blockText };
