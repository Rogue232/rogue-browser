// A client's data, out and gone.
//   exportCsv   every form lead and every Front Desk call for one business, in one CSV with a type
//               column (they're never added together, so each row says which it is). Spam and test
//               submissions are included and labelled: it's the client's data, all of it.
//   deleteBusiness  what account deletion removes on its due date (privacy-run): uploaded files, leads,
//               calls, Autopilot rows, form routes, then the sign-in account itself, which takes the
//               profile and everything that hangs off it (requests, messages, files index, settings...).
//               Kept: payments (billing and tax records, 7 years), consent records, the deletion request
//               and the audit log (its business link is cleared by the foreign key).
const sb = require('./supabase');
const gotrue = require('./gotrue');

const enc = encodeURIComponent;

// A cell that starts with = + - @ (or a tab/CR) would run as a formula in a spreadsheet: prefix it.
function cell(v) {
  if (v == null) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const line = (arr) => arr.map(cell).join(',');

const HEADER = ['type', 'received_at', 'name', 'phone', 'email', 'service_or_tag', 'message_or_summary', 'page_or_duration', 'status', 'source', 'transcript'];

function leadRow(l) {
  return ['form lead', l.received_at, l.contact_name, l.phone, l.email, l.service, l.message, l.source_page, l.classification, l.source || 'form', ''];
}
function callRow(c) {
  const secs = Number.isFinite(c.duration_s) ? `${Math.floor(c.duration_s / 60)}m ${c.duration_s % 60}s` : '';
  return ['phone call', c.started_at || c.created_at, c.caller_name, c.callback_number || c.caller_number, c.caller_email, c.tag, c.summary, secs, c.is_lead ? 'phone lead' : (c.tag || ''), 'phone', c.transcript || (c.media_purged_at ? '(deleted after 90 days)' : '')];
}

async function exportCsv(businessId, { db = sb.db } = {}) {
  const [leads, calls] = await Promise.all([
    db('GET', `leads?select=received_at,contact_name,phone,email,service,message,source_page,classification,source&business_id=eq.${enc(businessId)}&order=received_at.desc&limit=10000`),
    db('GET', `calls?select=created_at,started_at,caller_name,caller_number,callback_number,caller_email,tag,is_lead,summary,duration_s,transcript,media_purged_at&business_id=eq.${enc(businessId)}&order=started_at.desc&limit=10000`).catch(() => []),
  ]);
  const rows = [].concat((leads || []).map(leadRow), (calls || []).map(callRow))
    .sort((a, b) => String(b[1] || '').localeCompare(String(a[1] || '')));
  // A byte-order mark so Excel opens it as UTF-8.
  return { csv: '﻿' + [line(HEADER)].concat(rows.map(line)).join('\r\n') + '\r\n', leads: (leads || []).length, calls: (calls || []).length };
}

// Storage: the business's folder in the private request-files bucket.
async function deleteFiles(businessId, { fetchImpl = fetch } = {}) {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  let removed = 0;
  // Folders nest one level (<id>/<file>, <id>/sunstead/<file>): walk them.
  const queue = [`${businessId}/`];
  const paths = [];
  while (queue.length) {
    const prefix = queue.shift();
    const res = await fetchImpl(`${url}/storage/v1/object/list/request-files`, { method: 'POST', headers, body: JSON.stringify({ prefix, limit: 1000, offset: 0 }) });
    if (!res.ok) throw new Error(`storage list failed (${res.status})`);
    for (const item of await res.json()) {
      if (item.id == null) queue.push(`${prefix}${item.name}/`);
      else paths.push(`${prefix}${item.name}`);
    }
  }
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    const res = await fetchImpl(`${url}/storage/v1/object/request-files`, { method: 'DELETE', headers, body: JSON.stringify({ prefixes: batch }) });
    if (!res.ok) throw new Error(`storage delete failed (${res.status})`);
    removed += batch.length;
  }
  return removed;
}

function missingTable(e) {
  const text = String((e && (e.message || e.body || '')) || '') + ' ' + JSON.stringify((e && e.data) || '');
  return e && (e.status === 404 || /PGRST205|42P01|does not exist|Could not find the table/i.test(text));
}

async function deleteBusiness(businessId, { db = sb.db, G = gotrue, fetchImpl } = {}) {
  const profile = (await db('GET', `profiles?select=id,email,is_admin&id=eq.${enc(businessId)}&limit=1`) || [])[0];
  if (profile && profile.is_admin) throw new Error('refusing to delete an admin account');
  const out = { files: 0 };
  out.files = await deleteFiles(businessId, { fetchImpl });
  const routes = await db('GET', `form_routes?select=form_name&business_id=eq.${enc(businessId)}`).catch(() => []);
  const leadKeys = await db('GET', `leads?select=business_key&business_id=eq.${enc(businessId)}&business_key=not.is.null`).catch(() => []);
  const keys = [...new Set([].concat((routes || []).map((r) => r.form_name), (leadKeys || []).map((r) => r.business_key)).filter(Boolean))];
  for (const t of ['autopilot_events', 'autopilot_sends', 'autopilot_leads']) {
    // A database without the Autopilot migration has no such table: nothing to delete there.
    if (keys.length) await db('DELETE', `${t}?business_key=in.(${keys.map(enc).join(',')})`).catch((e) => { if (!missingTable(e)) throw e; });
  }
  await db('DELETE', `leads?business_id=eq.${enc(businessId)}`);
  await db('DELETE', `calls?business_id=eq.${enc(businessId)}`);
  await db('DELETE', `form_routes?business_id=eq.${enc(businessId)}`);
  out.form_keys = keys.length;
  if (profile) {
    const r = await G.adminDeleteUser(businessId);
    if (r.error && r.status !== 404) throw new Error(`deleting the sign-in account failed: ${r.error}`);
  }
  out.account = !!profile;
  return out;
}

module.exports = { cell, HEADER, exportCsv, deleteFiles, deleteBusiness };
