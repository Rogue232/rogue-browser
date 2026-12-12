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
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, P, page, breadcrumb, AMBITIOUS } from './lib.mjs';

const require = createRequire(import.meta.url);
const { LEGAL } = require(path.join(ROOT, 'netlify/lib/legal.js'));

const TERMS_SMS = '<h2>7. Text messaging</h2>\n      <p>If you give us a mobile number, you agree to receive service-related text messages from Sunstead Studio about your website and account — for example, an alert when your site gets a quote request. Consent to texts is not a condition of buying anything from us. You can opt out at any time by replying STOP; the texts stop, and your service continues. Reply HELP for help, or email us at <a href="mailto:hello@sunsteadstudio.com">hello@sunsteadstudio.com</a>. Message and data rates may apply, and message frequency varies.</p>';

// The service providers that process client and customer data, in the Terms (§7) and the Privacy Policy.
const FRONT_DESK_VENDORS = 'Retell AI (answers, records and transcribes calls), Telnyx (phone numbers and call routing), ElevenLabs (the voice) and OpenAI (the language model behind the conversation)';
const VENDORS = 'Supabase (accounts, the client dashboard, and lead and call records), Stripe (payments and billing), Resend (the emails the service sends), Netlify (hosting, website forms and the server code that runs the service), Cloudflare (DNS and network delivery), Google (our own email, analytics on our own site, and your Google numbers when you connect them), Porkbun (domain registration) and Anthropic (helps us write and build your website from the materials you send)';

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
      <p>Websites we run may use our own visit counter instead of Google Analytics. It uses no cookies and stores no IP address. It records the page path (never the rest of the address), the site you came from, your device type and screen size, and clicks on call, email and quote buttons. To count visitors without identifying them, it makes a one-way code from your connection and a key that changes every day and is deleted after two days, so a visit can’t be traced back to you or linked across days. It turns itself off when your browser sends Do Not Track or Global Privacy Control. Raw visit records are deleted after 90 days; only daily totals are kept.</p>`;

const PRIVACY_RETENTION_OLD = '<p>Inquiry emails are kept while a conversation or working relationship is active. Account and request records are kept while your account exists and for a reasonable period after (for billing records and dispute handling). You can ask us to delete your information at any time — see below.</p>';
const PRIVACY_RETENTION_NEW = `<ul>
        <li><strong>Inquiries.</strong> Emails from our own quote and contact forms are kept while the conversation or working relationship is active.</li>
        <li><strong>Client accounts, leads and calls.</strong> Kept while the account is open. After a plan ends, the client can still download leads and call records for 30 days, and within 60 days we delete the account, leads, call records and uploaded files.</li>
        <li><strong>Call recordings and full transcripts.</strong> 90 days.</li>
        <li><strong>Billing and tax records.</strong> 7 years, as tax law requires.</li>
        <li><strong>Records of what was agreed.</strong> Consent records and records of account changes (two-step sign-in turned on or off, exports, deletion requests) are kept with billing records, so either of us can show what was agreed and done.</li>
        <li><strong>Server logs and sign-in records.</strong> 30 days.</li>
        <li><strong>Google Analytics on our own site.</strong> 14 months.</li>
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
  if (/first monthly plan payment has gone through/.test(out)) throw new Error(`${label}: the old site-files rule is still present`);
  // No plan sends text messages (owner, Dec 12, 2026): no texting wording on either page.
  if (/text messag|\btexts\b|\bSMS\b|reply STOP|reply HELP/i.test(out)) throw new Error(`${label}: text-message wording is still present`);
  return out;
}

export function terms() {
  const src = readFileSync(path.join(ROOT, 'site-src/legal/terms.live.html'), 'utf8');
  const out = apply(src, [
    ['Last updated: December 2, 2026', `Last updated: ${LEGAL.terms.updated}`],
    // 6. prices, the Ambitious Build, and who owns what (applied before the "launch fee" edits below)
    ['Builds: One-Pager $250, Website $500 (up to 6 pages). Extra pages are $100 each.',
      `Builds: One-Pager ${P.onePager}, Website ${P.website} (up to 6 pages). Extra pages are ${P.extraPage} each. An ${AMBITIOUS.name} (a custom scope: 10 or more pages, custom animation, more than one location or integrations) has no fixed price: we quote it free before any work starts, and it runs on a plan like every build. Without a plan (design and files only), the One-Pager is ${P.onePagerNoPlan} and the Website is ${P.websiteNoPlan}: you get the finished site files to host and run yourself, with no hosting, updates or plan features.`],
    ['extra pages are $100 each, and redesigns', `extra pages are ${P.extraPage} each, and redesigns`],
    ['<h2>3. Your domain, your files</h2>', '<h2>3. Your domain and your website</h2>'],
    ["<li>You own your domain name. Your website's files become yours once your first monthly plan payment has gone through; section 9 explains how you can get them if you cancel before that.</li>",
      '<li><strong>Your domain is 100% yours, forever.</strong> We register the one you pick, in your name, and if you ever leave it transfers back to you free (section 9).</li>\n        <li><strong>Your website is built and run as part of your plan.</strong> That’s how the price works. If you leave and want the site too, it’s yours for one month of your plan: pay one month at your plan rate and we send you the complete site files (section 9).</li>'],
    ['If your first monthly plan payment has gone through, we send you your site files, which you can host anywhere; if it has not, section 9 sets out how you can still get them. Once a site is hosted outside Sunstead',
      'If you buy your site files (one month of your plan, section 9), you can host them anywhere. Once a site is hosted outside Sunstead'],
    ['If your first monthly plan payment has gone through, we send you your complete site files within 7 days. If you cancel before that first payment — for example during your free month — the site files stay with us, but you can still get them within 60 days of cancelling by paying one month at your plan rate; after 60 days we may delete them. If you take the launch-fee refund in section 10, the files are not handed over and this buyout does not apply.',
      'Your domain comes back to you either way (below). If you want the website too, it’s yours for one month of your plan: within 60 days of cancelling, pay one month at your plan rate and we send you your complete site files within 7 days. After 60 days we may delete them. If you take the build-fee refund in section 10, the files are not handed over and this buyout does not apply.'],
    ['and the normal cancellation terms apply, including the site-files handover.',
      'and the normal cancellation terms apply, including the option to buy your site files (section 9).'],
    // 1. Core price and the free-month line
    ['Every build runs on the Core plan: $130/month. The plan is month-to-month.',
      `Every build runs on a plan (Core ${P.core}/month, Autopilot ${P.autopilot}/month or Front Desk ${P.frontDesk}/month) unless you buy it design-and-files-only (below). Plans are month-to-month.`],
    ['Your first month on the Core plan is free. The free month starts the day your website goes live — your first $130 monthly charge',
      `First month free, then ${P.core}/mo starting 31 days after your site goes live. The free month starts the day your website goes live — your first ${P.core} monthly charge`],
    // 7. the other two plans: Autopilot's free month, Front Desk's start date and phone setup
    ['Cancel before that first charge and the plan costs you nothing.</li>',
      `Cancel before that first charge and the plan costs you nothing.</li>\n        <li>The Autopilot plan (${P.autopilot}/month) has the same free first month. The Front Desk plan (${P.frontDesk}/month) has no free month: it starts the day your phone line goes live. Front Desk also has a one-time phone setup of ${P.phoneSetup}, charged at signup with your build fee. It covers your phone number, the phone agent built on your business details, call forwarding set up with your carrier, and live test calls.</li>`],
    // 2. plan changes, added after the price-lock line
    ['Prices for existing subscribers stay at the rate they signed up at if our prices rise, unless they cancel and rejoin.</li>',
      'Prices for existing subscribers stay at the rate they signed up at if our prices rise, unless they cancel and rejoin.</li>\n        <li>Changing plans: you can move to a different plan at any time. The new rate starts on your next billing cycle. If you move off the Front Desk plan, its phone answering ends at the end of the period you have already paid for.</li>'],
    // 3. how leads are counted, added to section 1
    ['fixes are always included and never count against them.</p>',
      'fixes are always included and never count against them.</p>\n      <p>How leads are counted: every submission through your website’s forms is a lead. On the Front Desk plan, every answered call tagged “New lead” is a phone lead. Leads and phone leads are always counted and reported separately.</p>'],
    // 7. section 7: "Text messaging" (no plan sends texts) becomes "Your data"
    [TERMS_SMS, TERMS_YOUR_DATA],
    // 7. section 13: material changes are accepted in the dashboard
    ['We may update these terms; material changes will be emailed to active clients at least 14 days before they take effect. Continuing to use the service after that means you accept the updated terms.',
      `We may update these terms. Material changes will be emailed to active clients at least 14 days before they take effect, and your client dashboard will ask you to accept them. If you haven’t accepted them ${LEGAL.graceDays} days after they’re published, the dashboard shows the new terms until you accept them or cancel; your website and plan keep running either way. Continuing to use the service after the changes take effect means you accept the updated terms.`],
    // 4. "launch fee" → "build fee"
    ['You pay the launch fee in full', 'You pay the build fee in full'],
    ['once your launch fee has been paid', 'once your build fee has been paid'],
    ['take the launch-fee refund in section 10', 'take the build-fee refund in section 10'],
    ['we refund your launch fee in full', 'we refund your build fee in full'],
    ['After 30 days the launch fee is earned', 'After 30 days the build fee is earned'],
  ], 'terms');
  return page({
    path: '/terms.html', current: '',
    title: 'Terms of Service | Sunstead Studio',
    description: `The terms for Sunstead Studio website builds and plans: pricing, the free month, your domain and your website, cancellation and refunds.`,
    body: `<section class="page-hero page-hero--text"><div class="wrap">${out}</div></section>`,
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
      '<li><strong>Account information.</strong> If you create a client portal account: your name, email, and login details (passwords are stored securely by our account provider, never in plain text). If you turn on two-step sign-in, your authenticator setup and your backup codes, which we store only in a scrambled (hashed) form.</li>\n        <li><strong>Agreement and sign-in records.</strong> When you agree to our Terms and this policy, we record which versions, the exact wording you agreed to, the time, where you agreed (signup, checkout or your dashboard), your IP address and your browser. We also record sign-ins and failed sign-in attempts (time, IP address and browser) to protect your account.</li>'],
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
    ['If we change this policy materially, we will note it here and email active clients.',
      'If we change this policy materially, we will note it here, email active clients, and ask clients to accept the new version in their dashboard.'],
  ], 'privacy');
  return page({
    path: '/privacy.html', current: '',
    title: 'Privacy Policy | Sunstead Studio',
    description: 'What Sunstead Studio collects, why, who else is involved, and how to see, correct or delete your information.',
    body: `<section class="page-hero page-hero--text"><div class="wrap">${out}</div></section>`,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'Privacy Policy', path: '/privacy.html' }])],
  });
}
