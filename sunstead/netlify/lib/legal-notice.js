// The material-change notice (owner, Dec 17, 2026; Terms section "Changes to these terms": "We email you
// 30 days before any material change").
//
//   state()   who is an active client, who has been sent the notice for the current version, who is waiting
//   draft()   the exact email each waiting client would get (pack H2, legalNotice). Sends nothing.
//   send()    sends it once per client through the mailer and writes one legal_notices row per send.
//             The row's date starts that client's 30 days (netlify/lib/legal.js, acceptance()).
//
// Nothing here runs by itself: the owner reads the draft in Owner view -> Security -> "Terms change
// notice" and presses Send, which restates how many clients get it and waits for a second press.
// A complimentary account gets the same notice with a sentence saying nothing is billed to it.
const sb = require('./supabase');
const pack = require('./email-pack');
const mailer = require('./mailer');
const { LEGAL, PREVIOUS, noticeKey } = require('./legal');

const DAY = 86400000;
const enc = encodeURIComponent;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const noTable = (e) => !!e && (e.status === 404 || /legal_notices/.test(String(e.message || '')));

// Active clients: an account with a running plan, complimentary ones included. Never an admin.
async function clients({ db = sb.db } = {}) {
  const rows = (await db('GET', 'profiles?select=id,email,business_name,owner_first_name,account_type,plan,plan_status&plan_status=eq.active&is_admin=eq.false&limit=5000')) || [];
  return rows.filter((p) => p.plan && p.email);
}

async function state({ db = sb.db, now = Date.now() } = {}) {
  const key = noticeKey();
  const version = key.split(':')[1];
  let rows;
  try { rows = (await db('GET', `legal_notices?select=client_id,email,sent_at,effective_on,sent_by&notice=eq.${enc(key)}&order=sent_at.asc&limit=5000`)) || []; }
  catch (e) { if (noTable(e)) return { available: false, key, version, sent: [], waiting: [], sentAt: {}, effectiveIfSentToday: isoDay(now + 30 * DAY) }; throw e; }
  const list = await clients({ db });
  const sentAt = Object.fromEntries(rows.map((r) => [r.client_id, r.sent_at]));
  const name = new Map(list.map((p) => [p.id, p.business_name || p.email]));
  return {
    available: true, key, version, sentAt,
    sent: rows.map((r) => ({ id: r.client_id, business: name.get(r.client_id) || r.email, email: r.email, sent_at: r.sent_at, effective_on: r.effective_on, by: r.sent_by })),
    waiting: list.filter((p) => !sentAt[p.id]).map((p) => ({ id: p.id, business: p.business_name || p.email, email: p.email, comp: p.account_type === 'comp', first: p.owner_first_name || '' })),
    effectiveIfSentToday: isoDay(now + 30 * DAY),
  };
}

const fieldsFor = (p, now) => ({ first: p.first != null ? p.first : p.owner_first_name, effective_date: pack.day(new Date(now + 30 * DAY).toISOString()), comp_line: pack.compLine(p.comp ? 'comp' : p.account_type), previous_version: PREVIOUS });

// What would go out, word for word, to each client still waiting. Nothing is sent or stored.
async function draft({ db = sb.db, now = Date.now() } = {}) {
  const s = await state({ db, now });
  const emails = s.waiting.map((p) => {
    const r = pack.render('legalNotice', fieldsFor(p, now));
    return { id: p.id, business: p.business, to: p.email, comp: p.comp, ok: r.ok, missing: r.missing || [], subject: r.subject || null, text: r.text || null };
  });
  return { ...s, emails };
}

// Sends to everyone still waiting. Returns { sent, held, failed, skipped }.
async function send({ db = sb.db, now = Date.now(), by, send: mail = mailer.send, sendEmail } = {}) {
  const s = await state({ db, now });
  if (!s.available) return { error: 'migration', sent: 0, held: 0, failed: 0 };
  const out = { sent: 0, held: 0, failed: 0, to: [] };
  for (const p of s.waiting) {
    const r = await mail('legalNotice', { to: p.email, fields: fieldsFor(p, now), eventKey: `notice:${s.key}:${p.id}`, businessId: p.id, db, ...(sendEmail ? { sendEmail } : {}) }).catch((e) => ({ status: 'failed', error: e.message }));
    if (r.status === 'sent' || r.status === 'queued') {
      // 'queued' is Fleet Pause holding it in the outbox: the 30 days still start today, which only gives the client longer.
      await db('POST', 'legal_notices?on_conflict=notice,client_id', { body: { client_id: p.id, email: p.email, notice: s.key, documents: 'terms,privacy,cancellation', effective_on: isoDay(now + 30 * DAY), template: 'legalNotice', sent_by: by || 'owner', sent_at: new Date(now).toISOString() }, prefer: 'resolution=ignore-duplicates,return=minimal' });
      out.sent += 1; out.to.push(p.email);
    } else if (r.status === 'held') out.held += 1;
    else if (r.status !== 'duplicate') out.failed += 1;
  }
  return out;
}

module.exports = { state, draft, send, clients, LEGAL };
