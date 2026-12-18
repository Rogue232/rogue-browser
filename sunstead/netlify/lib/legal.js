// PENDING ATTORNEY REVIEW before first paying client.
//
// The versions of the Terms of Service, the Privacy Policy and the Cancellation page, and the exact
// consent wording. One source for the public pages (site-src/legal.mjs), the server functions that write
// agreement records (portal-signup, account-security's re-accept, stripe-webhook, plan-cancel) and the
// portal's re-accept banner. The text itself is netlify/lib/legal-text.js.
//
// A version is the date the text was published (YYYY-MM-DD, so versions compare as strings), with a
// plain number beside it for people. Every published version, its effective date and the SHA-256 of
// its text are in legal-versions.json, written by `npm run legal:publish` and never by hand; the same
// rows go in the legal_documents table. A test fails if the text changes without a new version.
// `lastMaterial` is the most recent version a client has to accept again: bump it only for a material
// change. Existing clients are emailed 30 days before it takes effect for them (Terms, "Changes to
// these terms"; Owner view → Legal sends the notice and logs it). A wording fix bumps `version` and
// leaves `lastMaterial` alone, so nobody is asked again.
//
// ON THE DAY THIS SHIPS: set VERSION to that day's date, then run `npm run legal:publish` and `npm run build`.
const VERSION = '2026-12-17';
const PREVIOUS = '2026-12-13';
// The version production serves (shipped Dec 17, 2026). While VERSION equals it, the ship check doesn't ask for
// today's date: a later deploy of the same text keeps its effective date. A new VERSION must ship on its own date;
// set LIVE_VERSION to it once it has.
const LIVE_VERSION = '2026-12-17';
const longDate = (v) => new Date(v + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const LEGAL = {
  terms: { version: VERSION, number: 2, lastMaterial: VERSION, updated: longDate(VERSION), path: '/terms/', previous: PREVIOUS, title: 'Terms of Service' },
  privacy: { version: VERSION, number: 2, lastMaterial: VERSION, updated: longDate(VERSION), path: '/privacy/', previous: PREVIOUS, title: 'Privacy Policy' },
  cancellation: { version: VERSION, number: 1, lastMaterial: VERSION, updated: longDate(VERSION), path: '/cancel/', previous: null, title: 'How cancelling works' },
  // Days between the notice of a material change and the day the portal shows only the new terms.
  graceDays: 30,
};
// Where an earlier version stays readable: /terms/2026-12-13/.
const archivePath = (doc, version) => `${LEGAL[doc].path}${version}/`;

// The checkbox wording, stored word for word in every consent record.
const CONSENT_TEXT = {
  signup: 'I agree to the Terms of Service and Privacy Policy',
  portfolio: 'You can show my website in your portfolio and marketing',
  reaccept: 'I agree to the updated Terms of Service and Privacy Policy',
  checkout: 'I agree to the Terms of Service and Privacy Policy (Stripe checkout)',
};

const SURFACES = ['signup', 'checkout', 'form', 'reaccept'];

// Every published version: [{ document, version, number, effective, sha256, path, current }].
const VERSIONS = require('./legal-versions.json');
// The row for a document's current version (its hash is what an agreement record stores).
const published = (doc, version = LEGAL[doc].version) => VERSIONS.find((v) => v.document === doc && v.version === version) || null;

// Whether this profile has to accept again, and from when the portal blocks.
// accepted: { terms, privacy } versions on the profile (null when never recorded).
// noticeAt: when this client was emailed the notice of the change (legal_notices). Left out, the clock
// starts on the day the version was published; null means no notice has gone yet, so nothing blocks.
function acceptance(accepted = {}, now = new Date(), { noticeAt } = {}) {
  const behind = (doc) => !accepted[doc] || String(accepted[doc]) < LEGAL[doc].lastMaterial;
  const docs = ['terms', 'privacy'].filter(behind);
  if (!docs.length) return { needed: false, docs: [], blocking: false, blockFrom: null };
  const published = Date.parse(docs.map((d) => LEGAL[d].lastMaterial).sort()[docs.length - 1] + 'T00:00:00Z');
  if (noticeAt === null) return { needed: true, docs, blocking: false, blockFrom: null };
  const from = noticeAt === undefined ? published : Math.max(published, Date.parse(noticeAt));
  const blockFrom = new Date(from + LEGAL.graceDays * 86400000);
  return { needed: true, docs, blocking: now >= blockFrom, blockFrom: blockFrom.toISOString() };
}

// The name a notice of a change is logged under in legal_notices: one per material version.
const noticeKey = (version = [LEGAL.terms.lastMaterial, LEGAL.privacy.lastMaterial].sort()[1]) => `change:${version}`;

function current() {
  return { terms: LEGAL.terms.version, privacy: LEGAL.privacy.version };
}

module.exports = { LEGAL, VERSION, PREVIOUS, LIVE_VERSION, VERSIONS, CONSENT_TEXT, SURFACES, acceptance, current, published, archivePath, longDate, noticeKey };
