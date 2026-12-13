// General messages between a business and Sunstead (one conversation per business).
//   send — a message from the client (owner or staff) or from Sunstead (admin, with business_id).
//          Emails the other side, at most once per burst: no email if the sender already wrote
//          in the last 10 minutes.
//   read — marks the conversation read for the caller's side (clears the unread badge).
// Reads happen in the browser through Row Level Security; every write goes through here.
const sb = require('../lib/supabase');
const { validateMessage } = require('../lib/validate');
const { resolveBusiness } = require('../lib/access');
const { logActivity } = require('../lib/activity');
const { sendEmail, templates, OWNER } = require('../lib/email');
const { quote } = require('../lib/email');
const mailer = require('../lib/mailer');
const triggers = require('../lib/email-triggers');
const { shouldNotify } = require('../../portal/lib/request-core.js');
const { json, bearer, parseBody } = require('../lib/http');
const abuse = require('../lib/abuse');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BURST_MINUTES = 10;

async function ensureConversation(businessId) {
  await sb.db('POST', 'conversations', { body: { business_id: businessId }, prefer: 'resolution=ignore-duplicates,return=minimal' });
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const body = parseBody(event);
  if (body === null) return json(400, { error: 'Something went wrong with the form. Please try again.' });
  if (!['send', 'read'].includes(body.action)) return json(422, { error: 'Unknown action.' });
  if (body.business_id !== undefined && !UUID.test(String(body.business_id))) return json(422, { error: 'Pick a client first.' });

  try {
    const access = await resolveBusiness(user, body.business_id);
    if (!access) return json(404, { error: 'That conversation doesn\'t exist.' });
    if (access.profile.is_admin && body.business_id === undefined) return json(422, { error: 'Pick a client first.' });
    const fromSunstead = access.role === 'admin';
    const businessId = access.businessId;
    const now = new Date().toISOString();

    if (body.action === 'read') {
      await ensureConversation(businessId);
      await sb.db('PATCH', `conversations?business_id=eq.${encodeURIComponent(businessId)}`, {
        body: fromSunstead ? { sunstead_read_at: now } : { client_read_at: now },
      });
      return json(200, { ok: true });
    }

    if (!fromSunstead) {
      const stop = await abuse.gate(event, 'client.message', { account: businessId }, { db: sb.db, failOpen: true, actor: user.id });
      if (stop) return json(stop.statusCode, { error: JSON.parse(stop.body).message });
    }
    const msg = validateMessage(body.body);
    if (!msg.ok) return json(422, { error: msg.error, fields: { body: msg.error } });

    await ensureConversation(businessId);
    const prev = await sb.db('GET', `messages?select=created_at&business_id=eq.${encodeURIComponent(businessId)}&from_sunstead=eq.${fromSunstead}&order=created_at.desc&limit=1`);
    const p = access.profile;
    const [row] = await sb.db('POST', 'messages', {
      body: {
        business_id: businessId,
        author_id: user.id,
        author_name: fromSunstead ? 'Sunstead' : String(p.owner_first_name || p.business_name || p.email).slice(0, 80),
        from_sunstead: fromSunstead,
        body: msg.clean,
      },
      prefer: 'return=representation',
    });
    // Sending also means you've read everything up to now.
    await sb.db('PATCH', `conversations?business_id=eq.${encodeURIComponent(businessId)}`, {
      body: Object.assign({ last_message_at: row.created_at }, fromSunstead ? { sunstead_read_at: row.created_at } : { client_read_at: row.created_at }),
    });

    const notify = shouldNotify(prev && prev[0] && prev[0].created_at, row.created_at, BURST_MINUTES);
    if (notify) {
      const business = access.role === 'owner' ? p : await sb.getProfile(businessId);
      if (fromSunstead) {
        await logActivity(businessId, 'message', 'New message from Sunstead', null);
        if (business) await mailer.send('clientNewMessage', { to: business.email, fields: { first: business.owner_first_name, quoted_message_text: quote(msg.clean) }, eventKey: `msg:${row.id}`, businessId: business.id });
      } else {
        await sendEmail({ to: OWNER, ...templates.ownerNewMessage((business && business.business_name) || 'A client', p.email, msg.clean) }).catch((e) => console.error('message email', e.message));
      }
    }
    // A client writing about cancelling or a refund: the owner hears at once (even inside a burst of
    // messages) and nothing replies to the client.
    if (!fromSunstead) await triggers.cancelMention(p, msg.clean, `f12:msg:${row.id}`).catch(() => {});
    return json(200, { message: row, emailed: notify });
  } catch (e) {
    console.error('messages', e.message);
    return json(502, { error: 'That didn\'t send. Please try again in a moment.' });
  }
};
