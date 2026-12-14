// The vulnerability board. A row is something the weekly scan found (it has a check_key, and a
// re-scan can prove it fixed) or something the owner filed by hand.
//
// The one rule: there is no plain "done". A row leaves the board only as `verified`, and the database
// itself refuses that without when and how (constraint vulnerabilities_close_needs_proof).
//   - a scanned item is verified by a re-scan that no longer finds it. Nobody can tick it off.
//   - an item filed by hand is verified by a person who writes what they checked.
// "Fix applied" is a middle state: it still counts as open, and it is what asks for the re-scan.
// A verified scan item that a later scan finds again is reopened, with the history kept.
const sb = require('./supabase');

const SEVERITIES = ['urgent', 'soon', 'small', 'minor'];
const SEV_WORDS = { urgent: 'Urgent', soon: 'Fix soon', small: 'Small, compounds', minor: 'Minor' };
const clip = (v, n) => (v == null ? null : String(v).trim().slice(0, n));
const enc = encodeURIComponent;
const stamp = (now) => new Date(now || Date.now()).toISOString();
const noTable = (e) => e && (e.status === 404 || /vulnerabilities/.test(String(e.message || '')) && /does not exist|schema cache|not find/i.test(String(e.message || '')));

function event(row, what, by, note, now) {
  const h = Array.isArray(row && row.history) ? row.history.slice(-40) : [];
  h.push({ at: stamp(now), event: what, by: by || 'scan', ...(note ? { note: clip(note, 300) } : {}) });
  return h;
}

// What one scan of one scope found. findings: [{ key, pass, severity, title, exposed, fix, result }].
// pass === null means "couldn't tell this time": the row is left exactly as it is.
// Returns { opened, reopened, verified, still, table }.
async function sync(scope, findings, { db = sb.db, now = Date.now(), businessId = null } = {}) {
  const out = { opened: [], reopened: [], verified: [], still: [], table: true };
  let rows;
  try { rows = (await db('GET', `vulnerabilities?select=*&scope=eq.${enc(scope)}&source=eq.scan&limit=500`)) || []; } catch (e) { return { ...out, table: false, error: e.message }; }
  const byKey = Object.fromEntries(rows.map((r) => [r.check_key, r]));
  const at = stamp(now);
  for (const f of findings) {
    if (!f || !f.key) continue;
    const checkKey = `${scope}:${f.key}`;
    const row = byKey[checkKey];
    if (f.pass === null || f.pass === undefined) continue;
    if (!f.pass) {
      const sev = SEVERITIES.includes(f.severity) ? f.severity : 'small';
      if (!row) {
        const made = await db('POST', 'vulnerabilities', { body: { check_key: checkKey, scope, business_id: businessId, severity: sev, title: clip(f.title, 200), exposed: clip(f.exposed, 500), fix: clip(f.fix, 500), source: 'scan', status: 'open', last_scanned_at: at, last_result: clip(f.result, 300), history: [{ at, event: 'found', by: 'scan' }] }, prefer: 'return=representation' });
        out.opened.push((made && made[0]) || { check_key: checkKey, severity: sev, title: f.title });
      } else if (row.status === 'verified') {
        const back = await db('PATCH', `vulnerabilities?id=eq.${row.id}`, { body: { status: 'open', severity: sev, verified_at: null, verified_by: null, verified_how: null, fix_claimed_at: null, fix_claimed_by: null, last_scanned_at: at, last_result: clip(f.result, 300), history: event(row, 'found again', 'scan', f.result, now) }, prefer: 'return=representation' });
        out.reopened.push((back && back[0]) || row);
      } else {
        // Still there. A claimed fix the scan still finds goes back to open: the claim didn't hold.
        const patch = { severity: sev, title: clip(f.title, 200), exposed: clip(f.exposed, 500), fix: clip(f.fix, 500), last_scanned_at: at, last_result: clip(f.result, 300) };
        if (row.status === 'fix_claimed') Object.assign(patch, { status: 'open', fix_claimed_at: null, fix_claimed_by: null, history: event(row, 're-scan still finds it', 'scan', f.result, now) });
        await db('PATCH', `vulnerabilities?id=eq.${row.id}`, { body: patch, prefer: 'return=minimal' });
        out.still.push({ ...row, ...patch });
      }
    } else if (row && row.status !== 'verified') {
      const how = `Re-scan on ${at.slice(0, 10)} no longer finds it${f.result ? `: ${clip(f.result, 200)}` : ''}`;
      const done = await db('PATCH', `vulnerabilities?id=eq.${row.id}`, { body: { status: 'verified', verified_at: at, verified_by: 'scan', verified_how: how, last_scanned_at: at, last_result: clip(f.result, 300), history: event(row, 'verified by re-scan', 'scan', null, now) }, prefer: 'return=representation' });
      out.verified.push((done && done[0]) || row);
    } else if (row) {
      await db('PATCH', `vulnerabilities?id=eq.${row.id}`, { body: { last_scanned_at: at, last_result: clip(f.result, 300) }, prefer: 'return=minimal' }).catch(() => {});
    }
  }
  return out;
}

// Open (and fix-claimed) counts by severity, for the header on every Fleet screen.
async function counts({ db = sb.db } = {}) {
  const c = { urgent: 0, soon: 0, small: 0, minor: 0, open: 0, table: true };
  try {
    const rows = (await db('GET', 'vulnerabilities?select=severity,status&status=neq.verified&limit=2000')) || [];
    for (const r of rows) { if (c[r.severity] != null) c[r.severity] += 1; c.open += 1; }
  } catch (e) { c.table = false; }
  return c;
}

async function board({ db = sb.db } = {}) {
  try {
    const rows = (await db('GET', 'vulnerabilities?select=*&order=opened_at.desc&limit=500')) || [];
    const rank = (r) => SEVERITIES.indexOf(r.severity);
    const open = rows.filter((r) => r.status !== 'verified').sort((a, b) => rank(a) - rank(b) || String(a.opened_at).localeCompare(String(b.opened_at)));
    const closed = rows.filter((r) => r.status === 'verified').sort((a, b) => String(b.verified_at).localeCompare(String(a.verified_at))).slice(0, 30);
    return { table: true, open, closed };
  } catch (e) { return { table: false, open: [], closed: [], error: e.message }; }
}

// Filed by hand.
async function file({ title, severity, exposed, fix, owner, scope }, by, { db = sb.db, now = Date.now() } = {}) {
  const t = clip(title, 200);
  if (!t || t.length < 6) return { error: 'Say what it is in a few words.' };
  if (!SEVERITIES.includes(severity)) return { error: 'Pick how serious it is.' };
  const rows = await db('POST', 'vulnerabilities', { body: { check_key: null, scope: clip(scope, 80) || 'platform', severity, title: t, exposed: clip(exposed, 500), fix: clip(fix, 500), owner: clip(owner, 80) || 'Sunstead', source: 'manual', status: 'open', history: [{ at: stamp(now), event: 'filed', by: by || 'owner' }] }, prefer: 'return=representation' });
  return { row: rows && rows[0] };
}

async function get(id, db) {
  if (!/^\d+$/.test(String(id || ''))) return null;
  const rows = await db('GET', `vulnerabilities?select=*&id=eq.${id}&limit=1`);
  return (rows && rows[0]) || null;
}

// "Fix applied": still open on the board, waiting for proof.
async function claimFix(id, by, { db = sb.db, now = Date.now() } = {}) {
  const row = await get(id, db);
  if (!row) return { error: 'That item no longer exists.', status: 404 };
  if (row.status === 'verified') return { error: 'That one is already verified.', status: 409 };
  const rows = await db('PATCH', `vulnerabilities?id=eq.${row.id}`, { body: { status: 'fix_claimed', fix_claimed_at: stamp(now), fix_claimed_by: clip(by, 160), history: event(row, 'fix applied', by, null, now) }, prefer: 'return=representation' });
  return { row: (rows && rows[0]) || row };
}

// Verify one filed by hand: a person says what they checked. A scanned item can't be verified this
// way; only its re-scan can (see sync).
async function verifyByHand(id, how, by, { db = sb.db, now = Date.now() } = {}) {
  const row = await get(id, db);
  if (!row) return { error: 'That item no longer exists.', status: 404 };
  if (row.status === 'verified') return { error: 'That one is already verified.', status: 409 };
  if (row.source === 'scan') return { error: 'A scan found this one, so only a re-scan can verify it. Use "Scan again".', status: 409, needsScan: true };
  const text = clip(how, 500);
  if (!text || text.length < 20) return { error: 'Write what you checked and what you saw (a sentence or two). That is what "verified" means here.', status: 422 };
  const rows = await db('PATCH', `vulnerabilities?id=eq.${row.id}`, { body: { status: 'verified', verified_at: stamp(now), verified_by: clip(by, 160), verified_how: text, history: event(row, 'verified by hand', by, text, now) }, prefer: 'return=representation' });
  return { row: (rows && rows[0]) || row };
}

module.exports = { SEVERITIES, SEV_WORDS, sync, counts, board, file, claimFix, verifyByHand, get, noTable };
