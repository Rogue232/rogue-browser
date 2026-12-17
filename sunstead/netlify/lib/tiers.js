// Notification tiers: how loudly something reaches the owner.
//
//   now     emailed to the studio inbox the moment it is found (a site down, a failed payment, a
//           form that stopped forwarding, an urgent vulnerability, a one- or two-star review)
//   today   a line in the daily digest, and an item in the exception queue
//   digest  Monday's list: small things that compound but can wait a week
//
// One function decides, so the queue, the alert email and the digest never disagree. A stored
// risk_flags.tier wins; otherwise the kind (and, for kind 'other', what the source_id says it is).
const TIERS = ['now', 'today', 'digest'];
const WORDS = {
  now: { label: 'Now', line: 'Emailed to you at once' },
  today: { label: 'Today', line: 'In today\'s digest' },
  digest: { label: 'Digest', line: 'In Monday\'s list' },
};

const BY_KIND = {
  payment_failed: 'now', dispute: 'now', unmatched_payment: 'now', teardown_failed: 'now', site_down: 'now',
  refund: 'today', request_two_rounds: 'today', report_needs_note: 'today', gbp_confirm: 'today', review_reply: 'today', spam_review: 'today',
  google_missing: 'digest',
};
// kind 'other' flags say what they are in their source_id (the part before the first colon).
const BY_SOURCE = { autopilot: 'now', hold: 'today', google: 'today', fake: 'today', email: 'today', pod: 'today', review: 'today', spam: 'today', vuln: 'now' };

function tierOf(item) {
  if (!item) return 'today';
  if (TIERS.includes(item.tier)) return item.tier;
  if (BY_KIND[item.kind]) return BY_KIND[item.kind];
  const src = String(item.source_id || item.sourceId || '').split(':')[0];
  return BY_SOURCE[src] || 'today';
}

// A vulnerability's severity, as a tier.
const BY_SEVERITY = { urgent: 'now', soon: 'today', small: 'digest', minor: 'digest' };
const severityTier = (sev) => BY_SEVERITY[sev] || 'digest';

// Things that move money, carry legal weight, are a refund, or launch something. Acting on one of
// these in the queue always shows a sentence saying exactly what will happen, and needs a second press.
const CAREFUL_KINDS = new Set(['payment_failed', 'refund', 'dispute', 'unmatched_payment', 'teardown_failed', 'review_reply', 'spam_review']);
const CAREFUL_SOURCES = new Set(['hold', 'dunning']);
function careful(item) {
  if (!item) return false;
  if (CAREFUL_KINDS.has(item.kind)) return true;
  return CAREFUL_SOURCES.has(String(item.source_id || item.sourceId || '').split(':')[0]);
}

// What closing a careful item in the queue does, and what it doesn't, in one sentence. Closing an
// item never moves money by itself: the sentence says so, and says where the real action is taken.
function restateResolve(flag) {
  const what = String(flag.title || 'this item').replace(/\s+/g, ' ').trim();
  const src = String(flag.source_id || '').split(':')[0];
  if (flag.kind === 'payment_failed') return `This closes the failed-payment item "${what}". It does not retry the charge, refund anything or change their plan. Stripe keeps retrying on its own schedule; anything else is done in Stripe.`;
  if (flag.kind === 'refund') return `This closes the refund item "${what}". The refund itself was made in Stripe and stays as it is. Nothing is sent to the client.`;
  if (flag.kind === 'dispute') return `This closes the dispute item "${what}". It does not answer the dispute: that is done in Stripe before its deadline, and closing this here changes nothing there.`;
  if (src === 'dunning') return `This closes the unpaid-invoice item "${what}". It does not cancel their plan, lift the pause or change anything in Stripe. To cancel for non-payment, press "Cancel for non-payment" on their page instead.`;
  if (src === 'hold') return `This closes the note "${what}". The hold on their first charge stays exactly as it is in Stripe; the charge date is only ever set by Mark live.`;
  return `This closes "${what}". Nothing else changes.`;
}

module.exports = { TIERS, WORDS, tierOf, severityTier, careful, restateResolve };
