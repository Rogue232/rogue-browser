// The client's Google Business Profile card.
//
//   GET  /.netlify/functions/gbp-profile[?as=<business id>]
//        the status, the details (saved, or started from the account), the pack once the details are
//        confirmed, and Sunstead's address to invite as Manager. An admin may add &as= to see exactly
//        what a client sees; that view never writes.
//   POST { action: 'confirm', details }   the client confirms the details Google will show
//        { action: 'verifying' }          "I've started verification"
//        { action: 'manager_added' }      "I've added Sunstead as Manager" (emails the studio once)
//        { action: 'undo', what }         takes back one of those two ticks
//
// What a client can never do here: mark the profile connected. That takes Sunstead seeing the access
// on its own Google account (Owner view → client → Google profile → Confirm manager access, or a
// daily pull that reads the profile). Until then the card stays on "Verify with Google".
//
// Every plan includes the profile set-up, so the card needs an active plan and nothing more.
const sb = require('../lib/supabase');
const { resolveBusiness } = require('../lib/access');
const { json, bearer, parseBody } = require('../lib/http');
const { sendEmail, OWNER, siteUrl } = require('../lib/email');
const { audit } = require('../lib/audit');
const abuse = require('../lib/abuse');
const gbp = require('../lib/gbp');
const G = require('../../portal/lib/gbp-core.js');
const P = require('../../portal/lib/plan-core.js');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_READY = { error: 'Google profile setup isn\'t switched on for your account yet. Nothing is needed from you.', code: 'not_ready' };

async function noteManagerAdded(profile) {
  const name = profile.business_name || profile.email || 'A client';
  await sendEmail({
    to: OWNER,
    subject: `Google profile: ${name} says the Manager invite is sent`,
    text: `${name} pressed "I've added Sunstead as Manager" in their portal.

1. Open Google Business Profile signed in as ${OWNER} and accept the invite.
2. Check the access says Manager. If it says Owner, ask them to change it to Manager: Sunstead is never an Owner of a client's profile.
3. Confirm it on their page: ${siteUrl()}/portal/admin.html#/clients/${profile.id}

Their portal says "We are checking the Manager invite on our end" until you confirm.`,
  });
}

exports.handler = async (event) => {
  if (!['GET', 'POST'].includes(event.httpMethod)) return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const qs = event.queryStringParameters || {};
  const requested = qs.as && UUID.test(qs.as) ? qs.as : null;
  const access = await resolveBusiness(user, requested);
  if (!access) return json(403, { error: 'Not allowed.' });

  try {
    const profile = access.businessId === user.id ? access.profile : await sb.getProfile(access.businessId);
    if (!profile) return json(404, { error: 'We couldn\'t find that business.' });
    if (!P.isActive(profile)) return json(403, { error: 'Your plan isn\'t active.', locked: true, reason: 'plan_inactive' });

    if (event.httpMethod === 'GET') return json(200, await gbp.clientView(profile, { full: true }));

    // Writes are the business's own: an admin looking at a client's portal changes nothing here.
    if (access.role === 'admin') return json(403, { error: 'This view is read-only. Use the owner view to change a client\'s Google profile.' });
    const b = parseBody(event);
    if (b === null) return json(400, { error: 'Something went wrong. Please try again.' });
    const stop = await abuse.gate(event, 'client.gbp', { account: profile.id }, { db: sb.db, failOpen: true, actor: user.id });
    if (stop) return json(stop.statusCode, { error: JSON.parse(stop.body).message });

    const { available, row } = await gbp.read(profile.id);
    if (!available) return json(409, NOT_READY);
    const conn = await gbp.connection(profile.id);
    const status = G.status(row, conn), step = G.clientStep(status);
    const now = new Date().toISOString();
    const log = (kind, detail) => audit({ station: 'GBP', kind, actor: user.email || user.id, businessId: profile.id, outcome: 'done', detail });

    if (b.action === 'confirm') {
      // Once Sunstead manages the profile, a change has to reach Google and the website together.
      if (step === 3) return json(409, { error: 'Your profile is already set up. Send the change through Website changes, so Google and your website are updated together.', code: 'managed' });
      const v = G.validate(b.details, { final: true, managerEmail: OWNER, accountName: profile.business_name });
      if (!v.ok) return json(422, { error: 'Please fix the highlighted fields.', fields: v.errors });
      await gbp.write(profile.id, { details: v.clean, details_confirmed_at: now, details_confirmed_by: user.email || 'client' });
      await log('gbp.details_confirmed', `Details confirmed by the client${v.warnings.length ? ` (to check: ${v.warnings.join(' ')})` : ''}`);
    } else if (b.action === 'verifying' || b.action === 'manager_added') {
      if (!row || !row.details_confirmed_at) return json(409, { error: 'Confirm your details first.' });
      if (step === 3) return json(200, await gbp.clientView(profile, { full: true }));
      const col = b.action === 'verifying' ? 'verifying_at' : 'manager_added_at';
      if (!row[col]) {
        await gbp.write(profile.id, { [col]: now });
        await log(`gbp.${b.action}`, b.action === 'verifying' ? 'Client says verification has started' : 'Client says Sunstead was added as Manager (not yet confirmed on our end)');
        // One note per press that changes something; the limit above caps a press-undo-press loop.
        if (b.action === 'manager_added') await noteManagerAdded(profile).catch((e) => console.error('gbp-profile note', e.message));
      }
    } else if (b.action === 'undo') {
      const col = b.what === 'verifying' ? 'verifying_at' : b.what === 'manager_added' ? 'manager_added_at' : null;
      if (!col) return json(422, { error: 'Unknown action.' });
      if (step === 3) return json(409, { error: 'Your profile is already set up.' });
      if (row && row[col]) { await gbp.write(profile.id, { [col]: null }); await log(`gbp.${b.what}_undone`, 'Client took that back'); }
    } else return json(422, { error: 'Unknown action.' });

    return json(200, await gbp.clientView(profile, { full: true }));
  } catch (e) {
    console.error('gbp-profile', e.message);
    return json(502, { error: 'We couldn\'t load this just now. Please try again in a moment.' });
  }
};
