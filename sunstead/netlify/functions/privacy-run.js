// Retention, daily (netlify.toml). What the Privacy Policy promises, done by the system:
//   1. sign-in records: attempts, pauses and AUTH audit rows older than 30 days (privacy_purge()).
//   2. call recordings and full transcripts after 90 days: Retell deletes the call (recording and
//      transcript), then the transcript is cleared on our copy. The call record (time, length, number,
//      name, summary, tag) stays with the account for the reports.
//   3. account deletions that are due (deletion_requests.delete_after has passed): files, leads, calls,
//      Autopilot rows, form routes, then the account (netlify/lib/account-data.js). The person gets a
//      confirmation email; the owner gets a note. A failure is marked and emailed to the owner, and the
//      next run tries again.
// Every step writes to the audit log. Nothing here sends anything to a client's customers.
const sb = require('../lib/supabase');
const retell = require('../lib/retell');
const { deleteBusiness } = require('../lib/account-data');
const { audit } = require('../lib/audit');
const { notify } = require('../lib/security-email');
const { sendEmail, OWNER } = require('../lib/email');
const { json } = require('../lib/http');

const DAY = 86400000;
const enc = encodeURIComponent;

async function purgeCalls(db, R, now) {
  const before = new Date(now - 90 * DAY).toISOString();
  const rows = await db('GET', `calls?select=id,retell_call_id,business_id&media_purged_at=is.null&started_at=lt.${enc(before)}&order=started_at.asc&limit=200`).catch((e) => { if (e.status === 404 || e.status === 400) return []; throw e; });
  let done = 0, failed = 0;
  for (const c of rows || []) {
    try {
      if (c.retell_call_id && R.configured()) await R.deleteCall(c.retell_call_id);
      else if (c.retell_call_id) throw new Error('RETELL_API_KEY is not set');
      await db('PATCH', `calls?id=eq.${enc(c.id)}`, { body: { transcript: null, media_purged_at: new Date(now).toISOString() }, prefer: 'return=minimal' });
      done += 1;
    } catch (e) {
      failed += 1;
      await audit({ station: 'PRIVACY', kind: 'call.media_purge', outcome: 'failed', businessId: c.business_id, item: c.id, detail: e.message });
    }
  }
  if (done) await audit({ station: 'PRIVACY', kind: 'call.media_purge', outcome: 'done', detail: `${done} call recordings and transcripts deleted (older than 90 days)` });
  return { done, failed };
}

async function runDeletions(db, now, deps) {
  const due = await db('GET', `deletion_requests?select=*&status=eq.scheduled&delete_after=lte.${enc(new Date(now).toISOString())}&order=delete_after.asc&limit=20`).catch((e) => { if (e.status === 404) return []; throw e; });
  const out = [];
  for (const r of due || []) {
    try {
      const res = await (deps.deleteBusiness || deleteBusiness)(r.business_id, { db });
      await db('PATCH', `deletion_requests?id=eq.${enc(r.id)}`, { body: { status: 'deleted', deleted_at: new Date(now).toISOString(), detail: `files ${res.files}, form keys ${res.form_keys}` }, prefer: 'return=minimal' });
      await audit({ station: 'PRIVACY', kind: 'deletion.done', outcome: 'done', target: r.email, item: r.id, detail: `account deleted as requested on ${String(r.requested_at).slice(0, 10)}; ${res.files} files` });
      await (deps.notify || notify)(r.email, 'deletionDone', { business: r.business_name });
      await sendEmail({ to: OWNER, subject: `Account deleted: ${r.business_name || r.email}`, text: `${r.business_name || 'A client'} (${r.email}) was deleted today, as they asked on ${String(r.requested_at).slice(0, 10)}. Billing records stay in Stripe and payments.` }).catch(() => null);
      out.push({ id: r.id, ok: true });
    } catch (e) {
      await db('PATCH', `deletion_requests?id=eq.${enc(r.id)}`, { body: { detail: `last try failed: ${String(e.message).slice(0, 200)}` }, prefer: 'return=minimal' }).catch(() => null);
      await audit({ station: 'PRIVACY', kind: 'deletion.done', outcome: 'failed', target: r.email, item: r.id, detail: e.message });
      await sendEmail({ to: OWNER, subject: `Account deletion failed: ${r.business_name || r.email}`, text: `The scheduled deletion of ${r.business_name || 'a client'} (${r.email}) failed: ${e.message}\n\nThe next daily run tries again.` }).catch(() => null);
      out.push({ id: r.id, ok: false });
    }
  }
  return out;
}

exports.handler = async (event, context, deps = {}) => {
  const db = deps.db || sb.db;
  const now = deps.now || Date.now();
  const result = {};
  try {
    result.purge = await db('POST', 'rpc/privacy_purge', { body: {} });
  } catch (e) {
    result.purge = { error: e.message };
    await audit({ station: 'PRIVACY', kind: 'privacy.purge', outcome: 'failed', detail: e.message });
  }
  result.calls = await purgeCalls(db, deps.retell || retell, now).catch((e) => ({ error: e.message }));
  result.deletions = await runDeletions(db, now, deps).catch((e) => ({ error: e.message }));
  return json(200, result);
};
