// Terms and Privacy: the live text, word for word (site-src/legal/*.live.html, copied from
// sunsteadstudio.com on Dec 6 2026), restyled, with only these edits. Each edit must match exactly
// once, or the build stops, so nothing changes by accident.
//   1. Every Core price is $150, and the free-month line reads as required.
//   2. Added: the plan-change clause.
//   3. Added: how leads are counted.
//   4. "launch fee" is never used on public pages: it reads "build fee", the name these terms already
//      use for the same charge ("A build fee covers building your website").
//   5. "Last updated" moves to the date of these edits.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, P, page, breadcrumb } from './lib.mjs';

const UPDATED = 'December 6, 2026';

function apply(src, edits, label) {
  let out = src;
  for (const [from, to, times = 1] of edits) {
    const n = out.split(from).length - 1;
    if (n !== times) throw new Error(`${label}: expected ${times} match(es) for "${from.slice(0, 60)}…", found ${n}`);
    out = out.split(from).join(to);
  }
  if (/launch fee|launch-fee/i.test(out)) throw new Error(`${label}: "launch fee" still present`);
  if (/\$130/.test(out)) throw new Error(`${label}: an old $130 price is still present`);
  return out;
}

export function terms() {
  const src = readFileSync(path.join(ROOT, 'site-src/legal/terms.live.html'), 'utf8');
  const out = apply(src, [
    ['Last updated: December 2, 2026', `Last updated: ${UPDATED}`],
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
    ['take the launch-fee refund in section 10', 'take the build-fee refund in section 10', 2],
    ['we refund your launch fee in full', 'we refund your build fee in full'],
    ['After 30 days the launch fee is earned', 'After 30 days the build fee is earned'],
  ], 'terms');
  return page({
    path: '/terms.html', current: '',
    title: 'Terms of Service | Sunstead Studio',
    description: `The terms for Sunstead Studio website builds and plans: pricing, the free month, your domain and files, cancellation and refunds.`,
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
