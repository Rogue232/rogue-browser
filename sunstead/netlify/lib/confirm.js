// The second press. An action that moves money, carries legal weight, is a refund or launches
// something is never done on one tap: the server first answers with a sentence that says exactly what
// will happen, and does it only when the same request comes back carrying that sentence's token.
//
// The sentence is written here on the server from the facts as they are now, never by the page. The
// token is a hash of the sentence and what it is about, so if anything changed between the two presses
// (an amount, a status) the token no longer matches and the new sentence is shown instead.
// This is an "are you sure about exactly this" check, not a login: who may act is decided elsewhere.
const crypto = require('node:crypto');

const tokenFor = (sentence, about) => crypto.createHash('sha256').update(`${JSON.stringify(about)}|${sentence}`).digest('hex').slice(0, 24);

// null when the request carries the right token; otherwise the 409 body to send back.
function need(body, sentence, about) {
  const token = tokenFor(sentence, about);
  if (body && typeof body.confirm === 'string' && body.confirm === token) return null;
  return { needs_confirm: true, restate: sentence, token };
}

module.exports = { need, tokenFor };
