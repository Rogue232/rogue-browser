// The conversation on one request, and the client's answer to a preview.
//   post   — a comment from the client (owner or staff) or from Sunstead (admin). Emails the other side.
//   approve — client approves a preview: Preview ready → Approved. Emails Sunstead.
//   tweaks  — client asks for changes to a preview: Preview ready → In progress, with what to change.
// Reads happen in the browser through Row Level Security; every write goes through here.
const sb = require('../lib/supabase');
const { validateMessage } = require('../lib/validate');
const { resolveBusiness } = require('../lib/access');
const { logActivity } = require('../lib/activity');
const { sendEmail, templates, OWNER } = require('../lib/email');
const { quote } = require('../lib/email');
const mailer = require('../lib/mailer');
const triggers = require('../lib/email-triggers');
const { audit } = require('../lib/audit');
const { json, bearer, parseBody } = require('../lib/http');
const abuse = require('../lib/abuse');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function authorName(access) {
  if (access.role === 'admin') return 'Sunstead';
  const p = access.profile;
  return String(p.owner_first_name || p.business_name || p.email || 'Client').slice(0, 80);
}

async function addEntry(req, access, kind, body, meta) {
  const [row] = await sb.db('POST', 'request_messages', {
    body: {
      request_id: req.id,
      business_id: req.account_id,
      author_id: access.user.id,
      author_name: authorName(access),
      from_sunstead: access.role === 'admin',
      kind,
      body: body || '',
      meta: meta || {},
    },
    prefer: 'return=representation',
  });
  return row;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });

  const body = parseBody(event);
  if (body === null) return json(400, { error: 'Something went wrong with the form. Please try again.' });
  if (!UUID.test(String(body.request_id || ''))) return json(422, { error: 'Pick a request first.' });
  if (!['post', 'approve', 'tweaks'].includes(body.action)) return json(422, { error: 'Unknown action.' });

  try {
    const rows = await sb.db('GET', `requests?select=*&id=eq.${encodeURIComponent(body.request_id)}`);
    const req = rows && rows[0];
    if (!req) return json(404, { error: 'That request no longer exists.' });
    const access = await resolveBusiness(user, req.account_id);
    if (!access) return json(404, { error: 'That request no longer exists.' });
    const business = access.role === 'owner' ? access.profile : await sb.getProfile(req.account_id);
    const fromSunstead = access.role === 'admin';
    if (!fromSunstead) {
      const stop = await abuse.gate(event, 'client.reply', { account: req.account_id }, { db: sb.db, failOpen: true, actor: user.id });
      if (stop) return json(stop.statusCode, { error: JSON.parse(stop.body).message });
    }

    if (body.action === 'post') {
      const msg = validateMessage(body.body);
      if (!msg.ok) return json(422, { error: msg.error, fields: { body: msg.error } });
      const entry = await addEntry(req, access, 'comment', msg.clean);
      await sb.db('PATCH', `requests?id=eq.${encodeURIComponent(req.id)}`, { body: { updated_at: new Date().toISOString() } });
      if (fromSunstead) {
        await logActivity(req.account_id, 'comment', `Sunstead replied: ${req.title}`, req.id);
        if (business) {
          await mailer.send('clientRequestReply', { to: business.email, fields: { first: business.owner_first_name, title: req.title, quoted_reply_text: quote(msg.clean), id: req.id }, eventKey: `reply:${(entry && entry.id) || Date.now()}`, businessId: business.id });
        }
      } else {
        await sendEmail({ to: OWNER, ...templates.ownerRequestComment((business && business.business_name) || 'A client', access.profile.email, req.title, msg.clean, req.id) })
          .catch((e) => console.error('comment email', e.message));
        // A client writing about cancelling or a refund: the owner hears at once and nothing replies.
        await triggers.cancelMention(business || access.profile, msg.clean, `f12:req:${(entry && entry.id) || Date.now()}`).catch(() => {});
      }
      return json(200, { entry });
    }

    // approve / tweaks: the client's answer to a preview.
    if (fromSunstead) return json(403, { error: 'Only the client can approve or ask for tweaks. Use the status buttons instead.' });
    if (req.status !== 'preview_ready') return json(409, { error: 'This request isn\'t waiting for your approval any more. Refresh to see where it is.', status: req.status });

    let note = '';
    if (body.action === 'tweaks') {
      const msg = validateMessage(body.body);
      if (!msg.ok) return json(422, { error: 'Tell us what to change so we can get it right.', fields: { body: 'Tell us what to change so we can get it right.' } });
      note = msg.clean;
    } else if (typeof body.body === 'string' && body.body.trim()) {
      const msg = validateMessage(body.body);
      if (!msg.ok) return json(422, { error: msg.error, fields: { body: msg.error } });
      note = msg.clean;
    }

    const now = new Date().toISOString();
    const to = body.action === 'approve' ? 'approved' : 'in_progress';
    const patch = { status: to, updated_at: now };
    if (to === 'approved') patch.approved_at = now;
    // Only moves if it is still waiting for approval (a second click or another tab can't move it twice).
    const updated = await sb.db('PATCH', `requests?id=eq.${encodeURIComponent(req.id)}&status=eq.preview_ready`, { body: patch, prefer: 'return=representation' });
    if (!updated || !updated.length) return json(409, { error: 'This request isn\'t waiting for your approval any more. Refresh to see where it is.' });

    await addEntry(req, access, body.action === 'approve' ? 'approve' : 'tweaks', note, {});
    await addEntry(req, access, 'status', '', { from: 'preview_ready', to });
    const bizName = (business && business.business_name) || 'A client';
    if (note) await triggers.cancelMention(business || access.profile, note, `f12:req:${req.id}:${now}`).catch(() => {});
    if (to === 'approved') {
      await logActivity(req.account_id, 'request_approved', `You approved: ${req.title}`, req.id);
      await sendEmail({ to: OWNER, ...templates.ownerPreviewApproved(bizName, access.profile.email, req.title, note, req.id) }).catch((e) => console.error('approve email', e.message));
    } else {
      await logActivity(req.account_id, 'request_status', `${req.title} — changes requested`, req.id);
      await sendEmail({ to: OWNER, ...templates.ownerPreviewTweaks(bizName, access.profile.email, req.title, note, req.id) }).catch((e) => console.error('tweaks email', e.message));
      // D5.8: a request that needed changes after two previews has failed two rounds. Nick decides the
      // next step (ORCHESTRA X7): it opens in the admin exception queue, once per request.
      const rounds = await sb.db('GET', `request_messages?select=id&request_id=eq.${encodeURIComponent(req.id)}&kind=eq.tweaks&limit=20`).catch(() => []);
      if (rounds && rounds.length >= 2) {
        await sb.db('POST', 'risk_flags?on_conflict=kind,source_id', {
          body: { kind: 'request_two_rounds', source_id: req.id, business_id: req.account_id, title: `${bizName}: "${req.title}" needed changes after ${rounds.length} previews`, detail: note.slice(0, 500) },
          prefer: 'resolution=ignore-duplicates,return=minimal',
        }).catch(() => {});
      }
    }
    await audit({ station: 'D5.8', kind: `request.${body.action}`, item: req.id, businessId: req.account_id, actor: access.profile.email, outcome: 'done', detail: to === 'approved' ? 'client approved the preview' : 'client asked for changes' });
    return json(200, { id: req.id, status: to });
  } catch (e) {
    console.error('request-thread', e.message);
    return json(502, { error: 'That didn\'t go through. Please try again in a moment.' });
  }
};
