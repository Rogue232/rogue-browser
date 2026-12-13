// One spam score for every public form. Used twice with the same answer: by form-forward before the
// owner's alert goes (a submission that is certainly spam is held from the owner and sent to the studio
// inbox marked as held, never dropped), and by lead-record when the submission is stored and classified.
//
// Only certainties reach the threshold on their own: the hidden honeypot field filled in, three or
// more links, or wording no customer uses. Softer signs (a throwaway address, a name that is keyboard
// noise, a message with no letters from the Latin alphabet) only count together, so an unusual real
// customer is never held on one of them.
const THRESHOLD = 60;

const PHRASES = /\b(seo (services|expert|agency)|backlinks?|guest post|rank (your|you) (website|site)|first page of google|crypto|bitcoin|casino|viagra|cialis|loan offer|web ?traffic|increase your traffic|whatsapp me)\b/i;
const INTERNAL = new Set(['form-name', 'bot-field', 'ip', 'user_agent', 'referrer', 'g-recaptcha-response']);
// Throwaway inboxes: a sign, never proof.
const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'yopmail.com', 'trashmail.com', 'getnada.com', 'dispostable.com', 'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'mailnesia.com', 'mintemail.com', 'tempinbox.com', 'emailondeck.com', 'moakt.com', 'mohmal.com', 'spamgourmet.com', 'mytemp.email', 'tempr.email', 'discard.email', 'burnermail.io', 'inboxkitten.com', 'tmpmail.org', 'tmpmail.net', 'mail.tm', 'tempmailo.com']);

const domainOf = (email) => String(email || '').toLowerCase().split('@')[1] || '';
const isDisposable = (email) => DISPOSABLE.has(domainOf(email));

// Keyboard noise: a word of six letters or more with no vowel, six consonants in a row, or caps that
// flip back and forth. At least half the long words must look that way.
function looksRandom(text) {
  const words = String(text || '').match(/[A-Za-z]{6,}/g) || [];
  if (!words.length) return false;
  const noisy = words.filter((w) => !/[aeiouy]/i.test(w) || /[bcdfghjklmnpqrstvwxz]{6,}/i.test(w) || /[a-z][A-Z][a-z][A-Z]/.test(w));
  return noisy.length > 0 && noisy.length >= Math.ceil(words.length / 2);
}

// data: the form's fields. Returns { score, spam, reason, reasons }.
function score(input) {
  const data = input && typeof input === 'object' ? input : {};
  const fields = Object.entries(data).filter(([k, v]) => !INTERNAL.has(k) && v != null && typeof v !== 'object').map(([, v]) => String(v));
  const all = fields.join('\n');
  const hits = [];
  const add = (points, reason) => hits.push({ points, reason });

  if (data['bot-field']) add(100, 'honeypot field filled');
  const links = (all.match(/https?:\/\/|www\./gi) || []).length;
  if (links >= 3) add(60, `${links} links in the message`);
  else if (links) add(15 * links, `${links} ${links === 1 ? 'link' : 'links'} in the message`);
  if (PHRASES.test(all)) add(60, 'known spam wording');

  const email = (all.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) || [])[0];
  if (email && isDisposable(email)) add(25, 'throwaway email address');
  const name = data.name || data.full_name || data.fullname || '';
  if (typeof name === 'string' && name && looksRandom(name)) add(25, 'the name is keyboard noise');
  const message = data.message || data.details || data.description || '';
  if (typeof message === 'string' && message && looksRandom(message)) add(20, 'the message is keyboard noise');
  const letters = all.replace(/[\s\d\p{P}\p{S}]/gu, '');
  if (letters.length >= 20 && (letters.match(/[A-Za-z]/g) || []).length / letters.length < 0.3) add(25, 'not written in the Latin alphabet');
  if (/<\/?(a|script|iframe)\b|\[url=/i.test(all)) add(40, 'HTML or forum link code in the message');

  const total = hits.reduce((n, h) => n + h.points, 0);
  const top = hits.slice().sort((a, b) => b.points - a.points)[0];
  return { score: total, spam: total >= THRESHOLD, reason: top ? top.reason : null, reasons: hits.map((h) => h.reason) };
}

module.exports = { THRESHOLD, PHRASES, score, isDisposable, looksRandom, domainOf };
