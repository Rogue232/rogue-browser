// Owner-only: move a request through Submitted → In progress → Preview ready → Approved → Done,
// and set or change its preview link. Each status change is recorded on the request's thread
// (that is what the client's timeline shows) and emails the client.
// When an hours update is marked Done, the new hours become the hours on file for the business.
const sb = require('../lib/supabase');
const { canMoveStatus, STATUSES, validatePreviewUrl } = require('../lib/validate');
const { sendEmail, templates } = require('../lib/email');
const mailer = require('../lib/mailer');
const { logActivity } = require('../lib/activity');
const { audit } = require('../lib/audit');
const { json, bearer, parseBody } = require('../lib/http');

// The words the client sees (portal/lib/plan-core.js STATUS_WORDS).
const WORDS = { submitted: 'Received', in_progress: 'In progress', preview_ready: 'Preview ready', approved: 'Approved', done: 'Live' };

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const admin = await sb.getProfile(user.id);
  if (!admin || !admin.is_admin || !(await require('../lib/mfa').adminSessionOk(user))) return json(403, { error: 'Not allowed.' });

  const body = parseBody(event) || {};
  const wantsStatus = body.status !== undefined;
  const wantsPreview = body.preview_url !== undefined;
  if (!body.id || (!wantsStatus && !wantsPreview)) return json(422, { error: 'Pick a valid status.' });
  if (wantsStatus && !STATUSES.includes(body.status)) return json(422, { error: 'Pick a valid status.' });

  let previewUrl;
  if (wantsPreview) {
    const check = validatePreviewUrl(body.preview_url);
    if (!check.ok) return json(422, { error: check.error, fields: { preview_url: check.error } });
    previewUrl = check.clean;
  }

  const rows = await sb.db('GET', `requests?select=*&id=eq.${encodeURIComponent(body.id)}`);
  const req = rows && rows[0];
  if (!req) return json(404, { error: 'That request no longer exists.' });

  const moving = wantsStatus && canMoveStatus(req.status, body.status);
  const linkChanged = wantsPreview && previewUrl !== req.preview_url;
  if (!moving && !linkChanged) return json(200, { id: req.id, status: req.status, preview_url: req.preview_url, unchanged: true });
  if (moving && body.status === 'preview_ready' && !(previewUrl || req.preview_url)) {
    return json(422, { error: 'Add the preview link first, so the client has something to look at.', fields: { preview_url: 'Add the preview link.' } });
  }

  const from = req.status;
  const now = new Date().toISOString();
  const patch = { updated_at: now };
  if (linkChanged) patch.preview_url = previewUrl;
  if (moving) {
    patch.status = body.status;
    if (body.status === 'approved') patch.approved_at = now;
  }
  const [updated] = await sb.db('PATCH', `requests?id=eq.${encodeURIComponent(req.id)}`, { body: patch, prefer: 'return=representation' });

  if (moving) {
    await sb.db('POST', 'request_messages', {
      body: { request_id: req.id, business_id: req.account_id, author_id: user.id, author_name: 'Sunstead', from_sunstead: true, kind: 'status', body: '', meta: { from, to: body.status } },
    });
    await logActivity(req.account_id, 'request_status', `${req.title} — ${WORDS[body.status] || body.status}`, req.id);

    if (body.status === 'done' && req.type === 'hours_update' && req.details && req.details.regular) {
      await sb.db('POST', 'business_settings', {
        body: { business_id: req.account_id, hours: { regular: req.details.regular, holidays: req.details.holidays || [] }, hours_updated_at: now, updated_at: now },
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
    }

    const client = await sb.getProfile(req.account_id);
    if (client) {
      // The approved status email (pack #4): one per move, keyed by the request, the status and the moment.
      await mailer.send('statusChange', { to: client.email, fields: { first: client.owner_first_name, title: req.title, status: body.status, id: req.id }, eventKey: `status:${req.id}:${body.status}:${now}`, businessId: client.id });
    }
  }
  await audit({ station: 'admin', kind: moving ? 'request.status' : 'request.preview_link', item: req.id, businessId: req.account_id, actor: admin.email, outcome: 'done',
    payload: patch, detail: moving ? `${WORDS[from] || from} -> ${WORDS[body.status] || body.status}` : 'preview link set' });
  return json(200, { id: updated.id, status: updated.status, preview_url: updated.preview_url });
};
