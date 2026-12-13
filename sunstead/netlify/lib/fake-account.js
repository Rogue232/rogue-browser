// Is a new account a real business or a made-up one? Accounts are made by a paid checkout (real money,
// never scored here) or, when the owner has opened it, by the signup page. Anything else arrived by
// calling the database's own signup address directly, which the site never does.
//
// A score of SUSPECT or more means: no welcome email goes to the address (a welcome sent to an address
// a stranger typed is how a signup form becomes a way to send spam), the account is flagged for the
// owner, and nothing else is done to it. Only the owner removes an account.
const spam = require('./spam-score');

const SUSPECT = 50;

// account: { email, business_name, owner_first_name, phone, domain }
// ctx: { source: 'checkout' | 'preview' | 'comp' | 'signup' | null, signupOpen, recentCount }
function score(account = {}, ctx = {}) {
  const hits = [];
  const add = (points, reason) => hits.push({ points, reason });
  if (['checkout', 'preview', 'comp'].includes(ctx.source)) return { score: 0, suspect: false, reasons: [] };

  if (!ctx.signupOpen) add(70, 'made outside the site: public signup is closed, and no checkout made this account');
  if (spam.isDisposable(account.email)) add(50, 'throwaway email address');
  if (spam.looksRandom(account.business_name)) add(30, 'the business name is keyboard noise');
  if (spam.looksRandom(account.owner_first_name)) add(20, 'the first name is keyboard noise');
  if (/https?:\/\/|www\./i.test(`${account.business_name || ''} ${account.owner_first_name || ''}`)) add(40, 'a link where a name should be');
  if (spam.PHRASES.test(`${account.business_name || ''} ${account.owner_first_name || ''}`)) add(40, 'spam wording in the name');
  const local = String(account.email || '').split('@')[0];
  if (/\d{6,}/.test(local) || (local.length >= 12 && !/[aeiouy]/i.test(local))) add(15, 'a machine-made email name');
  if (!String(account.business_name || '').trim() && !String(account.owner_first_name || '').trim()) add(20, 'no business name and no first name');
  if ((ctx.recentCount || 0) >= 3) add(40, `${ctx.recentCount + 1} accounts made outside checkout in the last hour`);

  const total = hits.reduce((n, h) => n + h.points, 0);
  return { score: total, suspect: total >= SUSPECT, reasons: hits.map((h) => h.reason) };
}

/* ---------------- "we made this account" ---------------- */
// Just before the server makes an account (a paid checkout, or the owner's complimentary invite) it
// leaves a marker for that email address. The new-account webhook reads it: an account with a marker
// was made by the site; one without was not. The label inside the account's own details isn't used
// for this, because a stranger signing up directly can type anything there.
const rate = require('./rate-limit');
const MARK = 'account.made';
const MARK_MS = 15 * 60 * 1000;

async function mark(db, email, now = Date.now()) {
  try {
    await db('POST', 'rate_events', { body: [{ at: new Date(now).toISOString(), bucket: MARK, key: `email:${rate.sha(email)}` }], prefer: 'return=minimal' });
    return true;
  } catch (e) { return false; }
}
// true | false, or null when it can't be read (the Dec 13 migration hasn't run): the caller then
// behaves as it did before this check existed.
async function madeByUs(db, email, now = Date.now()) {
  try {
    const since = new Date(now - MARK_MS).toISOString();
    const rows = await db('GET', `rate_events?select=at&bucket=eq.${MARK}&key=eq.${encodeURIComponent(`email:${rate.sha(email)}`)}&at=gt.${encodeURIComponent(since)}&limit=1`);
    return !!(rows && rows[0]);
  } catch (e) { return null; }
}

module.exports = { SUSPECT, score, mark, madeByUs };
