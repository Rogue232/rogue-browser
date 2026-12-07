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
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, P, page, breadcrumb, AMBITIOUS } from './lib.mjs';

const UPDATED = 'December 7, 2026';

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
  return out;
}

export function terms() {
  const src = readFileSync(path.join(ROOT, 'site-src/legal/terms.live.html'), 'utf8');
  const out = apply(src, [
    ['Last updated: December 2, 2026', `Last updated: ${UPDATED}`],
    // 6. prices, the Ambitious Build, and who owns what (applied before the "launch fee" edits below)
    ['Builds: One-Pager $250, Website $500 (up to 6 pages). Extra pages are $100 each.',
      `Builds: One-Pager ${P.onePager}, Website ${P.website} (up to 6 pages). Extra pages are ${P.extraPage} each. An ${AMBITIOUS.name} (a custom scope: 10 or more pages, custom animation, more than one location or integrations) has no fixed price: we quote it free before any work starts, and it runs on a plan like every build.`],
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
    ['Every build runs on the Core plan: $130/month.', `Every build runs on the Core plan: ${P.core}/month.`],
    ['Your first month on the Core plan is free. The free month starts the day your website goes live — your first $130 monthly charge',
      `First month free, then ${P.core}/mo starting 31 days after your site goes live. The free month starts the day your website goes live — your first ${P.core} monthly charge`],
    // 2. plan changes, added after the price-lock line
    ['Prices for existing subscribers stay at the rate they signed up at if our prices rise, unless they cancel and rejoin.</li>',
      'Prices for existing subscribers stay at the rate they signed up at if our prices rise, unless they cancel and rejoin.</li>\n        <li>Changing plans: you can move to a different plan at any time. The new rate starts on your next billing cycle. If you move off the Front Desk plan, its phone answering ends at the end of the period you have already paid for.</li>'],
    // 3. how leads are counted, added to section 1
    ['fixes are always included and never count against them.</p>',
      'fixes are always included and never count against them.</p>\n      <p>How leads are counted: every submission through your website’s forms is a lead. On the Front Desk plan, every answered call tagged “New lead” is a phone lead. Leads and phone leads are always counted and reported separately.</p>'],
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
  const out = apply(src, [], 'privacy');
  return page({
    path: '/privacy.html', current: '',
    title: 'Privacy Policy | Sunstead Studio',
    description: 'What Sunstead Studio collects, why, who else is involved, and how to see, correct or delete your information.',
    body: `<section class="page-hero page-hero--text"><div class="wrap">${out}</div></section>`,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'Privacy Policy', path: '/privacy.html' }])],
  });
}
