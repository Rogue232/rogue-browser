// The versions of the Terms of Service and Privacy Policy, and the exact consent wording.
// One source for the public pages (site-src/legal.mjs), the server functions that write consent
// records (portal-signup, account-security's re-accept, stripe-webhook) and the portal's re-accept banner.
//
// A version is the date the text was published (YYYY-MM-DD, so versions compare as strings).
// `lastMaterial` is the most recent version a client has to accept again: bump it only for a
// material change, and email active clients at least 14 days before it takes effect (Terms §13).
// A wording fix bumps `version` and leaves `lastMaterial` alone, so nobody is asked again.

const LEGAL = {
  terms: { version: '2026-12-12', lastMaterial: '2026-12-12', updated: 'December 12, 2026', path: '/terms.html' },
  privacy: { version: '2026-12-12', lastMaterial: '2026-12-12', updated: 'December 12, 2026', path: '/privacy.html' },
  // Days after a material change is published before the portal shows only the new terms.
  graceDays: 30,
};

// The checkbox wording, stored word for word in every consent record.
const CONSENT_TEXT = {
  signup: 'I agree to the Terms of Service and Privacy Policy',
  portfolio: 'You can show my website in your portfolio and marketing',
  reaccept: 'I agree to the updated Terms of Service and Privacy Policy',
  checkout: 'I agree to the Terms of Service and Privacy Policy (Stripe checkout)',
};

const SURFACES = ['signup', 'checkout', 'form', 'reaccept'];

// Whether this profile has to accept again, and from when the portal blocks.
// accepted: { terms, privacy } versions on the profile (null when never recorded).
function acceptance(accepted = {}, now = new Date()) {
  const behind = (doc) => !accepted[doc] || String(accepted[doc]) < LEGAL[doc].lastMaterial;
  const docs = ['terms', 'privacy'].filter(behind);
  if (!docs.length) return { needed: false, docs: [], blocking: false, blockFrom: null };
  const published = docs.map((d) => LEGAL[d].lastMaterial).sort()[docs.length - 1];
  const blockFrom = new Date(Date.parse(published + 'T00:00:00Z') + LEGAL.graceDays * 86400000);
  return { needed: true, docs, blocking: now >= blockFrom, blockFrom: blockFrom.toISOString() };
}

function current() {
  return { terms: LEGAL.terms.version, privacy: LEGAL.privacy.version };
}

module.exports = { LEGAL, CONSENT_TEXT, SURFACES, acceptance, current };
