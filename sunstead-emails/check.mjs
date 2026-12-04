// Checks every email template in this folder against the craft rules in README.md.
// Run: node check.mjs   (exits 1 on any failure)
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

// Realistic sample values, used only to measure length after filling placeholders.
const SAMPLE = {
  first_name: 'Maria', business_name: 'Oak Street Plumbing', preview_date: 'March 14',
  plan_name: 'Core', monthly_rate: '$130', lead_count: '12', calls: '8', forms: '4',
  month: 'November', comparison: 'Up from 9 in October.', top_source: 'your Google profile',
  report_date: 'December 1', visits: '214', profile_views: '530', manager_email: 'team@example.com',
  specific_change: "we're putting your phone number at the top of every page on phones, because most visits are on phones",
  change_date: 'December 8', check_date: 'December 22', start_date: 'January 1',
  work_done: 'Added your new service area to the site.', next_change: 'A page for drain cleaning, your most searched service.',
  autopilot_adds: 'keeps your Google profile updated every week', why_it_fits: 'Most of your calls came from your Google profile.',
  sender_name: 'Nick', gbp_kit_url: 'u', gbp_access_url: 'u', portal_url: 'u', change_url: 'u', upgrade_url: 'u',
};
const fill = (s) => s.replace(/\{(\w+)\}/g, (m, k) => (k in SAMPLE ? SAMPLE[k] : m));

const BANNED = [
  /i hope this email finds you well/i, /just checking in/i, /great news/i, /feel free to reach out/i,
  /these things take time/i, /\bit'?s not\b[^.\n]*,\s*it'?s\b/i, /\bsorry\b/i, /\bapologi[sz]e/i,
];
const DASH = /[-‐-―−]/;
const HARDCODED_PRICE = /\$\s?\d|\b150\b/;

let failures = 0;
const fail = (where, msg) => { failures++; console.log(`  FAIL ${where}: ${msg}`); };

for (const file of readdirSync(here).filter((f) => f.endsWith('.md') && f !== 'README.md').sort()) {
  const text = readFileSync(join(here, file), 'utf8');
  const isReport = file === 'monthly-report.md';
  // Split into variants: each has a Subject, a Preview and one ```text body.
  const parts = text.split(/\n(?=## )/);
  const variants = parts.length > 1 ? parts.slice(1) : [text];
  console.log(file);
  for (const v of variants) {
    const name = (v.match(/^## (.+)/) || [, 'main'])[1];
    const where = `${file} [${name}]`;
    const subject = (v.match(/\*\*Subject:\*\* (.+)/) || [])[1];
    const preview = (v.match(/\*\*Preview:\*\* (.+)/) || [])[1];
    const body = (v.match(/```text\n([\s\S]*?)```/) || [])[1];
    if (!subject || !preview || !body) { fail(where, 'missing Subject, Preview or body'); continue; }

    const s = fill(subject), p = fill(preview), b = fill(body);
    if (s.length < 40 || s.length > 60) fail(where, `subject is ${s.length} characters (40 to 60): "${s}"`);
    if (p.length < 90 || p.length > 140) fail(where, `preview is ${p.length} characters (90 to 140): "${p}"`);
    if (DASH.test(subject)) fail(where, 'dash in subject');
    if (DASH.test(preview)) fail(where, 'dash in preview');
    if (/\?/.test(subject + preview + body)) fail(where, 'contains a question');

    // Preview must not repeat the subject: no shared run of 3 or more words.
    const words = (x) => x.toLowerCase().replace(/[^a-z0-9{}' ]/g, ' ').split(/\s+/).filter(Boolean);
    const sw = words(subject), pw = words(preview).join(' ');
    for (let i = 0; i + 3 <= sw.length; i++) {
      const run = sw.slice(i, i + 3).join(' ');
      if (pw.includes(run)) { fail(where, `preview repeats the subject ("${run}")`); break; }
    }

    for (const re of BANNED) if (re.test(subject + '\n' + preview + '\n' + body)) fail(where, `banned phrase ${re}`);
    if (HARDCODED_PRICE.test(subject + preview + body)) fail(where, 'hardcoded price; use {monthly_rate}');

    const links = body.match(/\[[^\]]+\]\([^)]+\)/g) || [];
    if (links.length !== 1) fail(where, `${links.length} calls to action (exactly 1)`);

    const count = b.replace(/\]\([^)]*\)/g, ']').replace(/[\[\]]/g, '').split(/\s+/).filter(Boolean).length;
    if (count < 50 || (!isReport && count > 125)) fail(where, `body is ${count} words (50 to 125${isReport ? ', report may run longer' : ''})`);
    if (isReport && !/^(\{lead_count\}|0) leads? in \{month\}/.test(body.trim())) fail(where, 'first line must be the lead number');

    const longPara = b.split(/\n\s*\n/).find((para) => para.split(/\s+/).length > 45);
    if (longPara) fail(where, 'paragraph over 45 words; keep it short for phones');

    console.log(`  ok   ${name}: subject ${s.length}, preview ${p.length}, body ${count} words`);
  }
}
console.log(failures ? `\n${failures} failure(s)` : '\nAll templates pass.');
process.exit(failures ? 1 : 0);
