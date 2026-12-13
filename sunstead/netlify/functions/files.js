// The Files library index. The files themselves are uploaded straight to the private request-files
// bucket from the browser (storage policies decide who may upload where); this records them.
//   register — client files just uploaded to their own folder (<their id>/…). Needs an active plan,
//              the same rule the storage upload policy applies.
//   deliver  — Sunstead (admin) files uploaded to a client's folder (<client id>/sunstead/…).
//              Emails the client.
const sb = require('../lib/supabase');
const { canSubmit } = require('../lib/validate');
const { logActivity } = require('../lib/activity');
const { sendEmail, templates } = require('../lib/email');
const mailer = require('../lib/mailer');
const { folderFor } = require('../../portal/lib/request-core.js');
const { json, bearer, parseBody } = require('../lib/http');
const abuse = require('../lib/abuse');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ITEMS = 10;
const MAX_BYTES = 8 * 1024 * 1024; // the bucket's limit

// Checks one uploaded file. prefix is the folder it must be inside.
function cleanItem(item, prefix) {
  if (!item || typeof item !== 'object') return null;
  const path = typeof item.path === 'string' ? item.path : '';
  if (!path.startsWith(prefix) || path.includes('..') || path.length > 400 || path.endsWith('/')) return null;
  const name = String(item.name || path.split('/').pop()).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200) || 'file';
  const size = Number.isInteger(item.size) && item.size >= 0 && item.size <= MAX_BYTES ? item.size : null;
  const mime = typeof item.mime === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(item.mime) ? item.mime.slice(0, 100) : null;
  const note = typeof item.note === 'string' && item.note.trim() ? item.note.trim().slice(0, 300) : null;
  return { path, name, size_bytes: size, mime, note };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const body = parseBody(event);
  if (body === null) return json(400, { error: 'Something went wrong. Please try again.' });
  if (!['register', 'deliver'].includes(body.action)) return json(422, { error: 'Unknown action.' });
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return json(422, { error: 'Add a file first.' });
  if (items.length > MAX_ITEMS) return json(422, { error: `Up to ${MAX_ITEMS} files at a time.` });

  try {
    const me = await sb.getProfile(user.id);
    if (!me) return json(404, { error: 'We couldn\'t find your account.' });

    if (body.action === 'register' && !me.is_admin) {
      const stop = await abuse.gate(event, 'client.files', { account: me.id }, { db: sb.db, failOpen: true, actor: user.id });
      if (stop) return json(stop.statusCode, { error: JSON.parse(stop.body).message });
    }
    let businessId, prefix, rows;
    if (body.action === 'deliver') {
      if (!me.is_admin || !(await require('../lib/mfa').adminSessionOk(user))) return json(403, { error: 'Not allowed.' });
      if (!UUID.test(String(body.business_id || ''))) return json(422, { error: 'Pick a client first.' });
      businessId = body.business_id;
      prefix = `${businessId}/sunstead/`;
    } else {
      if (!canSubmit(me)) return json(403, { error: 'Adding files needs an active plan.', code: 'plan_required' });
      businessId = user.id;
      prefix = `${user.id}/`;
    }
    const clean = items.map((i) => cleanItem(i, prefix));
    if (clean.some((c) => !c)) return json(422, { error: 'One of the files didn\'t upload correctly. Please add it again.' });

    rows = clean.map((c) => Object.assign(c, {
      business_id: businessId,
      folder: body.action === 'deliver' ? 'deliverables' : folderFor(c.name, c.mime),
      uploaded_by: user.id,
      from_sunstead: body.action === 'deliver',
    }));
    const saved = await sb.db('POST', 'client_files', { body: rows, prefer: 'resolution=ignore-duplicates,return=representation' });

    if (body.action === 'deliver') {
      const names = rows.map((r) => r.name);
      await logActivity(businessId, 'file_shared', names.length === 1 ? `New file: ${names[0]}` : `${names.length} new files from Sunstead`, null);
      const client = await sb.getProfile(businessId);
      if (client) await mailer.send('clientNewFiles', { to: client.email, fields: { first: client.owner_first_name, names }, eventKey: `files:${businessId}:${Date.now()}`, businessId });
    }
    return json(200, { files: saved || [] });
  } catch (e) {
    console.error('files', e.message);
    return json(502, { error: 'Those files didn\'t save. Please try again in a moment.' });
  }
};
