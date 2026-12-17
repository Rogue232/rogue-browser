// The email pack (v3.8, Dec 17, 2026: the legal rebuild; v3.7 and v3.6 are kept beside it as history): every approved text, compared with the pack file word for word,
// every conditional field against the glossary, and the rule that nothing is sent with a blank in it.
// Run with: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const pack = require(path.join(ROOT, 'netlify', 'lib', 'email-pack.js'));
const DOC = fs.readFileSync(path.join(ROOT, 'docs', 'email-pack-v3.8.md'), 'utf8');
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
const NDOC = norm(DOC.replace(/^> ?/gm, ''));

// Each heading's subjects and quoted blocks, in order.
function sections() {
  const out = {};
  const parts = DOC.split(/^#{3,4} /m).slice(1);
  for (const part of parts) {
    const head = part.split('\n')[0];
    const subjects = [...part.matchAll(/[Ss]ubject[^:\n]*:\s*\*\*(.+?)\*\*/g)].map((m) => m[1]);
    const blocks = []; let cur = null;
    for (const line of part.split('\n')) {
      if (/^>/.test(line)) { (cur = cur || []).push(line.replace(/^> ?/, '')); } else if (cur) { blocks.push(cur.join('\n')); cur = null; }
    }
    if (cur) blocks.push(cur.join('\n'));
    out[head] = { subjects, blocks };
  }
  return out;
}
const S = sections();
const find = (start) => { const k = Object.keys(S).find((h) => h.startsWith(start)); assert.ok(k, 'pack heading: ' + start); return S[k]; };
// A template's text with every field left as its {name}.
const holes = (names) => Object.fromEntries(names.map((n) => [n, `{${n}}`]));
const raw = (id, f) => ({ subject: pack._T[id].subject(f), text: pack._T[id].body(f) });

const SIMPLE = [
  ['1. Welcome', 'welcomeFree', ['first', 'business_suffix']],
  ['2. Welcome (paid)', 'welcomePaid', ['first', 'plan']],
  ['3. Request received', 'requestConfirmation', ['first', 'title', 'id']],
  ['5. Sunstead replied', 'clientRequestReply', ['first', 'title', 'quoted_reply_text', 'id']],
  ['6. New message from Sunstead', 'clientNewMessage', ['first', 'quoted_message_text']],
  ['8. Portal Management', 'addonActive', ['first']],
  ['9. Lead alert', 'formLeadOwner', ['submitter_name', 'submitted_fields']],
  ['20. Trial-ending', 'trialEnding', ['first', 'trial_end_date', 'monthly_rate']],
  ['F2. ', 'F2', ['first', 'missing_items']],
  ['F4. ', 'F4', ['first', 'business', 'site_address', 'first_charge_line']],
  ['F5-A. ', 'F5A', ['first', 'end_date', 'files_line', 'domain_line', 'balance_line']],
  ['F5-B. ', 'F5B', ['first', 'refund_amount', 'refund_date', 'charge_status_line', 'files_line', 'domain_line']],
  ['F5-C. ', 'F5C', ['first', 'refund_amount', 'refund_date', 'charge_status_line', 'domain_line']],
  ['F5-D. ', 'F5D', ['first', 'refund_line', 'no_refund_line', 'domain_line']],
  ['F6. ', 'F6', ['first', 'issue_list']],
  ['F7. ', 'F7', ['first', 'request_title', 'date']],
  ['F10. ', 'F10', ['business', 'date', 'stage', 'days_stalled', 'missing_items']],
  ['F11. ', 'F11', ['business', 'last_lead_date', 'form_probe_status']],
  ['F12. ', 'F12', ['business']],
  ['B1. ', 'B1', ['first', 'build_type', 'build_only_fee', 'review_days']],
  ['B2. ', 'B2', ['first', 'build_type', 'review_link', 'files_delivery_link']],
  ['B3. ', 'B3', ['first', 'files_delivery_link', 'build_type']],
  ['H1. ', 'servicesPaused', ['first', 'amount', 'invoice_date', 'paused_list', 'cancel_date']],
  ['H2. ', 'legalNotice', ['first', 'effective_date', 'comp_line']],
];

test('every template matches the pack word for word: subject and body', () => {
  for (const [head, id, fields] of SIMPLE) {
    const sec = find(head), got = raw(id, holes(fields));
    assert.equal(norm(got.subject), norm(sec.subjects[0]), `${id} subject`);
    assert.equal(norm(got.text), norm(sec.blocks[0]), `${id} body`);
  }
  // #4: one body, five status lines, each printed in the pack.
  const st = find('4. Request status change');
  const skeleton = norm(st.blocks[0]).replace(/ - Submitted: .*?"It's done and live on your site\."/, '');
  for (const [key, [word, line]] of Object.entries(pack.STATUSES)) {
    const got = raw('statusChange', { ...holes(['first', 'title', 'id']), status: key });
    assert.equal(got.subject, `${word}: {title}`);
    assert.equal(norm(got.text), skeleton.replace('{status_line}', line), `status ${key}`);
    assert.ok(norm(st.blocks[0]).includes(`- ${word}: "${line}"`), `the pack prints the ${word} line`);
  }
  assert.equal(st.subjects[0], '{status}: {title}');
  // #7: one file or several.
  const fl = find('7. Files shared');
  let got = raw('clientNewFiles', { first: '{first}', names: ['{name}'] });
  assert.equal(got.subject, 'New file from Sunstead: {name}');
  assert.equal(norm(got.text), norm(fl.blocks[0]).replace('{file_count_phrase}', 'a file').replace('{file_list}', '- {name}'));
  got = raw('clientNewFiles', { first: '{first}', names: ['a.pdf', 'b.jpg', 'c.png'] });
  assert.equal(got.subject, '3 new files from Sunstead');
  assert.match(got.text, /We added 3 files to your Files:\n- a\.pdf\n- b\.jpg\n- c\.png\n/);
  assert.match(DOC, /\(or "\{n\} new files from Sunstead"\)/);
  // F1: the domain bullet is one of two printed sentences.
  const f1 = find('F1. ');
  got = raw('F1', holes(['first', 'domain_line', 'build_type', 'review_days', 'free_month_line']));
  assert.equal(got.subject, f1.subjects[0]);
  assert.equal(norm(got.text), norm(f1.blocks[0]).replace(/\[if we register it: .*?connect it"\]/, '{domain_line}'));
  assert.ok(norm(f1.blocks[0]).includes(`[if we register it: "${pack.f1Domain('register', '{desired_domain}')}"]`));
  assert.ok(norm(f1.blocks[0]).includes(`[if they own one: "${pack.f1Domain('own', '{domain}')}"]`));
  // F3 and its 48-hour reminder.
  const f3 = find('F3. ');
  got = raw('F3', holes(['first', 'domain', 'domain_step', 'guide_link']));
  assert.equal(got.subject, f3.subjects[0]); assert.equal(norm(got.text), norm(f3.blocks[0]));
  got = raw('F3R', holes(['first', 'guide_link']));
  assert.equal(got.subject, f3.subjects[1]); assert.equal(norm(got.text), norm(f3.blocks[1]));
  // F8 and F9: the subject's {date} is the renewal date.
  for (const [head, id, fields] of [['F8. ', 'F8', ['first', 'domain', 'renewal_date']], ['F9. ', 'F9', ['first', 'renewal_date', 'annual_amount', 'monthly_rate']]]) {
    const sec = find(head); got = raw(id, holes(fields));
    assert.equal(got.subject, sec.subjects[0].replace('{date}', '{renewal_date}'), `${id} subject`);
    assert.equal(norm(got.text), norm(sec.blocks[0]), `${id} body`);
  }
  // Nothing in the pack was left out: 9 client texts + #20 + 16 trigger texts (F1 to F12, with F3's
  // reminder and the four F5 versions) + 3 build-only + 2 notices (H1, H2). 28 of them go to clients.
  assert.equal(pack.IDS.length, 9 + 1 + 16 + 3 + 2);
  assert.equal(pack.CLIENT_IDS.length, 28);
  assert.deepEqual(pack.IDS.filter((k) => !pack.CLIENT_IDS.includes(k)), ['F10', 'F11', 'F12']);
});

test('every conditional field says exactly what the glossary allows', () => {
  const inDoc = (s, what) => assert.ok(NDOC.includes(norm(s)), `${what}: not in the pack: ${s}`);
  inDoc(pack.freeMonthLine('core'), 'free_month_line Lead Catch'); assert.equal(pack.freeMonthLine('Lead Catch'), pack.freeMonthLine('core'));
  assert.equal(pack.freeMonthLine('Core'), null, 'the old plan name is no longer a plan');
  assert.equal(pack.freeMonthLine('autopilot'), pack.freeMonthLine('core'), 'the dark key keeps its free-month wording for an account that still carries it');
  inDoc(pack.freeMonthLine('front_desk'), 'free_month_line Front Desk');
  assert.equal(pack.freeMonthLine('platinum'), null);
  const h = holes(['monthly_rate', 'trial_end_date', 'annual_amount', 'setup_fee', 'next_charge_date', 'end_date', 'files_offer_expiry_date', 'refund_amount', 'refund_date', 'build_fee_amount', 'build_fee_date']);
  inDoc(pack.firstChargeLine({ plan: 'core', ...h }), 'first_charge_line monthly');
  inDoc(pack.firstChargeLine({ plan: 'core', interval: 'year', ...h }), 'first_charge_line annual');
  inDoc(pack.firstChargeLine({ plan: 'front_desk', ...h }), 'first_charge_line Front Desk');
  for (const plan of ['core', 'front_desk']) for (const t of ['F5B', 'F5C']) inDoc(pack.chargeStatusLine(t, { plan, ...h }), `charge_status_line ${plan} ${t}`);
  assert.notEqual(pack.chargeStatusLine('F5B', { plan: 'core' }), pack.chargeStatusLine('F5C', { plan: 'core' }));
  for (const hold of ['sunstead_registered', 'client_owned', 'transferred_in']) { inDoc(pack.domainLine(hold, '{domain}'), `domain_line ${hold}`); inDoc(pack.domainStep(hold, '{domain}'), `domain_step ${hold}`); }
  inDoc(pack.domainLine('sunstead_registered', '{domain}', { neverLive: true }), 'domain_line never live');
  assert.equal(pack.domainLine('none'), '', 'no domain involved: an empty string');
  assert.doesNotMatch(pack.domainLine('transferred_in', 'x.com'), /stays exactly where it is/, 'never said of a domain the client does not hold');
  inDoc(pack.filesLine({ unlocked: true, ...h }), 'files_line unlocked');
  inDoc(pack.filesLine({ unlocked: false, files_balance: '{files_balance}', ...h }), 'files_line balance to pay');
  assert.equal(pack.filesLine({ unlocked: false, ...h }), null, 'a balance that could not be worked out holds the email');
  assert.equal(pack.filesLine({ unlocked: null, files_balance: '$1,000', ...h }), null);
  assert.doesNotMatch(pack.filesLine({ unlocked: false, files_balance: '$1,000', ...h }), /first paid month|one month of your plan/);
  inDoc(pack.balanceLine(null), 'balance_line nothing owed');
  inDoc(pack.balanceLine({ amount: '{amount}', invoice_date: '{invoice_date}' }), 'balance_line open invoice');
  for (const plan of ['core', 'front_desk']) inDoc(pack.pausedList(plan), `paused_list ${plan}`);
  assert.equal(pack.pausedList('revenue_recovery'), null, 'no account plan, no sentence');
  inDoc(pack.compLine('comp'), 'comp_line complimentary'); inDoc(pack.compLine('client'), 'comp_line paying');
  assert.doesNotMatch(pack.compLine('comp'), /your price|your rate|you pay \$/i, 'a complimentary account is never told it pays');
  inDoc(pack.refundLine(h), 'refund_line'); inDoc(pack.noRefundLine(h), 'no_refund_line');
  assert.equal(pack.issueList([{ issue: 'your site was unreachable', date_found: 'December 3, 2026', date_fixed: 'December 3, 2026' }]), '- your site was unreachable: found December 3, 2026, fixed December 3, 2026');
  inDoc('- {plain-words issue}: found {date_found}, fixed {date_fixed}', 'issue_list format');
  assert.equal(pack.businessSuffix('Ridgeline HVAC'), ' for Ridgeline HVAC'); assert.equal(pack.businessSuffix(''), '');
  assert.equal(pack.submitterName('Dana'), ' — Dana'); assert.equal(pack.submitterName(null), '');
  assert.equal(pack.reviewDays('one-pager'), 5); assert.equal(pack.reviewDays('website'), 10);
  // A sentence that can't be said from what is known is not said at all.
  assert.equal(pack.firstChargeLine({ plan: 'core', monthly_rate: '$150' }), null, 'no date, no sentence');
  assert.equal(pack.firstChargeLine({ plan: 'front_desk', monthly_rate: '$550', setup_fee: '$350' }), null, 'Front Desk before the line is live');
  assert.equal(pack.firstChargeLine({ plan: null, monthly_rate: '$150', trial_end_date: 'x' }), null);
  assert.equal(pack.filesLine({ paidMonthCompleted: undefined, monthly_rate: '$150', files_offer_expiry_date: 'x' }), null);
  assert.equal(pack.domainLine('client_owned', ''), null);
  assert.equal(pack.f1Domain(null, 'x.com'), null); assert.equal(pack.f1Domain('own', ''), null);
});

test('no field is ever sent undefined: a missing value holds the send and names the field', () => {
  assert.deepEqual(pack.render('trialEnding', { first: 'Dana', monthly_rate: '$150' }), { ok: false, missing: ['trial_end_date'] });
  assert.deepEqual(pack.render('F4', { first: 'Dana', business: 'Harbor Light', site_address: 'https://x.example', first_charge_line: null }).missing, ['first_charge_line']);
  assert.deepEqual(pack.render('F1', { first: 'Dana', build_type: 'landing page', review_days: 5, domain_line: 'x', free_month_line: 'y' }).missing, ['build_type'], 'only the two build types');
  assert.deepEqual(pack.render('welcomePaid', { first: 'Dana', plan: 'core' }).missing, ['plan'], 'the plan by its name');
  assert.deepEqual(pack.render('F11', { business: 'B', last_lead_date: 'none yet', form_probe_status: 'unknown' }).missing, ['form_probe_status']);
  // A computed value that leaked a blank is caught; words a person typed are left alone.
  assert.deepEqual(pack.render('trialEnding', { first: 'Dana', monthly_rate: '$NaN', trial_end_date: 'Invalid Date' }).missing, ['trial_end_date', 'monthly_rate']);
  assert.deepEqual(pack.render('F9', { first: 'Dana', renewal_date: '{renewal_date}', annual_amount: '$1,500', monthly_rate: '$150' }).missing, ['renewal_date']);
  assert.equal(pack.render('requestConfirmation', { first: 'Dana', title: 'Fix the null pointer note on the contact page', id: 'a1b2c3d4' }).ok, true);
  // F5-D: exactly one money sentence.
  assert.equal(pack.render('F5D', { first: 'Dana' }).ok, false);
  assert.equal(pack.render('F5D', { first: 'Dana', refund_line: 'a', no_refund_line: 'b' }).ok, false);
  const d = pack.render('F5D', { first: 'Dana', no_refund_line: pack.noRefundLine({ build_fee_amount: '$950', build_fee_date: 'December 11, 2026' }), domain_line: '' });
  assert.equal(d.ok, true);
  assert.match(d.text, /no free month was used\.\nYour \$950 build fee was paid on December 11, 2026\. Under the terms you agreed to, it isn't refunded in this case, and nothing further is owed by either side\.\n\nIf anything above looks wrong/);
  assert.equal(pack.render('nope', {}).ok, false);
  // With everything present it renders, and an empty optional line leaves no stray bullet or gap.
  const a = pack.render('F5A', { first: 'Dana', end_date: 'January 31, 2027', files_line: 'F.', domain_line: '', balance_line: pack.balanceLine(null) });
  assert.equal(a.ok, true);
  assert.doesNotMatch(a.text, /^- $/m); assert.doesNotMatch(a.text, /\n\n\n/);
  assert.match(a.text, /- Your site stays live until January 31, 2027 \(the end of your paid period\)\. After January 31, 2027 the site goes offline unless you've moved it\.\n- F\.\n- Nothing else is owed/);
});

test('every client email ends with the studio and its address, no personal name, no texting, no lead promises', () => {
  const sample = { first: 'Dana', business: 'Harbor Light Plumbing', business_suffix: ' for Harbor Light Plumbing', plan: 'Lead Catch', title: 'New hours', id: 'a1b2c3d4', status: 'done',
    quoted_reply_text: '> Done.', quoted_message_text: '> Hello.', names: ['logo.png'], submitted_fields: 'Name: Sam', submitter_name: ' — Sam', trial_end_date: 'January 13, 2027', monthly_rate: '$150',
    domain_line: 'x', build_type: 'website', review_days: 10, free_month_line: pack.freeMonthLine('core'), missing_items: '- Your logo', domain: 'harborlight.example', domain_step: pack.domainStep('client_owned', 'harborlight.example'),
    guide_link: 'https://sunsteadstudio.com/guide', site_address: 'https://harborlight.example', first_charge_line: 'c', end_date: 'January 31, 2027', files_line: 'f', balance_line: 'b', refund_amount: '$950', refund_date: 'December 20, 2026',
    charge_status_line: 's', refund_line: 'r', issue_list: '- x: found a, fixed b', request_title: 'New hours', date: 'December 12, 2026', renewal_date: 'December 1, 2027', annual_amount: '$1,500', build_only_fee: '$3,350',
    review_link: 'https://review.example', files_delivery_link: 'https://files.example',
    amount: '$150', invoice_date: 'January 13, 2027', paused_list: pack.pausedList('core'), cancel_date: 'February 12, 2027', effective_date: 'January 16, 2027', comp_line: pack.compLine('comp') };
  for (const id of pack.CLIENT_IDS) {
    const r = pack.render(id, sample);
    assert.equal(r.ok, true, `${id}: ${JSON.stringify(r.missing)}`);
    // v3.8: the address, then the three legal links. The lead alert alone keeps the short footer.
    const tail = '\n26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559';
    const links = '\nTerms: https://sunsteadstudio.com/terms/\nPrivacy: https://sunsteadstudio.com/privacy/\nCancelling: https://sunsteadstudio.com/cancel/';
    assert.ok(r.text.endsWith(id === 'formLeadOwner' ? tail : tail + links), `${id} ends with the address${id === 'formLeadOwner' ? '' : ' and the legal links'}`);
    assert.match(r.text, /— Sunstead Studio( \(we keep your website working; this alert is part of it\))?\n26246/, `${id} footer`);
    assert.doesNotMatch(r.text + r.subject, /\bNick\b|Codsworth|\bSMS\b|\btext message|\btexting\b|more leads|generate leads|ADA compliant|agency/i, `${id} wording`);
    assert.doesNotMatch(r.subject, /\n/, `${id} subject is one line`);
    if (id !== 'formLeadOwner') assert.doesNotMatch(r.subject, /—/, `${id} subject has no dash`); // #9 carries " — Name" by the pack
  }
  for (const id of ['F10', 'F11', 'F12']) assert.equal(pack.render(id, { ...sample, stage: 'waiting on their photos', days_stalled: 7, last_lead_date: 'none yet', form_probe_status: 'ok' }).internal, true);
});

test('amounts and dates are written one way', () => {
  assert.equal(pack.money(15000), '$150'); assert.equal(pack.money(250000), '$2,500'); assert.equal(pack.money(14950), '$149.50');
  assert.equal(pack.money(null), null); assert.equal(pack.money('abc'), null); assert.equal(pack.money(undefined), null);
  assert.equal(pack.day('2027-01-13T15:00:00Z'), 'January 13, 2027');
  assert.equal(pack.day('2027-01-14T02:30:00Z'), 'January 13, 2027', 'read in the studio\'s time zone, so the date matches the evening it lands');
  assert.equal(pack.day(null), null); assert.equal(pack.day('not a date'), null);
});
