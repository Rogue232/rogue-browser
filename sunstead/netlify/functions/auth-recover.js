// "Forgot your password?" The sign-in page used to ask Supabase for the reset email directly, with
// nothing of ours in front of it. It asks here now: the owner's block list first, then limits per
// connection and per address (netlify/lib/abuse.js: 5 an hour and 20 a day per connection, 3 an hour
// and 6 a day per address), and only then does Supabase send its usual reset email.
//
// The answer is the same whether or not the address has an account, so this can't be used to find out
// who is a client. If the limits can't be read, nothing is sent (it fails closed). One exception:
// before the Dec 13 database update has run there is no table to count in, and a reset still goes,
// as it always did, so nobody is locked out of their account by a pending update.
const gotrue = require('../lib/gotrue');
const sb = require('../lib/supabase');
const abuse = require('../lib/abuse');
const { json, parseBody } = require('../lib/http');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const site = () => String(process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, '');

exports.handler = async (event, context, deps = {}) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const b = parseBody(event);
  if (!b || typeof b !== 'object') return json(400, { error: 'Bad request' });
  const email = String(b.email || '').trim().toLowerCase().slice(0, 320);
  if (!EMAIL.test(email)) return json(400, { error: 'bad_email' });
  // The hidden field no person fills in. A bot gets the usual answer and no email is sent.
  if (b.website) return json(200, { ok: true });

  const stop = await (deps.abuse || abuse).gate(event, 'auth.recover', { email }, { db: deps.db || sb.db, now: deps.now || Date.now(), missingOk: true });
  if (stop) return stop;

  const r = await (deps.recover || gotrue.recover)(email, `${site()}/portal/reset.html`);
  // Supabase has its own one-a-minute rule per address (429): to the person that is still "on its way".
  if (r && r.error && r.status !== 429) console.error('auth-recover', r.status, r.error);
  return json(200, { ok: true });
};
