// The replies drafted for a client's Google reviews. Fixed texts, filled only with the reviewer's
// first name and the business's own name: a draft never repeats what the review said, never admits
// fault, never offers money, and never promises anything. A draft is only ever a suggestion: nothing
// is posted until the owner approves that exact text.
//
// The texts are written out in docs/gbp-reply-drafts.md for the owner's approval. A test fails if
// this file and that one differ.
const TEXTS = {
  thanks: '{greeting}thank you for the review. We appreciate you taking the time. {sign}',
  middle: '{greeting}thank you for the feedback. If there is anything we could have done better, please get in touch with us directly so we can look at it. {sign}',
  low: '{greeting}we are sorry to read this. Please get in touch with us directly so we can look into what happened. {sign}',
};
const MAX_REPLY = 1500;

// A first name we are willing to print: one plain word. Anything else gets no greeting by name.
function firstName(displayName) {
  const first = String(displayName || '').trim().split(/\s+/)[0] || '';
  return /^[A-Za-zÀ-ÿ'’-]{2,20}$/.test(first) && !/^(a|anonymous|google|user)$/i.test(first) ? first.charAt(0).toUpperCase() + first.slice(1) : null;
}
function which(stars) { return stars >= 4 ? 'thanks' : stars === 3 ? 'middle' : 'low'; }

// { text, template }. business: the name on the profile. owner: the owner's first name, if on file.
function draft({ stars, reviewer, business, owner }) {
  const key = which(Number(stars) || 0);
  const name = firstName(reviewer);
  const greeting = name ? `${name}, ` : '';
  const sign = owner ? `${owner}, ${business}` : String(business || '').trim();
  let text = TEXTS[key].replace('{greeting}', greeting).replace('{sign}', sign).replace(/\s+/g, ' ').trim();
  text = text.charAt(0).toUpperCase() + text.slice(1);
  return { text, template: key };
}

const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
const starsOf = (v) => (typeof v === 'number' ? v : STARS[String(v || '').toUpperCase()] || null);

module.exports = { TEXTS, MAX_REPLY, draft, firstName, which, starsOf };
