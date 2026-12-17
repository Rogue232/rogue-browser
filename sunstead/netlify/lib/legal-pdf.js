// Two legal PDFs, written with the same dependency-free writer as the monthly report (report-pdf.js):
//
//   agreementHistory()  one client's full record: every agreement, cancellation and notice, with the
//                       document version, its SHA-256, the method, the time, the IP and the browser.
//                       Owner view -> client -> Legal -> "Agreement history (PDF)".
//   lawyerPack()        everything a lawyer needs in one file: each current legal document word for word,
//                       the open TODOs, the notes left for the lawyer, the agreement log's schema, the
//                       phone greeting, a sample recovery email and the retention schedule.
//                       `npm run legal:export`.
//
// Plain black on white, Helvetica, US Letter: these are records, not brochures.
const { Doc, width, wrap } = require('./report-pdf');
const T = require('./legal-text');
const { LEGAL, VERSIONS, longDate } = require('./legal');

const W = 612, H = 792, M = 54;
const INK = [0x29, 0x24, 0x20], MUTED = [0x6b, 0x65, 0x5d], LINE = [0xd9, 0xd2, 0xc4], TEAL = [0x1d, 0x7f, 0x71];
const TZ = 'America/New_York';
const stamp = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || '');
  return `${d.toLocaleString('en-US', { timeZone: TZ, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })} ET (${d.toISOString()})`;
};

// A document with a running footer (title left, page number right) on every page.
function open(title) {
  const d = new Doc();
  let n = 0;
  const foot = () => {
    n += 1;
    d.line(M, M + 18, W - M, M + 18, LINE);
    d.text(M, M + 5, title, { size: 8, color: MUTED });
    d.text(W - M, M + 5, `Page ${n}`, { size: 8, color: MUTED, align: 'right' });
  };
  d.footer = foot;
  const finish = d.toBuffer.bind(d);
  d.toBuffer = () => { foot(); return finish(); };
  d.h1 = (s) => { d.ensure(40); d.para(s, { size: 18, bold: true, lead: 1.25 }); d.y -= 6; };
  d.h2 = (s) => { d.y -= 8; d.ensure(46); d.para(s, { size: 12.5, bold: true, lead: 1.3 }); d.y -= 3; };
  d.h3 = (s) => { d.y -= 4; d.ensure(34); d.para(s, { size: 10.5, bold: true }); };
  d.p = (s, o = {}) => { d.para(s, { size: 9.5, ...o }); d.y -= 4; };
  d.small = (s, o = {}) => { d.para(s, { size: 8.5, color: MUTED, ...o }); d.y -= 3; };
  d.rule = () => { d.ensure(12); d.line(M, d.y - 4, W - M, d.y - 4, LINE); d.y -= 12; };
  // label / value pairs, the value wrapping in its own column.
  d.pairs = (rows, { labelW = 118, size = 9 } = {}) => {
    for (const [k, v] of rows) {
      const lines = wrap(v == null || v === '' ? 'Not recorded' : String(v), size, false, W - 2 * M - labelW);
      d.ensure(lines.length * size * 1.4 + 2);
      d.text(M, d.y - size, k, { size, color: MUTED });
      for (const l of lines) { d.text(M + labelW, d.y - size, l, { size }); d.y -= size * 1.4; }
    }
    d.y -= 2;
  };
  return d;
}

const DOC_NAME = { terms: 'Terms of Service', privacy: 'Privacy Policy', cancellation: 'Cancellation page' };
const KIND = { agreed: 'Agreed to', cancelled: 'Cancelled the plan under', cancel_withdrawn: 'Took the cancellation back under' };

// client: { business, email, id }. rows: agreements, oldest first. notices: legal_notices rows.
function agreementHistory({ client, agreements = [], notices = [], generatedAt = new Date().toISOString(), generatedBy = null }) {
  const d = open(`Agreement history: ${client.business || client.email || client.id}`);
  d.h1('Agreement history');
  d.pairs([
    ['Client', client.business || 'No business name on record'],
    ['Account email', client.email],
    ['Client id', client.id],
    ['Generated', `${stamp(generatedAt)}${generatedBy ? ` by ${generatedBy}` : ''}`],
    ['Records', `${agreements.length} agreement ${agreements.length === 1 ? 'entry' : 'entries'}, ${notices.length} ${notices.length === 1 ? 'notice' : 'notices'}`],
  ]);
  d.small('Every entry was written by the server at the moment it happened and cannot be edited or deleted. The SHA-256 is the fingerprint of the exact document text that was in force: the same text always gives the same fingerprint (the published versions are listed at the end).');
  d.rule();

  d.h2('Agreements and cancellations');
  if (!agreements.length) d.p('No entries on record for this client.');
  agreements.forEach((a, i) => {
    d.ensure(110);
    d.h3(`${i + 1}. ${KIND[a.kind] || a.kind} the ${DOC_NAME[a.document] || a.document}, version ${a.version}`);
    d.pairs([
      ['When', stamp(a.agreed_at)],
      ['Method', a.method],
      ['Document SHA-256', a.hash || 'Version not in the published table'],
      ['Email', a.email],
      ['IP address', a.ip],
      ['Browser', a.user_agent],
      ...(a.checkout_session_id ? [['Checkout session', a.checkout_session_id]] : []),
      ['Recorded by', a.recorded_by],
      ...(a.detail ? [['What was shown', a.detail]] : []),
    ]);
    d.y -= 4;
  });

  d.h2('Notices sent');
  if (!notices.length) d.p('No notices on record for this client.');
  notices.forEach((n, i) => {
    d.ensure(70);
    d.h3(`${i + 1}. ${n.notice}`);
    d.pairs([
      ['Sent', stamp(n.sent_at)],
      ['To', n.email],
      ['Documents', Array.isArray(n.documents) ? n.documents.join(', ') : n.documents],
      ['Takes effect', n.effective_on],
      ['Email template', n.template],
      ['Sent by', n.sent_by],
    ]);
  });

  d.h2('Published versions');
  d.pairs(VERSIONS.map((v) => [`${DOC_NAME[v.document] || v.document} ${v.version}`, `effective ${v.effective}, SHA-256 ${v.sha256}`]), { labelW: 168, size: 8 });
  return d.toBuffer();
}

// One legal document, word for word, from the same blocks the page is built from.
function writeDocument(d, key) {
  const doc = T.doc(key), L = LEGAL[key];
  d.newPage();
  d.h1(doc.title);
  d.small(`Version ${L.version}  |  Effective ${longDate(L.version)}  |  sunsteadstudio.com${L.path}  |  SHA-256 ${T.hash(key)}`);
  d.p(T.untag(doc.intro));
  if (doc.summary) {
    d.h3(doc.summary.title);
    doc.summary.items.forEach((i) => { d.para(T.untag(i.q), { size: 9.5, bold: true }); d.p(T.untag(i.a)); });
  }
  doc.sections.forEach((s, n) => {
    d.h2(`${n + 1}. ${T.untag(s.title)}`);
    for (const b of s.blocks) {
      if (b.h3) { d.h3(T.untag(b.h3)); continue; }
      if (b.cta) continue; // a button on the page, not a clause
      const lines = T.blockText(b);
      const indent = b.ul || b.steps || b.table || b.ledger || b.ledgers ? 12 : 0;
      lines.forEach((l) => d.para(l, { size: 9.5, x: M + indent, w: W - 2 * M - indent, bold: !!b.todo, color: b.todo ? TEAL : INK }));
      d.y -= 4;
      if (b.lawyer) d.small(`For the lawyer: ${b.lawyer}`, { x: M + 12, w: W - 2 * M - 12 });
    }
  });
}

// greeting: the phone line's opening sentence. recoveryEmail: { subject, text, status }.
// schemaSql: the agreement log's tables as SQL. generatedAt: ISO.
function lawyerPack({ greeting, recoveryEmail, schemaSql, generatedAt = new Date().toISOString() }) {
  const d = open('Sunstead Studio: legal pack for review');
  d.h1('Sunstead Studio: legal pack for review');
  d.p('PENDING ATTORNEY REVIEW before first paying client. Nothing in this pack has been reviewed by a lawyer. It was written from the owner\'s plain-language terms; where something was missing it is marked TODO instead of guessed.', { bold: true });
  d.pairs([
    ['Generated', stamp(generatedAt)],
    ['Business', `${T.ENTITY} (the owner is a sole proprietor with no LLC; no personal name is printed, at the owner's request), ${T.ADDRESS}`],
    ['Governing law', `Florida; venue ${T.COUNTY}`],
    ['Contact', T.EMAIL],
  ]);
  d.h2('What is in this pack');
  ['1. Terms of Service, current version, word for word', '2. Privacy Policy, current version, word for word', '3. Cancellation page, current version, word for word',
    '4. Open TODOs and placeholders', '5. Notes and questions for the lawyer, by clause', '6. Published versions and their fingerprints', '7. Agreement log: how consent and cancellations are recorded (schema)',
    '8. Phone line greeting (recording disclosure)', '9. Sample recovery email', '10. Retention schedule and service providers'].forEach((l) => d.para(l, { size: 9.5 }));

  for (const key of T.DOC_KEYS) writeDocument(d, key);

  d.newPage();
  const todos0 = T.DOC_KEYS.flatMap((k) => T.todos(k));
  d.h1('Open TODOs and placeholders');
  d.p(todos0.length ? 'Each of these is printed on the page as a visible TODO. The production deploy is refused while any remain (npm run ship:check).' : 'None. Every gap in the source text was settled by the owner on December 17, 2026; the notes by clause below say which wording that was.');
  todos0.forEach((t, i) => { d.h3(`${i + 1}. ${DOC_NAME[t.document]}, section ${t.section}`); d.p(t.todo); });
  d.h3('How the business is named');
  d.p(`The owner is a sole proprietor (no LLC) and asked that no personal name be printed. The business is named as "${T.ENTITY}". Venue: ${T.COUNTY}, Florida.`);

  d.h2('Notes and questions for the lawyer, by clause');
  const notes = T.DOC_KEYS.flatMap((k) => T.clauses(k)).filter((c) => c.lawyer);
  if (!notes.length) d.p('None recorded.');
  notes.forEach((c, i) => { d.h3(`${i + 1}. ${DOC_NAME[c.document]}, section ${c.section}`); d.small(`Clause: ${c.text}`); d.p(c.lawyer); });

  d.newPage();
  d.h1('Published versions');
  d.p('Each version of each document is published once with the SHA-256 of its plain text. A client\'s agreement entry stores the version and that fingerprint. Older versions stay readable on the site at /terms/<date>/ and /privacy/<date>/.');
  d.pairs(VERSIONS.map((v) => [`${DOC_NAME[v.document] || v.document} ${v.version}`, `effective ${v.effective}, SHA-256 ${v.sha256}`]), { labelW: 168, size: 8 });

  d.h2('Agreement log');
  d.p('Three tables. All are append-only (a database trigger refuses updates and deletes), sit behind row-level security, and can be written only by the server. A client can read their own rows and cannot write any. Methods recorded: checkout checkbox, portal, email reply, and owner action (used only when the owner cancels a plan for non-payment).');
  String(schemaSql || 'Schema not supplied.').split('\n').forEach((l) => {
    const lines = l.trim() === '' ? [''] : wrap(l.replace(/\t/g, '  '), 7.5, false, W - 2 * M);
    lines.forEach((x) => { d.ensure(10); d.text(M, d.y - 7.5, x, { size: 7.5, color: INK }); d.y -= 10; });
  });

  d.newPage();
  d.h1('Phone line greeting');
  d.p('The first thing a caller hears on the Front Desk demo line. Every Front Desk greeting must say the call is recorded and that the caller is speaking with an AI assistant.');
  d.p(greeting || 'Greeting not supplied.', { x: M + 12, w: W - 2 * M - 12 });

  d.h2('Sample recovery email');
  d.p(`Status: ${(recoveryEmail && recoveryEmail.status) || 'DRAFT, not in use'}. Revenue Recovery is a limited pilot and its emails are not built or approved. This sample shows the kind of message the Terms describe: sent by email in the client's name to the client's own past customers, each with a way to stop.`);
  if (recoveryEmail) { d.para(`Subject: ${recoveryEmail.subject}`, { size: 9.5, bold: true, x: M + 12, w: W - 2 * M - 12 }); d.y -= 4; String(recoveryEmail.text).split('\n').forEach((l) => (l.trim() ? d.para(l, { size: 9.5, x: M + 12, w: W - 2 * M - 12 }) : (d.y -= 6))); }

  d.h2('Retention schedule');
  d.pairs(T.RETENTION, { labelW: 190 });
  d.h2('Service providers');
  d.pairs(T.PROVIDERS, { labelW: 110 });
  return d.toBuffer();
}

module.exports = { agreementHistory, lawyerPack, stamp, width };
