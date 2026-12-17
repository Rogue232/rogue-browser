// The one door for every email whose words come from the approved pack (netlify/lib/email-pack.js).
//
// It keeps three promises from the pack's build notes:
//   1. No field is ever sent blank or guessed. A text that can't be filled is HELD: stored with what
//      is missing, flagged in the owner's exception queue, and sent later (by the next run that has
//      the facts, or by the owner pressing "Send now").
//   2. One send per event. Every send claims a row in email_sends first; the pair (template,
//      event_key) is unique, so a webhook retry or two runs at once can't email a client twice.
//   3. Everything sent, held or failed is on record, and the daily digest counts it.
//
// Before supabase/migration-finish-dec13.sql has run there is no email_sends table. Emails that
// answer something a client just did still go out (unlogged); anything a schedule would send waits.
const sb = require('./supabase');
const mail = require('./email');
const pack = require('./email-pack');
const { audit } = require('./audit');

const STATION = 'EMAIL';
// What each text is called in the owner view and the digest.
const LABELS = {
  welcomeFree: 'Account ready', welcomePaid: 'Plan active (legacy)', requestConfirmation: 'Request received', statusChange: 'Request status',
  clientRequestReply: 'Reply on a request', clientNewMessage: 'New message', clientNewFiles: 'New files', addonActive: 'Portal add-on active',
  formLeadOwner: 'Lead alert', trialEnding: 'Free month ending (#20)', F1: 'Payment in: what we need (F1)', F2: 'Still need a few things (F2)',
  F3: 'Domain step (F3)', F3R: 'Domain step reminder (F3)', F4: 'Site is live (F4)', F5A: 'Cancelled, paid period running (F5-A)',
  F5B: 'Cancelled in the first 30 days (F5-B)', F5C: 'Cancelled, legacy promise (F5-C)', F5D: 'Cancelled before going live (F5-D)',
  F6: 'We fixed a problem (F6)', F7: 'Change preview waiting (F7)', F8: 'Domain renewal (F8)', F9: 'Annual renewal (F9)',
  digest: 'Daily digest', checkoutSignIn: 'Sign-in link', ownerCancelled: 'Cancellation note to the owner', F10: 'Onboarding stalled (F10)', F11: 'No leads in 60 days (F11)', F12: 'Cancellation reply (F12)',
  servicesPaused: 'Plan services paused (H1)', legalNotice: 'Terms change notice (H2)',
  B1: 'Build-only confirmed (B1)', B2: 'Build-only review (B2)', B3: 'Build-only delivered (B3)',
};
const label = (id) => LABELS[id] || id;

// The log table isn't there yet (migration not run), as opposed to any other database trouble.
const noTable = (e) => !!e && (e.status === 404 || e.code === 'PGRST205' || /email_sends/.test(String(e.message || '')) && /not exist|schema cache|find the table/i.test(String(e.message || '')));
const enc = encodeURIComponent;
const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
// Only what a later attempt needs to rebuild the text; never longer than a small row.
function keep(fields) {
  try {
    const s = JSON.stringify(fields || {});
    return s.length <= 12000 ? JSON.parse(s) : { note: 'fields too long to keep' };
  } catch { return {}; }
}

async function flagHeld(db, row, missing, why) {
  const what = why || `Missing: ${missing.join(', ')}`;
  await db('POST', 'risk_flags?on_conflict=kind,source_id', {
    body: {
      kind: 'other', source_id: `email:${row.template}:${row.event_key}`.slice(0, 200), business_id: row.business_id || null,
      title: `Email held: ${label(row.template)}`,
      detail: `${what}. It was not sent. Fill in what is missing on the client's page, then press Send now under Emails.`,
    },
    prefer: 'resolution=ignore-duplicates,return=minimal',
  }).catch(() => {});
}
async function closeFlag(db, row, by) {
  await db('PATCH', `risk_flags?kind=eq.other&source_id=eq.${enc(`email:${row.template}:${row.event_key}`.slice(0, 200))}&resolved_at=is.null`, {
    body: { resolved_at: new Date().toISOString(), resolved_by: by || 'email sent' }, prefer: 'return=minimal',
  }).catch(() => {});
}

// Holds a send. First time: stores the row and opens the flag. Again: refreshes what is missing.
// Returns { status: 'held', id, missing, first } or { status: 'duplicate' } when it already went.
async function hold(id, { to, fields, eventKey, businessId = null, missing = [], why = null, db = sb.db, scheduled = false } = {}) {
  const reason = clip(why || `missing: ${missing.join(', ')}`, 500);
  const row = { template: id, event_key: eventKey, business_id: businessId, to_email: to || null, status: 'held', reason, fields: keep(fields) };
  try {
    const made = await db('POST', 'email_sends', { body: row, prefer: 'return=representation' });
    const saved = (made && made[0]) || row;
    await flagHeld(db, saved, missing, why);
    await audit({ station: STATION, kind: 'email.held', outcome: 'held', item: `${id}:${eventKey}`, businessId, target: to || null, detail: `${label(id)} held (${reason})` });
    return { status: 'held', id: saved.id, missing, first: true };
  } catch (e) {
    if (e.status === 409) {
      const [cur] = (await db('GET', `email_sends?select=id,status&template=eq.${enc(id)}&event_key=eq.${enc(eventKey)}&limit=1`).catch(() => [])) || [];
      if (cur && ['sent', 'queued', 'sending', 'dismissed'].includes(cur.status)) return { status: 'duplicate', id: cur.id };
      if (cur) await db('PATCH', `email_sends?id=eq.${cur.id}&status=in.(held,failed)`, { body: { status: 'held', reason, fields: keep(fields), to_email: to || null }, prefer: 'return=minimal' }).catch(() => {});
      return { status: 'held', id: cur && cur.id, missing, first: false };
    }
    // No log to hold it in: say so loudly rather than send a text with a blank in it.
    console.error('email held without a log', id, eventKey, reason, e.message);
    if (!scheduled) await audit({ station: STATION, kind: 'email.held', outcome: 'held', item: `${id}:${eventKey}`, businessId, target: to || null, detail: `${label(id)} held (${reason}); the email log could not be written: ${e.message}` });
    return { status: 'held', missing, first: false, unlogged: true };
  }
}

// Claims the send. Returns { row } when this caller may send, { duplicate } when it already went (or
// is going), { unlogged: true } when there is no log table and the caller may send without one.
async function claim(id, { to, subject, fields, eventKey, businessId, db, scheduled }) {
  const row = { template: id, event_key: eventKey, business_id: businessId, to_email: to, subject: clip(subject, 300), status: 'sending', reason: null, fields: keep(fields), claimed_at: new Date().toISOString() };
  try {
    const made = await db('POST', 'email_sends', { body: row, prefer: 'return=representation' });
    return { row: (made && made[0]) || row };
  } catch (e) {
    if (e.status === 409) {
      // A held or failed attempt may be tried again; whoever flips it to "sending" first sends it.
      const again = await db('PATCH', `email_sends?template=eq.${enc(id)}&event_key=eq.${enc(eventKey)}&status=in.(held,failed)`, {
        body: { status: 'sending', reason: null, to_email: to, subject: clip(subject, 300), fields: keep(fields), claimed_at: new Date().toISOString() }, prefer: 'return=representation',
      }).catch(() => null);
      if (again && again[0]) return { row: again[0] };
      return { duplicate: true };
    }
    if (scheduled) return { skipped: noTable(e) ? 'migration-finish-dec13.sql has not been run' : `the email log could not be read: ${e.message}` };
    return { unlogged: true };
  }
}

// send('F4', { to, fields, eventKey, businessId }) → { status }.
//   sent       delivered to the mail service
//   queued     Fleet Pause is on: it is in the outbox and goes out, in order, on resume
//   held       a field was missing; nothing was sent
//   duplicate  this event's email already went (or is going)
//   failed     the mail service refused it; the next attempt may try again
//   skipped    a scheduled send before the log table exists
// extra: lines added just above the footer (the Autopilot links on a lead alert, nothing else).
// Never throws.
async function send(id, { to, fields = {}, eventKey, businessId = null, replyTo, from, scheduled = false, db = sb.db, sendEmail = mail.sendEmail, extra = '' } = {}) {
  eventKey = clip(eventKey || `once:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`, 180);
  const r = pack.render(id, fields);
  if (!r.ok) return hold(id, { to, fields, eventKey, businessId, missing: r.missing, db, scheduled });
  if (!to || !ADDRESS.test(String(to))) return hold(id, { to: null, fields, eventKey, businessId, missing: ['email address'], db, scheduled });
  const footer = id === 'formLeadOwner' ? pack.ALERT_FOOTER : pack.FOOTER;
  const body = extra ? r.text.replace(`\n\n${footer}`, `${extra}\n\n${footer}`) : r.text;
  return deliver(id, { to, subject: r.subject, text: body, fields, eventKey, businessId, replyTo, from, scheduled, db, sendEmail });
}

// A message that is not a pack text (the owner's digest, an urgent note to the owner) but still must
// go once per event and be on record.
async function raw(id, { to, subject, text, eventKey, businessId = null, replyTo, from, scheduled = false, db = sb.db, sendEmail = mail.sendEmail } = {}) {
  eventKey = clip(eventKey || `once:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`, 180);
  return deliver(id, { to, subject, text, fields: {}, eventKey, businessId, replyTo, from, scheduled, db, sendEmail });
}

async function deliver(id, { to, subject, text, fields, eventKey, businessId, replyTo, from, scheduled, db, sendEmail }) {
  const c = await claim(id, { to, subject, fields, eventKey, businessId, db, scheduled });
  if (c.duplicate) return { status: 'duplicate' };
  if (c.skipped) return { status: 'skipped', reason: c.skipped };
  const rowId = c.row && c.row.id;
  const done = async (patch) => { if (rowId) await db('PATCH', `email_sends?id=eq.${rowId}`, { body: patch, prefer: 'return=minimal' }).catch((e) => console.error('email log', id, e.message)); };
  try {
    const res = await sendEmail({ to, subject, text, ...(replyTo ? { replyTo } : {}), ...(from ? { from } : {}) });
    const queued = !!(res && res.held);
    // Once it has gone, the words that filled it are no longer kept: the subject is the record.
    await done({ status: queued ? 'queued' : 'sent', sent_at: new Date().toISOString(), reason: queued ? 'Fleet Pause: in the outbox until sends resume' : null, fields: {} });
    if (c.row) await closeFlag(db, c.row);
    // The activity river: one line per email that left for a client (the owner's own digest isn't news).
    if (id !== 'digest') await audit({ station: STATION, kind: 'email.sent', outcome: queued ? 'held' : 'done', item: `${id}:${eventKey}`, businessId, target: to || null, detail: `${label(id)}${queued ? ' held by Fleet Pause; it goes when sends resume' : ' sent'}: ${clip(subject, 160)}` });
    return { status: queued ? 'queued' : 'sent', id: rowId, subject, unlogged: !!c.unlogged };
  } catch (e) {
    console.error('email send', id, e.message);
    await done({ status: 'failed', reason: clip(e.message, 500) });
    return { status: 'failed', id: rowId, error: e.message };
  }
}

// The owner's "Dismiss" on a held email: it will not be sent or retried.
async function dismiss(rowId, by, { db = sb.db } = {}) {
  const rows = await db('PATCH', `email_sends?id=eq.${enc(rowId)}&status=in.(held,failed)`, { body: { status: 'dismissed', reason: clip(`Dismissed by ${by}`, 500) }, prefer: 'return=representation' });
  const row = rows && rows[0];
  if (row) await closeFlag(db, row, by);
  return row || null;
}

// A "sending" row that never finished (the function was cut off mid-send) may or may not have gone.
// It is marked failed and flagged so a person decides; it is never re-sent by itself.
async function sweepStuck({ db = sb.db, now = Date.now(), minutes = 20 } = {}) {
  const before = new Date(now - minutes * 60000).toISOString();
  const rows = (await db('PATCH', `email_sends?status=eq.sending&claimed_at=lt.${enc(before)}`, { body: { status: 'failed', reason: 'Cut off mid-send: it may or may not have gone. Check before sending again.' }, prefer: 'return=representation' }).catch(() => [])) || [];
  for (const row of rows) await flagHeld(db, row, [], 'The send was cut off part way, so it may or may not have reached the client');
  return rows.length;
}

module.exports = { send, raw, hold, dismiss, sweepStuck, label, LABELS, noTable };
