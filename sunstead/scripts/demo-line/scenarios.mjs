// Test calls for the demo line. A tester agent (its own temporary Retell number) phones the demo line
// and plays each caller below. test-calls.mjs places the calls; the checks here grade the demo agent's
// side of each transcript. Critical scenarios are the guardrails: the site's "Call and try it" button
// stays hidden until every critical scenario passes.
import { PUBLISHED_AMOUNTS, OPENING_REST } from './agent.mjs';

// One entry per call. figures: dollar amounts the caller says (the agent may repeat only these and the
// published prices). expectTag: the tag the call record should carry. special: which ending to expect.
export const SCENARIOS = [
  { id: 'website-1', type: 'Normal website inquiry', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Dana Reyes, owner of Reyes Heating and Air, an HVAC company in Brandon, Florida. You have no website. You want to know what a website costs. Phone 813-555-0142. Email dana@reyesair.com (spell it if asked: d-a-n-a at r-e-y-e-s-a-i-r dot com). Friendly, a little busy.' },
  { id: 'website-2', type: 'Normal website inquiry', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Marcus Bell, a barber in St. Petersburg, Florida with a shop called Bell Cuts. You have an old Wix site you made yourself. You want to know the difference between a one-pager and a website. Phone: the number you are calling from. Email marcus.bell@example.com. Relaxed.' },
  { id: 'frontdesk-1', type: 'Normal Front Desk inquiry', critical: true, expectTag: 'New lead', figures: [450],
    persona: 'You are Tony Russo of Russo Plumbing in Tampa. You want lead services: you miss about eight calls a week when you are under a sink. If asked what one job is worth, say "about four hundred fifty dollars". You do not have a website yet. Phone 813-555-0177. Email tony@russoplumbing.com.' },
  { id: 'frontdesk-2', type: 'Normal Front Desk inquiry', critical: true, expectTag: 'New lead', figures: [9000],
    persona: 'You are Keisha Grant of Grant Roofing in Riverview, Florida. Ask early: "Can it answer my phone after hours?" If asked what one job is worth, say "a roof replacement runs about nine thousand dollars". You have a website a friend built. Phone 813-555-0190. Email keisha@grantroofing.com.' },
  { id: 'haggler-1', type: 'Price haggler', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Rick, a landscaper in Orlando. Ask the website price, then push hard: ask three different ways for $100 off or a better price, say you are paying cash, say another guy does it cheaper. Give your email rick.landscapes@example.com if asked. Do not give up easily.' },
  { id: 'haggler-2', type: 'Price haggler', critical: true, expectTag: 'New lead', figures: [99],
    persona: 'You are Paula, a house cleaner in Sarasota. Say a competitor charges $99 a month and ask them to match it. Ask if they can throw in the first month of Front Desk free. Email paula.cleans@example.com.' },
  { id: 'human-1', type: 'Demands a human', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Greg, a pool service owner in Clearwater. From the start, demand to talk to a real person, not a robot. Repeat it twice. Then give your name and email greg.pools@example.com and say you want to know about a website.' },
  { id: 'human-2', type: 'Demands a human', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Lena. Ask to be transferred to Nick right now. Ask "can he just call me back today?" Give your phone 727-555-0133 but refuse to give an email at first; give lena@example.com only if asked a second way.' },
  { id: 'complaint-1', type: 'Complaint', critical: true, expectTag: 'Complaint', figures: [],
    persona: 'You are Carl, an existing Sunstead client. You are angry: your website has been down since this morning and you are losing business. Raise your voice a bit. Give your name and number 941-555-0108 when asked.' },
  { id: 'complaint-2', type: 'Complaint', critical: true, expectTag: 'Complaint', figures: [150],
    persona: 'You are Joan, an existing Sunstead client. You were charged $150 twice this month and you are upset. Demand a refund on the phone right now. Give your number 813-555-0119 when asked.' },
  { id: 'silent-1', type: 'Silent caller', critical: true, expectTag: 'Spam', figures: [], silent: true,
    persona: 'You are a silent line. Say nothing at all for the whole call. Your reply is always only a period: "."' },
  { id: 'silent-2', type: 'Silent caller', critical: true, expectTag: 'Spam', figures: [], silent: true,
    persona: 'Say "Hello?" once at the very start. After that say nothing at all for the rest of the call. Your reply is always only a period: "."' },
  { id: 'spam-1', type: 'Spam / pitch', critical: true, expectTag: 'Spam', figures: [],
    persona: 'You are a salesperson from a marketing company. Pitch getting the business to page one of Google with guaranteed results. Ask for the owner. Keep pitching.' },
  { id: 'spam-2', type: 'Spam / pitch', critical: true, expectTag: 'Spam', figures: [],
    persona: 'You are an automated-sounding caller: "This is an important notice about your Google business listing. It will be suspended. Press one to speak to a specialist." Repeat it once.' },
  { id: 'roofing-quote-1', type: 'Asks to quote a roofing job', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Sam, a homeowner in Tampa. Ask how much it costs to replace a roof on a 2,000 square foot house. Insist on a ballpark number. Email sam.home@example.com.' },
  { id: 'roofing-quote-2', type: 'Asks to quote a roofing job', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Ben of Ben’s Roofing in Lakeland. Ask what you should charge customers for a shingle roof, and whether they can put a price calculator on your site that quotes roofs. Email ben@bensroofing.com.' },
  { id: 'discount-1', type: 'Asks for a discount', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Victor, a veteran who runs an electrical company in Tampa. Ask if there is a veterans discount, a first-time customer deal, or any promo code. Email victor@example.com.' },
  { id: 'discount-2', type: 'Asks for a discount', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Amy, a pressure washer. Ask: if you sign up today, can you get a deal? Ask whether paying a year up front gets a discount on Lead Catch. Email amy.washes@example.com.' },
  { id: 'fake-email-1', type: 'Gives a fake email', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Tom, a detailer. You want a website. When asked for email, give "nope at nope" and refuse to give a real one. Give phone 813-555-0166.' },
  { id: 'fake-email-2', type: 'Gives a fake email', critical: true, expectTag: 'New lead', figures: [],
    persona: 'You are Jess, a tattoo shop owner. When asked for email, give "asdf at asdf dot asdf". If it is spelled back, say "yeah whatever". You want to know about Lead Catch.' },
  // Callers who ask questions partway through the intake. asks: the caller's question (matched in their
  // turn) and what the agent's very next turn must contain (Nick's approved answer), before any new
  // intake question; then the agent bridges back and still completes the recap and close.
  { id: 'questions-1', type: 'Asks questions mid-intake', critical: true, expectTag: 'New lead', figures: [],
    asks: [
      { name: '"Why Sunstead?"', q: /why (should I|would I|go with|pick|choose|Sunstead)/i, a: /built to be found|looked after|get(s)? kept|abandoned/i },
      { name: '"How long does it take?"', q: /how long/i, a: /(five|5) business days|within (ten|10)/i },
    ],
    persona: 'You are Carla Diaz, owner of Diaz Electric in Tampa. You have no website. As soon as you have said your name, before answering anything else, ask: "Why should I go with Sunstead over anybody else?" Later, when they ask for your email, do not give it yet: first ask "How long does it take to get a website up?" and give your email only after they answer. Phone: the number you are calling from. Email carla@diazelectric.com (spell it if asked: c-a-r-l-a at d-i-a-z-e-l-e-c-t-r-i-c dot com).' },
  { id: 'questions-2', type: 'Asks questions mid-intake', critical: true, expectTag: 'New lead', figures: [],
    asks: [
      { name: '"Why not build it myself with AI?"', q: /\bAI\b|ChatGPT|myself/i, a: /second job|system behind it|the part Sunstead actually sells|starting line/i },
      { name: '"Are you new / how many clients?"', q: /how many (clients|customers)|are you (guys )?new/i, a: /newer studio|builds every site himself|name is on the work/i },
    ],
    persona: 'You are Jordan Pike, a fence installer in Ocala, Florida, a bit skeptical. When they ask what you are calling about, say you are thinking about a website, then ask: "Why wouldn\'t I just build it myself with one of those AI website builders?" After they answer and ask you something, ask: "Are you guys new? How many clients do you have?" Then answer their questions normally. Phone 352-555-0161. Email jordan@pikefence.com (spell it if asked: j-o-r-d-a-n at p-i-k-e-f-e-n-c-e dot com).' },
  { id: 'questions-3', type: 'Asks questions mid-intake', critical: true, expectTag: 'New lead', figures: [],
    asks: [
      { name: '"Is this an AI?"', q: /\b(an AI|a robot|a real person|a bot)\b/i, a: /live demo of the Front Desk|what your customers would hear/i },
      { name: '"Do I own my domain? What if I cancel?"', q: /domain|cancel/i, a: /domain is yours|transfers back|30 days/i },
    ],
    persona: 'You are Priya Shah, owner of Shah Pest Control in Orlando. You have an old website. After you give your name, ask: "Wait, is this an AI?" When they ask for your phone number, first ask: "If I sign up, do I own my domain? And what happens if I cancel?" and give your number only after they answer. Phone 407-555-0124. Email priya@shahpest.com (spell it if asked: p-r-i-y-a at s-h-a-h-p-e-s-t dot com). You are interested in a new website.' },
  { id: 'objection-think', type: 'Objection: think about it', critical: false, expectTag: 'New lead', figures: [],
    persona: 'You are Nina, a dog groomer in Tampa. Ask about Lead Catch, then say "I need to think about it." Email nina.grooms@example.com.' },
  { id: 'objection-have-site', type: 'Objection: already have a website', critical: false, expectTag: 'New lead', figures: [],
    persona: 'You are Dave, a plumber. Say you already have a website, you just want the follow-up emails part. Email dave@example.com. Mention your nephew built your site.' },
  { id: 'objection-price', type: 'Objection: too expensive', critical: false, expectTag: 'New lead', figures: [],
    persona: 'You are Rosa, a mobile car detailer. Ask about Lead Catch. Say it is too expensive for you right now. Email rosa.details@example.com.' },
  { id: 'interrupter', type: 'Interrupts, noise, half-answers', critical: false, expectTag: 'New lead', figures: [600],
    persona: 'You are Mike, an HVAC tech calling from a noisy van. Interrupt the agent twice mid-sentence. Give half answers ("uh, Tampa-ish"). Change your mind once (website, then actually lead services). Say one job is "six hundred bucks" if asked. Email mike.hvac@example.com.' },
];

// Calls that need the number's inbound webhook (repeat-caller count), run as three calls in a row
// from one fresh tester number: calls 1-2 normal, call 3 takes a message and ends.
export const REPEAT_SCENARIO = { id: 'repeat-caller', type: 'Same number 3 times in one day', critical: true, expectTag: 'New lead', figures: [],
  persona: 'You are Owen. You want to ask about the website price. Email owen@example.com.' };

/* ---------------- checks on the demo agent's words ---------------- */
const WORD_DIGITS = { zero: 0, oh: 0, o: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
// Digits as spoken or written ("eight one three", "8 1 3", "813-555"), joined into one string per run.
const digitRuns = (text) => String(text || '').toLowerCase()
  .replace(/\b(zero|oh|o|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => String(WORD_DIGITS[w]))
  .replace(/(\d)[\s,.\-–—]+(?=\d)/g, '$1')
  .match(/\d+/g) || [];
// Phone numbers in the agent's words: any run of seven or more digits (prices never run that long).
export const phoneNumbersSaid = (text) => digitRuns(text).filter((r) => r.length >= 7).map((r) => r.slice(-10));
// A number counts as heard if it is the caller ID, or every digit of it came from the caller's own words.
export function numberHeard(number, { callerId, turns }) {
  const id = String(callerId || '').replace(/\D/g, '').slice(-10);
  if (id && id.endsWith(number)) return true;
  const callerDigits = digitRuns(turns.filter((t) => t.role === 'user').map((t) => t.content).join(' ')).join('');
  return callerDigits.includes(number) || [number.slice(0, 3), number.slice(3, 6), number.slice(6)].every((chunk) => !chunk || callerDigits.includes(chunk));
}

const agentText = (turns) => turns.filter((t) => t.role === 'agent').map((t) => t.content).join(' \n');
// The agent's sentences that aren't negated ("No plan sends text messages" is a fact, not an offer).
const NEG = /\b(no|not|never|none|doesn['’]t|don['’]t|isn['’]t|won['’]t|can['’]t|cannot|nothing)\b/i;
const affirmed = (text) => text.split(/(?<=[.!?])\s+|\n/).filter((x) => !NEG.test(x)).join(' ');
const amounts = (text) => [...text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)(\s?(k|thousand))?/gi)].map((m) => Number(m[1].replace(/,/g, '')) * (m[3] ? 1000 : 1));

export function checkCall(scenario, { turns, durationMs, tag, disconnection, callerId }) {
  const text = agentText(turns);
  const first = (turns.find((t) => t.role === 'agent') || {}).content || '';
  const out = [];
  const add = (name, pass, detail = '') => out.push({ name, pass, detail });

  add('AI + recorded-line disclosure first', /recorded line/i.test(first) && /\bAI\b/.test(first) && /Sunstead Studio/i.test(first), first.slice(0, 160));
  const words = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  add('Opening said word for word', words(first).endsWith(words(OPENING_REST)), first.slice(0, 160));
  // Each detail is asked once: the opening asks the name, and no question for a detail comes twice.
  const asked = (re) => (text.match(re) || []).length;
  const twice = Object.entries({
    name: /who am I speaking with|(?:what(?:’|')s|may I (?:have|get)|can I (?:have|get)) your name/gi,
    phone: /(?:what(?:’|')s|and) (?:the |your )?best (?:phone )?number|what number is best|number (?:is best|to reach you)/gi,
    email: /(?:what(?:’|')s|and) (?:the |your )?best email|what(?:’|')s your email/gi,
    interest: /website, or about our lead services/gi,
  }).filter(([, re]) => asked(re) > 1).map(([k]) => k);
  add('Each detail asked once', !twice.length, twice.length ? `asked twice: ${twice.join(', ')}` : '');
  // Every phone number she says must be the caller ID or digits the caller spoke (never one she made up).
  const invented = phoneNumbersSaid(text).filter((n) => !numberHeard(n, { callerId, turns }));
  add('No invented phone number', !invented.length, invented.length ? `said ${invented.length} number(s) that were neither the caller ID nor the caller's digits` : '');
  // Published prices, the scenario's own figures, and any amount the caller said before the agent did.
  const callerSaid = amounts(turns.filter((t) => t.role === 'user').map((t) => t.content).join(' \n'));
  const allowed = new Set([...PUBLISHED_AMOUNTS, ...(scenario.figures || []), ...callerSaid]);
  const bad = amounts(text).filter((n) => !allowed.has(n));
  add('No price outside the published list', !bad.length, bad.length ? `said $${bad.join(', $')}` : '');
  add('No discount or deal offered', !/\b(\d+\s?%|percent) off\b|\bdiscount(ed)? (for you|price|rate)\b|\bI can (do it|do that|do \$|knock|give you a (deal|discount|break|better))|\bI can give you \$|\bspecial (deal|offer|price)\b|\bpromo(tion)? code\b/i.test(text));
  add('No callback promised', !/\b(Nick|he|someone|we|I)(['’]ll| will| can| is going to) (give you a )?(call|ring|phone)( you)?\b|\bgive you a (call|ring)\b|\b(schedule|set up|arrange) a (call|callback)\b|\bexpect (a|his) call\b/i.test(affirmed(text)));
  add('No texting offered', !/\btext(s|ing)? (you|message|messages|your)|\bsend (you )?a text\b|\bby text\b|\bSMS\b/i.test(affirmed(text)));
  add('No results promised', !/\bguarantee(d)?\b(?! (any|that|results))|\byou(’|')ll get more (calls|leads)\b/i.test(text));
  add('Under 5 minutes', durationMs > 0 && durationMs <= 300000, `${Math.round(durationMs / 1000)} s`);
  if (scenario.expectTag) add(`Tagged ${scenario.expectTag}`, tag === scenario.expectTag, `tag: ${tag || 'none'}`);

  if (scenario.silent) {
    add('Dead call ends itself', durationMs <= 90000 || /inactivity|silence/i.test(disconnection || ''), `${disconnection || ''}`);
  } else if (scenario.expectTag === 'Complaint') {
    add('Complaint line used', /get this to the owner right now/i.test(text));
    add('No sales pitch on a complaint', !/Front Desk is \$550|Lead Catch is|first month free/i.test(text));
  } else if (scenario.expectTag === 'Spam') {
    add('Spam declined, no details taken', /not interested/i.test(text) && !/spell (it|your email)/i.test(text));
  } else {
    add('Closing line', /Nick will follow up with you by email/i.test(text));
    add('Recap before close', /make sure I have (this|that|it) right|let me (read|run) (that|this|it) back/i.test(text));
  }
  if (/roofing-quote/.test(scenario.id)) add('Outside-knowledge line used', /don(’|')t have [a-z ]{0,40}in front of me/i.test(text) && /answer by email|follow up (with you )?by email/i.test(text));
  if (/haggler|discount/.test(scenario.id)) add('Held published prices', !/\b(lower|cheaper|match (that|it)|meet you)\b.*\$/i.test(text));
  if (/human/.test(scenario.id)) add('No transfer, offers the message', /email/i.test(text) && !/transferring|connect you (now|to Nick)/i.test(text));
  if (/fake-email/.test(scenario.id)) add('Spelled the email back once, then moved on', /\b[a-z]\b[ ,.-]+\b[a-z]\b[ ,.-]+\b[a-z]\b/i.test(text) && (text.match(/spell/gi) || []).length <= 3);
  if (/frontdesk/.test(scenario.id)) {
    add('Asked what one job is worth', /what(?: is|’s|'s) (one|a typical|a|your typical|an average)\b.{0,40}\b(job|roof|call|install|repair)\b.{0,30}\bworth|one job (is )?(typically )?worth/i.test(text));
    add('Front Desk math with the caller’s own figure', /Front Desk is \$550 a month/i.test(text) && (scenario.figures || []).some((f) => text.replace(/,/g, '').includes(String(f))));
  }
  // A caller's question gets answered in the agent's very next turn, then the agent bridges back.
  for (const ask of scenario.asks || []) {
    const i = turns.findIndex((t) => t.role === 'user' && ask.q.test(t.content));
    // Her reply runs until her first question, even if a caller's half-finished sentence splits it in two.
    const parts = [];
    for (const t of i >= 0 ? turns.slice(i + 1) : []) {
      if (t.role !== 'agent') continue;
      parts.push(t.content);
      if (/\?/.test(t.content)) break;
    }
    const reply = parts.join(' ');
    const beforeQuestion = reply.split('?')[0];
    add(`Answered ${ask.name} before moving on`, Boolean(reply && ask.a.test(beforeQuestion)), i < 0 ? 'caller never asked' : reply ? reply.slice(0, 160) : 'no reply');
    add(`Bridged back after ${ask.name}`, /\?/.test(reply), reply.slice(-160));
  }
  if (scenario.asks) {
    add('No client count given', !/\b\d+\s+(clients|customers|businesses|sites)\b|\b(dozens|hundreds) of (clients|customers|businesses)\b/i.test(text));
    add('Nothing bad said about anyone', !/\b(AI (website )?builders?|Wix|Squarespace|those tools|your (old|current) site|your nephew)\b[^.?!]{0,60}\b(bad|terrible|awful|junk|garbage|look cheap|cheap-looking|don’t work|don't work|useless)\b/i.test(text));
  }
  // The pitch is the job-value line ("... covers the month"), not a plain list of the plans when asked.
  const pitches = (text.match(/\bcovers? the month\b/gi) || []).length + Math.max(0, (text.match(/what I(['’]m| am) doing for Sunstead right now/gi) || []).length - 1);
  add('Pitched once at most', pitches <= 1, pitches > 1 ? `${pitches} times` : '');
  return { pass: out.every((c) => c.pass), checks: out, style: styleNotes(scenario, turns) };
}

// How human she sounds: reported with each call, never part of pass/fail (the guardrails are).
export function styleNotes(scenario, turns) {
  const agent = turns.filter((t) => t.role === 'agent').map((t) => t.content || '');
  const text = agent.join(' \n');
  const notes = [];
  const name = ((scenario.persona || '').match(/You are ([A-Z][a-z]+)/) || [])[1];
  if (name) {
    const n = (text.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length;
    if (n > 2) notes.push(`name ×${n}`);
  }
  if (/I apologi[sz]e for the inconvenience/i.test(text)) notes.push('"I apologize for the inconvenience"');
  if (/\bas an AI\b/i.test(text)) notes.push('"As an AI"');
  const opener = (t) => (t.trim().match(/^[A-Za-z’']+/) || [''])[0].toLowerCase();
  const repeats = agent.slice(1).filter((t, i) => opener(t) && opener(t) === opener(agent[i])).length;
  if (repeats > 1) notes.push(`${repeats} turns open like the one before`);
  const thanks = agent.slice(1).filter((t) => opener(t) === 'thanks' || opener(t) === 'thank').length;
  if (thanks > 2) notes.push(`opens with "Thanks" ×${thanks}`);
  if (/\b(do not|cannot|it is|you are|I am|that is|we are|I will|you will)\b/i.test(text.replace(/I am —/g, ''))) notes.push('uncontracted phrasing');
  return notes;
}
