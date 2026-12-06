// Submits a change request. Server-side check: the account must have an active plan.
// The guided editors (hours, price list, special, photo drop) produce the same request record;
// an hours update also stores the hours on file at the time, so the before → after stays readable.
const sb = require('../lib/supabase');
const { validateRequest, validateAttachments, maxFilesFor, canSubmit } = require('../lib/validate');
const { hoursDiff, folderFor, fileName } = require('../../portal/lib/request-core.js');
const planCore = require('../../portal/lib/plan-core.js');
const { sendEmail, templates, OWNER } = require('../lib/email');
const { logActivity } = require('../lib/activity');
const { json, bearer, parseBody } = require('../lib/http');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });

  const profile = await sb.getProfile(user.id);
  if (!profile) return json(404, { error: 'We couldn\'t find your account. Email hello@sunsteadstudio.com.' });
  if (!canSubmit(profile)) {
    return json(403, { error: 'That needs an active plan — pick one and you\'re live.', code: 'plan_required' });
  }

  const body = parseBody(event);
  if (body === null) return json(400, { error: 'Something went wrong with the form. Please try again.' });

  const files = validateAttachments(body.attachments, user.id, maxFilesFor(body.type));
  if (!files.ok) return json(422, { error: files.error });

  const today = new Date().toISOString().slice(0, 10);
  const check = validateRequest(body.type, body.details || {}, { today, attachments: files.clean });
  if (!check.ok) return json(422, { error: 'Please fix the highlighted fields.', fields: check.errors });

  if (body.type === 'hours_update') {
    const saved = await sb.db('GET', `business_settings?select=hours&business_id=eq.${encodeURIComponent(user.id)}`);
    const before = saved && saved[0] && saved[0].hours ? saved[0].hours : null;
    check.clean.before = before;
    check.clean.changes = hoursDiff(before, check.clean);
  }

  // Urgent (same-day) is a Priority/Managed unlock. The plan on the profile — written only
  // by the Stripe webhook — decides; anything the browser sends beyond that is ignored.
  check.clean.urgent = !!((body.details || {}).urgent && planCore.hasFeature(profile, 'urgent_fixes'));

  const [row] = await sb.db('POST', 'requests', {
    body: {
      account_id: user.id,
      type: body.type,
      title: check.title,
      details: check.clean,
      attachments: files.clean,
      status: 'submitted',
    },
    prefer: 'return=representation',
  });

  await logActivity(user.id, 'request_submitted', check.title, row.id);

  // Attachments also show in the Files library. A failure here never fails the request.
  if (files.clean.length) {
    await sb.db('POST', 'client_files', {
      body: files.clean.map((path) => ({
        business_id: user.id, path, name: fileName(path).slice(0, 200), folder: folderFor(path), request_id: row.id, uploaded_by: user.id,
      })),
      prefer: 'resolution=ignore-duplicates,return=minimal',
    }).catch((e) => console.error('file index', e.message));
  }

  const first = profile.owner_first_name || 'there';
  await sendEmail({ to: profile.email, ...templates.requestConfirmation(first, check.title, row.id) }).catch((e) => console.error('confirm email', e.message));
  await sendEmail({ to: OWNER, ...templates.ownerNewRequest(profile.business_name || 'A client', (check.clean.urgent ? 'URGENT (same-day): ' : '') + check.title, check.label, profile.email, row.id) }).catch((e) => console.error('owner email', e.message));

  return json(200, { id: row.id, title: row.title, status: row.status });
};
