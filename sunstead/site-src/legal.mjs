// Terms and Privacy: the live text, word for word (site-src/legal/*.live.html, copied from
// sunsteadstudio.com on Dec 6 2026), restyled, with only these edits. Each edit must match exactly
// once, or the build stops, so nothing changes by accident.
//   1. Every Core price is $150, and the free-month line reads as required.
//   2. Added: the plan-change clause.
//   3. Added: how leads are counted.
//   4. "launch fee" is never used on public pages: it reads "build fee", the name these terms already
//      use for the same charge ("A build fee covers building your website").
//   5. "Last updated" moves to the date of these edits.
//   6. Dec 7, 2026 (owner's instruction): the new build prices ($950 / $1,950 / $200 a page), the Ambitious
//      Build (quoted free), and the ownership split in plain words: the domain is the client's, forever;
//      the website is part of the plan, and theirs for one month of the plan if they leave. This replaces
//      the old "files are yours after the first monthly payment" rule in sections 3, 9 and 10.
//   7. Dec 12, 2026 (owner's instruction, trust build): Terms §7 "Text messaging" becomes "Your data"
//      (ownership, processing, subprocessors, export and deletion, the client's side); every plan price,
//      the Front Desk setup fee and the build-only prices; §13 explains the dashboard re-accept. The
//      Privacy Policy loses its text-messaging section (no plan sends texts) and gains the lead-data,
//      call-recording, retention, GA4 and subprocessor sections. Versions live in netlify/lib/legal.js.
//   8. Dec 13, 2026 (owner's instruction, the alignment list): the preview is free and the build fee is
//      due only on approval (§2); the first monthly charge and the refund deadline are one date, the day
//      the free month ends, about day 31 after go-live (§2, §9, §10); annual billing (§2, §9, §10); the
//      site-files rule in the owner's words, the same on the site, the FAQ and the cancellation emails
//      (§3, §9, §10: FILES_RULE in lib.mjs); build-only exclusions (§2); the setup fee is charged on
//      approval (§2); portfolio permission is an optional question, not a default (§8); the mailing address.
//      Privacy: GA4 on the websites we run for clients, the abuse-protection records, the address.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, P, page, breadcrumb, AMBITIOUS, ADDRESS_LINE } from './lib.mjs';
// Dec 16, 2026: the offer reset (Lead Catch, Front Desk, Revenue Recovery, the new site-files rule)
// changed the site, the FAQ, the emails and the catalog, and left these Terms as they were on purpose:
// the owner rebuilds the Terms as their own job, and both ship in one production deploy. Until that
// rebuild lands, the annual-billing sentence the Terms print is frozen here, word for word as of Dec 13,
// so nothing in the Terms text moved when lib.mjs's ANNUAL changed.
const ANNUAL = 'Core and Autopilot may be billed annually: 10× your locked monthly rate (two months free), charged about day 31 after go-live for the first year, then yearly. Your rate is grandfathered at the rate you signed up under. Monthly plans are month-to-month; annual plans renew yearly and can be cancelled anytime before renewal.';

const require = createRequire(import.meta.url);
const { LEGAL, CONSENT_TEXT } = require(path.join(ROOT, 'netlify/lib/legal.js'));

const TERMS_SMS = '<h2>7. Text messaging</h2>\n      <p>If you give us a mobile number, you agree to receive service-related text messages from Sunstead Studio about your website and account — for example, an alert when your site gets a quote request. Consent to texts is not a condition of buying anything from us. You can opt out at any time by replying STOP; the texts stop, and your service continues. Reply HELP for help, or email us at <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>. Message and data rates may apply, and message frequency varies.</p>';

// The service providers that process client and customer data, in the Terms (§7) and the Privacy Policy.
const FRONT_DESK_VENDORS = 'Retell AI (answers, records and transcribes calls), Telnyx (phone numbers and call routing), ElevenLabs (the voice) and OpenAI (the language model behind the conversation)';
const VENDORS = 'Supabase (accounts, the client dashboard, and lead and call records), Stripe (payments and billing), Resend (the emails the service sends), Netlify (hosting, website forms and the server code that runs the service), Cloudflare (DNS and network delivery), Google (our own email, analytics on our own site and on the websites we run for clients, and your Google numbers when you connect them), Porkbun (domain registration) and Anthropic (helps us write and build your website from the materials you send)';

const TERMS_YOUR_DATA = `<h2>7. Your data</h2>
      <ul>
        <li><strong>It’s yours.</strong> You own your business data and your customers’ data: the leads, calls, messages and customer details your website and plan collect, and everything you send us for your site.</li>
        <li><strong>We use it only to run your service.</strong> We process it to host your website, deliver your leads, answer your calls on the Front Desk plan, send the emails your plan includes, prepare your monthly report, bill you and support you. Nothing else.</li>
        <li><strong>Never sold, never shared for marketing.</strong> We never sell your data or your customers’ data, and we never share it for anyone else’s marketing.</li>
        <li><strong>Who processes it for us.</strong> A short list of service providers, each with only what its job needs: ${VENDORS}. On the Front Desk plan, also ${FRONT_DESK_VENDORS}. Our <a href="/privacy.html">Privacy Policy</a> keeps this list current.</li>
        <li><strong>Getting it out, and deleting it.</strong> You can download your leads and call records from your client dashboard at any time, and for 30 days after your plan ends. Within 60 days after your plan ends we delete your account, leads, call records and uploaded files, except billing and tax records, which we keep as long as the law requires (7 years). Call recordings and full transcripts are deleted after 90 days in any case.</li>
        <li><strong>Your side.</strong> You’re responsible for having the right to collect your customers’ information and for how you use the leads you receive, including following the laws on contacting people. We help with the first part: your website’s forms carry a consent line, and a Front Desk line tells every caller the call is recorded.</li>
      </ul>`;

const PRIVACY_VENDORS_OLD = '<p>We use a small set of service providers who process information on our behalf: Google (email and analytics), Supabase (client accounts and request data), Stripe (payments), Resend (transactional email), and Netlify and Cloudflare (hosting). Each only gets what it needs to do its job. We do not sell or rent your information to anyone, and we do not share it for anyone else\'s marketing.</p>';
const PRIVACY_VENDORS_NEW = `<p>We use a small set of service providers who process information on our behalf. Each only gets what it needs to do its job:</p>
      <ul>
        <li>${VENDORS
          .replace('your Google numbers when you connect them', 'a client’s Google numbers when the client connects them')
          .replace('your website from the materials you send', 'a client’s website from the materials the client sends')
          .replace(/\), /g, ')</li>\n        <li>').replace(/\) and /, ')</li>\n        <li>')}</li>
        <li>For Front Desk phone lines and our own demo line: ${FRONT_DESK_VENDORS}</li>
      </ul>
      <p>We do not sell or rent your information to anyone, and we do not share it for anyone else’s marketing.</p>`;

const PRIVACY_SMS = `<h2>Text messaging</h2>
      <p>If you give us a mobile phone number — when you sign up, or when you ask us for updates — we use it to send you text messages about your account and your website. Here is how that works:</p>
      <ul>
        <li><strong>What the texts are.</strong> Service texts only: things like an alert when your site gets a quote request, or a notice about your account or service. We send marketing texts only if you separately opt in to them.</li>
        <li><strong>Frequency and rates.</strong> Message frequency varies — it depends on activity on your site and account. Message and data rates may apply, depending on your carrier and plan.</li>
        <li><strong>Opting out.</strong> Reply STOP to any text to opt out at any time. Opting out stops the texts; it does not stop service emails about your account, and it does not cancel your plan.</li>
        <li><strong>Your number stays yours.</strong> We never sell, rent, or share your phone number with third parties for their marketing.</li>
      </ul>`;
const PRIVACY_CLIENT_SITES = `<h2>People who contact our clients</h2>
      <p>We build and run websites for other businesses. When you send a quote request or a contact form on one of those websites, your name, contact details and what you wrote go to that business: by email, and into its client dashboard, where the business can see and download them. If the business’s plan includes it, we also send emails in the business’s name: an instant reply, up to two follow-ups that stop when you reply or the job is settled, and a review request once the job is done. We process this information only on the business’s behalf. The business decides how to use it, and its own privacy policy applies.</p>
      <h2>Phone calls and recordings</h2>
      <p>If you call a business on our Front Desk plan, or Sunstead’s own demo line, an AI voice assistant answers. The call is recorded and transcribed, and the line tells you so at the start of the call. The recording, transcript and a short summary go to the business you called (for the demo line, to us). Recordings and full transcripts are deleted after 90 days. The call record (time, length, the number you called from, your name if you gave it, the summary and a tag such as “New lead”) stays with the business’s account so it can be counted in its reports.</p>
      <h2>Visit statistics on our clients’ websites</h2>
      <p>Websites we run for clients use Google Analytics 4, with a separate GA4 property for each business. It records pages viewed, approximate location, device type and how you arrived. GA4 uses cookies and sends this information to Google, which processes it for that business and for us as the company running its site. GA4 data is kept for 14 months and is not used to identify individual visitors. You can block it by blocking cookies or with Google’s opt-out browser add-on, and the site still works.</p>
      <p>Some of those websites also use our own visit counter. It uses no cookies and stores no IP address. It records the page path (never the rest of the address), the site you came from, your device type and screen size, and clicks on call, email and quote buttons. To count visitors without identifying them, it makes a one-way code from your connection and a key that changes every day and is deleted after two days, so a visit can’t be traced back to you or linked across days. It turns itself off when your browser sends Do Not Track or Global Privacy Control. Raw visit records are deleted after 90 days; only daily totals are kept.</p>`;

const PRIVACY_RETENTION_OLD = '<p>Inquiry emails are kept while a conversation or working relationship is active. Account and request records are kept while your account exists and for a reasonable period after (for billing records and dispute handling). You can ask us to delete your information at any time — see below.</p>';
const PRIVACY_RETENTION_NEW = `<ul>
        <li><strong>Inquiries.</strong> Emails from our own quote and contact forms are kept while the conversation or working relationship is active.</li>
        <li><strong>Client accounts, leads and calls.</strong> Kept while the account is open. After a plan ends, the client can still download leads and call records for 30 days, and within 60 days we delete the account, leads, call records and uploaded files.</li>
        <li><strong>Call recordings and full transcripts.</strong> 90 days.</li>
        <li><strong>Billing and tax records.</strong> 7 years, as tax law requires.</li>
        <li><strong>Records of what was agreed.</strong> Consent records and records of account changes (two-step sign-in turned on or off, exports, deletion requests) are kept with billing records, so either of us can show what was agreed and done.</li>
        <li><strong>Server logs, sign-in records and abuse-protection counts.</strong> 30 days. An address we block stays on our block list until we lift the block.</li>
        <li><strong>Google Analytics, on our own site and on the websites we run for clients.</strong> 14 months.</li>
      </ul>
      <p>You can ask us to delete your information at any time; see below.</p>`;

function apply(src, edits, label) {
  let out = src;
  for (const [from, to, times = 1] of edits) {
    const n = out.split(from).length - 1;
    if (n !== times) throw new Error(`${label}: expected ${times} match(es) for "${from.slice(0, 60)}…", found ${n}`);
    out = out.split(from).join(to);
  }
  if (/launch fee|launch-fee/i.test(out)) throw new Error(`${label}: "launch fee" still present`);
  if (/\$130/.test(out)) throw new Error(`${label}: an old $130 price is still present`);
  if (/\$(250|500|100)\b(?! a month| per month|\/mo)/.test(out.replace(/Autopilot[^.]*\$250/g, ''))) throw new Error(`${label}: an old build price ($250, $500 or $100) is still present`);
  if (/first monthly plan payment has gone through|one month of your plan|this buyout does not apply/.test(out)) throw new Error(`${label}: an old site-files rule is still present`);
  // The order of events (owner, Dec 13, 2026): the preview is free, and the first charge is tied to the date the free month ends.
  if (/in full when you start|before we build your preview|30 days after your site goes live|charged at signup/.test(out)) throw new Error(`${label}: an old payment-order or charge-date line is still present`);
  // No plan sends text messages (owner, Dec 12, 2026): no texting wording on either page.
  if (/text messag|\btexts\b|\bSMS\b|reply STOP|reply HELP/i.test(out)) throw new Error(`${label}: text-message wording is still present`);
  return out;
}

// "On this page": every h2 gets an id, and a list of them goes in after the intro. On a phone it is a
// closed <details>; from 1024px it sits open in the right-hand rail and follows the reader down
// (assets/site.js opens it there; without the script it is one tap away).
const slug = (s) => s.toLowerCase().replace(/&[a-z]+;|’|'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function withToc(html, label) {
  const items = [];
  let out = html.replace(/<h2>([\s\S]*?)<\/h2>/g, (_, text) => {
    const id = slug(text.replace(/<[^>]+>/g, ''));
    items.push({ id, text });
    return `<h2 id="${id}">${text}</h2>`;
  });
  if (new Set(items.map((i) => i.id)).size !== items.length) throw new Error(`${label}: two sections share an id`);
  const nav = `<details class="legal-nav" data-open-wide>
        <summary>On this page</summary>
        <ol>${items.map((i) => `<li><a href="#${i.id}">${i.text}</a></li>`).join('')}</ol>
      </details>`;
  const anchor = /(<p class="intro">[\s\S]*?<\/p>)/;
  if (!anchor.test(out)) throw new Error(`${label}: no intro paragraph to put the section list after`);
  return out.replace(anchor, `$1\n      ${nav}`);
}

export function terms() {
  const src = readFileSync(path.join(ROOT, 'site-src/legal/terms.live.html'), 'utf8');
  const out = apply(src, [
    ['Last updated: December 2, 2026', `Last updated: ${LEGAL.terms.updated}`],
    // 6 + 8. prices, the Ambitious Build, the free preview and build-only
    ['Builds: One-Pager $250, Website $500 (up to 6 pages). Extra pages are $100 each. You pay the launch fee in full when you start your build, before we build your preview. Builds include two revision rounds; further changes are handled under your plan or quoted as one-off work.</li>',
      `Builds: One-Pager ${P.onePager}, Website ${P.website} (up to 6 pages). Extra pages are ${P.extraPage} each. An ${AMBITIOUS.name} (a custom scope: 10 or more pages, custom animation, more than one location or integrations) has no fixed price: we quote it free before any work starts, and it runs on a plan like every build.</li>
        <li><strong>Your preview is free.</strong> We build it first, at $0, with no card required. The build fee becomes due only when you approve your preview: before approval there is no charge, no card hold and no obligation of any kind. Request changes or walk away before approval and you owe nothing. A preview you don’t approve stays with us and is not handed over. On approval you pay the build fee in full and start your plan. Builds include two revision rounds; further changes are handled under your plan or quoted as one-off work.</li>
        <li><strong>Build-only (design and files only).</strong> Without a plan, the One-Pager is ${P.onePagerNoPlan} and the Website is ${P.websiteNoPlan}. Your preview is free, same as plan builds: nothing is charged until you approve it. On approval you pay the build-only fee and we deliver the finished site and complete files. Hosting, updates, lead alerts, and phone answering are not included without a monthly plan.</li>`],
    ['extra pages are $100 each, and redesigns', `extra pages are ${P.extraPage} each, and redesigns`],
    // 6 + 8. who owns what, and the site-files rule (FILES_RULE in lib.mjs, the same three conditions)
    ['<h2>3. Your domain, your files</h2>', '<h2>3. Your domain and your website</h2>'],
    ["<li>You own your domain name. Your website's files become yours once your first monthly plan payment has gone through; section 9 explains how you can get them if you cancel before that.</li>",
      '<li><strong>Your domain is 100% yours, forever.</strong> We register the one you pick, in your name, and if you ever leave it transfers back to you free (section 9).</li>\n        <li><strong>Your website is built and run as part of your plan.</strong> That’s how the price works. Your site files unlock after your first paid month. If you cancel before that, your files unlock for one month at your plan rate. Either way, the offer expires 60 days after cancellation (section 9).</li>'],
    ['If your first monthly plan payment has gone through, we send you your site files, which you can host anywhere; if it has not, section 9 sets out how you can still get them. Once a site is hosted outside Sunstead',
      'Section 9 sets out how you get your site files when you leave; once you have them, you can host them anywhere. Once a site is hosted outside Sunstead'],
    ['If your first monthly plan payment has gone through, we send you your complete site files within 7 days. If you cancel before that first payment — for example during your free month — the site files stay with us, but you can still get them within 60 days of cancelling by paying one month at your plan rate; after 60 days we may delete them. If you take the launch-fee refund in section 10, the files are not handed over and this buyout does not apply.',
      'Your domain comes back to you either way (below).</p>\n      <p><strong>Your site files.</strong> Your site files unlock after your first paid month: once a month of your plan that you paid for is complete (on annual billing, the first month after your annual payment). If you cancel after that, tell us where to send them and we send your complete site files within 7 days. If you cancel before your first paid month, for example during your free month, your files unlock for one month at your plan rate: pay it and we send your complete site files within 7 days. Either way, the offer expires 60 days after cancellation, and after that we may delete the files. A build-fee refund under section 10 does not include the site files; the one-month option still applies.'],
    // 8. cancellation: annual billing
    ['Cancellation takes effect at the end of the current billing period (or, during the free month, immediately — you are never charged).',
      'Cancellation takes effect at the end of the current billing period (or, during the free month, immediately, with no monthly charge). On annual billing, cancelling stops the next renewal, and your plan runs to the end of the year you have paid for.'],
    ['One exception: if you cancel within 30 days of your site going live and take the launch-fee refund in section 10, you keep your domain but the site files are not handed over.',
      'If you take the build-fee refund in section 10, you keep your domain; the site files are not part of the refund.'],
    // 1 + 8. plans, the free month and the one date that is both the first charge and the refund deadline
    ['Every build runs on the Core plan: $130/month. The plan is month-to-month. There are no contracts and no cancellation fees.',
      `Every build runs on a plan (Core ${P.core}/month, Autopilot ${P.autopilot}/month or Front Desk ${P.frontDesk}/month) unless you buy it build-only (below). Monthly plans are month-to-month: there are no contracts and no cancellation fees. Annual billing is optional and described below.`],
    ['<li>Your first month on the Core plan is free. The free month starts the day your website goes live — your first $130 monthly charge is 30 days after your site goes live, never at signup or checkout. Cancel before that first charge and the plan costs you nothing.</li>',
      `<li>On the Core (${P.core}/month) and Autopilot (${P.autopilot}/month) plans, your first month is free. The free month starts the day your website goes live, never at signup or checkout. Your first monthly charge lands on the day your free month ends, about day 31 after your site goes live. We set that date when your site goes live, show it in your client dashboard and email it to you a few days before. Cancel before that date and the plan costs you nothing, and your build fee is refunded (section 10).</li>
        <li>The Front Desk plan (${P.frontDesk}/month) has no free month: its monthly billing starts the day your phone service goes live. Front Desk also has a one-time phone setup of ${P.phoneSetup}, charged with your build fee when you approve your preview. It covers your phone number, the phone agent built on your business details, call forwarding set up with your carrier, and live test calls. Once your phone line has been set up, the setup fee is not refundable.</li>
        <li><strong>Annual billing.</strong> ${ANNUAL} The first annual charge lands on the same date a first monthly charge would: the day your free month ends. We email you about 30 days before each yearly renewal. Front Desk is not offered on annual billing.</li>`],
    // 2. plan changes, added after the price-lock line
    ['Prices for existing subscribers stay at the rate they signed up at if our prices rise, unless they cancel and rejoin.</li>',
      'Prices for existing subscribers stay at the rate they signed up at if our prices rise, unless they cancel and rejoin.</li>\n        <li>Changing plans: you can move to a different plan at any time. The new rate starts on your next billing cycle. If you move off the Front Desk plan, its phone answering ends at the end of the period you have already paid for.</li>'],
    // 3. how leads are counted, added to section 1
    ['fixes are always included and never count against them.</p>',
      'fixes are always included and never count against them.</p>\n      <p>How leads are counted: every submission through your website’s forms is a lead. On the Front Desk plan, every answered call tagged “New lead” is a phone lead. Leads and phone leads are always counted and reported separately.</p>'],
    // 7. section 7: "Text messaging" (no plan sends texts) becomes "Your data"
    [TERMS_SMS, TERMS_YOUR_DATA],
    // 8. section 8: portfolio permission is an optional question, never a default
    ['By working with us, you give Sunstead permission to show your website — including screenshots and before/after images — in our portfolio, on our website, and in our marketing and social media. We will only ever show the site as it publicly appears. You can opt out at any time by emailing <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>, and we will remove your site from new marketing uses and, where practical, from existing ones. Opting out does not affect your service in any way.',
      `Showing your website in our marketing is your choice. When you sign up, or approve your preview and pay, you are asked an optional question: “${CONSENT_TEXT.portfolio}”. If you say yes, you give Sunstead permission to show your website — including screenshots and before/after images — in our portfolio, on our website, and in our marketing and social media. We will only ever show the site as it publicly appears. Saying no, or leaving it unanswered, changes nothing about your service. You can change your mind at any time by emailing <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>, and we will remove your site from new marketing uses and, where practical, from existing ones.`],
    // 8. section 10: the refund window and what it covers
    ['If you cancel within 30 days of your website going live, we refund your launch fee in full. In that case your domain stays yours, but the website files are not handed over — the refund returns you to where you started. After 30 days the launch fee is earned, and the normal cancellation terms apply, including the site-files handover. Plan charges are not refunded for partial months, but cancelling stops all future charges.',
      'Nothing is charged before you approve your preview (section 2). If you cancel within 30 days of your website going live, we refund your build fee in full. On the Core and Autopilot plans that window ends on the day your free month ends, the same date as your first monthly charge (section 2): cancel before that date and the build fee is refunded. In that case your domain stays yours, and the website files are not handed over with the refund; section 9 sets out how you can still unlock them. After that date the build fee is earned, and the normal cancellation terms apply. On the Front Desk plan, monthly charges you have already paid stand as paid, and the phone setup fee is not refundable once your line has been set up. This refund covers builds that run on a plan; a build-only purchase has no plan to cancel. Plan charges are not refunded for partial months, and annual charges are not refunded for the unused part of a year, but cancelling stops all future charges.'],
    // 7. section 13: material changes are accepted in the dashboard
    ['We may update these terms; material changes will be emailed to active clients at least 14 days before they take effect. Continuing to use the service after that means you accept the updated terms.',
      `We may update these terms. Material changes will be emailed to active clients at least 14 days before they take effect, and your client dashboard will ask you to accept them. If you haven’t accepted them ${LEGAL.graceDays} days after they’re published, the dashboard shows the new terms until you accept them or cancel; your website and plan keep running either way. Continuing to use the service after the changes take effect means you accept the updated terms.`],
    // 4. "launch fee" → "build fee"
    ['once your launch fee has been paid', 'once your build fee has been paid'],
    // 8. the mailing address
    ['<p class="closing">Questions: <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a></p>',
      `<p class="closing">Questions: <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>, or by mail: ${ADDRESS_LINE}.</p>`],
  ], 'terms');
  return page({
    path: '/terms.html', current: '',
    title: 'Terms of Service | Sunstead Studio',
    description: `The terms for Sunstead Studio website builds and plans: pricing, the free month, your domain and your website, cancellation and refunds.`,
    body: `<section class="page-hero page-hero--text"><div class="wrap">${withToc(out, 'terms')}</div></section>`,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'Terms of Service', path: '/terms.html' }])],
  });
}

export function privacy() {
  const src = readFileSync(path.join(ROOT, 'site-src/legal/privacy.live.html'), 'utf8');
  const out = apply(src, [
    ['Last updated: December 2, 2026', `Last updated: ${LEGAL.privacy.updated}`],
    ['<strong>The short version:</strong> we collect the details you send on a form, your account and request details if you are a client, and anonymous visit statistics on our own site. Payments run through Stripe — we never see your full card number. We do not sell personal information.',
      '<strong>The short version:</strong> we collect the details you send on a form, your account and request details if you are a client, and visit statistics. If you sent a request through a website we run for one of our clients, or called a business’s Front Desk phone line, that information belongs to that business: we process it for them and for nothing else. Payments run through Stripe, and we never see your full card number. We do not sell personal information.'],
    ['<li><strong>Account information.</strong> If you create a client portal account: your name, email, and login details (passwords are stored securely by our account provider, never in plain text).</li>',
      '<li><strong>Account information.</strong> If you create a client portal account: your name, email, and login details (passwords are stored securely by our account provider, never in plain text). If you turn on two-step sign-in, your authenticator setup and your backup codes, which we store only in a scrambled (hashed) form.</li>\n        <li><strong>Agreement and sign-in records.</strong> When you agree to our Terms and this policy, we record which versions, the exact wording you agreed to, the time, where you agreed (signup, checkout or your dashboard), your IP address and your browser. We also record sign-ins and failed sign-in attempts (time, IP address and browser) to protect your account.</li>\n        <li><strong>Abuse protection.</strong> To stop spam and floods, our forms, sign-in pages and account emails count requests from each IP address and email address for a short time, hold back the ones that look automated, and can block an address that keeps flooding them.</li>'],
    ['<li><strong>Usage data.</strong> We use Google Analytics 4 to see how visitors use our site (pages viewed, approximate location, device type). This uses cookies. We do not use it to identify individual visitors.</li>',
      '<li><strong>Usage data.</strong> We use Google Analytics 4 (GA4) on sunsteadstudio.com and the client portal to see how visitors use them: pages viewed, approximate location, device type and how you arrived. GA4 uses cookies and sends this information to Google, which processes it for us. We keep GA4 data for 14 months, and we do not use it to identify individual visitors. You can block GA4 by blocking cookies or with Google’s opt-out browser add-on.</li>'],
    ['<li>To improve our site and services using aggregated, anonymous usage patterns.</li>',
      '<li>To improve our site and services using aggregated, anonymous usage patterns.</li>\n        <li>To keep accounts safe: two-step sign-in, pausing sign-in after repeated wrong passwords or codes, and records of account changes.</li>'],
    [PRIVACY_VENDORS_OLD, PRIVACY_VENDORS_NEW],
    [PRIVACY_SMS, PRIVACY_CLIENT_SITES],
    [PRIVACY_RETENTION_OLD, PRIVACY_RETENTION_NEW],
    ['<li>Email <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a> to see, correct, or delete the personal information we hold about you, or to opt out of anything described here.</li>',
      '<li>Email <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a> to see, correct, or delete the personal information we hold about you, or to opt out of anything described here.</li>\n        <li>Clients can download their leads and call records, and delete their account, from the Account page of their dashboard.</li>\n        <li>If you contacted one of our clients, ask that business first: it decides what happens to your request. You can also email us, and we will pass your request on and act on the business’s instructions.</li>'],
    ['Accounts sit behind logins with row-level security on our database, payments run through Stripe, and email runs through Google Workspace with two-step verification.',
      'Accounts sit behind logins, and row-level security on our database lets each client read only their own business’s records. Every account can turn on two-step sign-in with an authenticator app, and repeated wrong passwords or codes pause sign-in for that account. Payments run through Stripe, and email runs through Google Workspace with two-step verification.'],
    ['If we change this policy materially, we will note it here and email active clients. Questions: <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>',
      `If we change this policy materially, we will note it here, email active clients, and ask clients to accept the new version in their dashboard. Questions: <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>, or by mail: ${ADDRESS_LINE}.`],
    // 8. Dec 13: portfolio permission is optional; abuse protection
    ['our Terms of Service cover permission to show client websites in our portfolio and marketing, including how to opt out (email',
      'we show a client’s website in our portfolio and marketing only when the client has given that optional permission. Our Terms of Service cover it, including how to withdraw it (email'],
    ['<li>You can block or clear cookies in your browser; the site still works.</li>',
      '<li>You can block or clear cookies in your browser; the site still works. We set no advertising cookies and run no ad trackers.</li>'],
  ], 'privacy');
  return page({
    path: '/privacy.html', current: '',
    title: 'Privacy Policy | Sunstead Studio',
    description: 'What Sunstead Studio collects, why, who else is involved, and how to see, correct or delete your information.',
    body: `<section class="page-hero page-hero--text"><div class="wrap">${withToc(out, 'privacy')}</div></section>`,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'Privacy Policy', path: '/privacy.html' }])],
  });
}
