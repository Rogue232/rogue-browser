// Submits a change request. Server-side check: the account must have an active plan.
// The guided editors (hours, price list, special, photo drop) produce the same request record;
// an hours update also stores the hours on file at the time, so the before → after stays readable.
//
// The plan rule, as published: up to 2 small updates a month on every plan. Fixes never count, and
// bigger work is quoted before any work starts (never counts). A request past this month's 2 is still
// accepted, and queued for the first month with room: the client is told that in plain words, and it
// starts then. An admin can grant an extra update for a month (plan_overrides), which the same rule
// reads. portal/lib/plan-core.js holds the rule for both sides.
const sb = require('../lib/supabase');
const { validateRequest, validateAttachments, maxFilesFor, canSubmit } = require('../lib/validate');
const dunning = require('../lib/dunning');
const { hoursDiff, folderFor, fileName } = require('../../portal/lib/request-core.js');
const planCore = require('../../portal/lib/plan-core.js');
const { sendEmail, templates, OWNER } = require('../lib/email');
const mailer = require('../lib/mailer');
const { logActivity } = require('../lib/activity');
const { audit } = require('../lib/audit');
const { json, bearer, parseBody } = require('../lib/http');
const abuse = require('../lib/abuse');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });

  const profile = await sb.getProfile(user.id);
  if (!profile) return json(404, { error: 'We couldn\'t find your account. Email hello@sunsteadstudio.com.' });
  if (!canSubmit(profile)) {
    return json(403, { error: 'That needs an active plan — pick one and you\'re live.', code: 'plan_required' });
  }

  // An invoice unpaid 14 days pauses small updates (netlify/lib/dunning.js). The site and form alerts stay on.
  if (!profile.is_admin && dunning.paused(profile)) return json(403, { error: dunning.PAUSED_MESSAGE, code: 'services_paused' });

  const body = parseBody(event);
  if (body === null) return json(400, { error: 'Something went wrong with the form. Please try again.' });
  if (!profile.is_admin) {
    const stop = await abuse.gate(event, 'client.request', { account: profile.id }, { db: sb.db, failOpen: true, actor: user.id });
    if (stop) return json(stop.statusCode, { error: JSON.parse(stop.body).message });
  }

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

  // Which month's 2 small updates this request counts toward (a fix or a quote counts toward none).
  const [mine, overrides] = await Promise.all([
    sb.db('GET', `requests?select=id,type,status,created_at,allowance_month,counts_toward_allowance&account_id=eq.${encodeURIComponent(user.id)}&order=created_at.desc&limit=500`).catch(() => []),
    sb.db('GET', `plan_overrides?select=month,kind,amount,revoked_at&business_id=eq.${encodeURIComponent(user.id)}&limit=500`).catch(() => []),
  ]);
  const place = planCore.placeRequest({ type: body.type, requests: mine || [], overrides: overrides || [], now: new Date() });

  const base = { account_id: user.id, type: body.type, title: check.title, details: check.clean, attachments: files.clean, status: 'submitted' };
  let row;
  try {
    [row] = await sb.db('POST', 'requests', { body: { ...base, allowance_month: place.month, counts_toward_allowance: place.counts }, prefer: 'return=representation' });
  } catch (e) {
    // Before the Dec 7 migration runs, the two allowance columns don't exist yet: store the request as before.
    if (!/allowance/.test(e.message || '')) throw e;
    [row] = await sb.db('POST', 'requests', { body: base, prefer: 'return=representation' });
  }
  const queuedFor = place.queued ? planCore.monthName(place.month) : null;
  await audit({ station: 'portal', kind: 'request.submitted', item: row.id, businessId: user.id, actor: user.id, outcome: 'done', payload: { type: body.type, month: place.month },
    detail: `${check.label}${place.counts ? (place.queued ? `, queued for ${queuedFor}` : `, counts toward ${planCore.monthName(place.month)}`) : ', does not count toward the 2 a month'}` });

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

  // The approved "Got it" email (pack #3). Its reference is the short id the portal shows.
  await mailer.send('requestConfirmation', { to: profile.email, fields: { first: profile.owner_first_name, title: check.title, id: row.id.slice(0, 8) }, eventKey: `request:${row.id}`, businessId: user.id });
  await sendEmail({ to: OWNER, ...templates.ownerNewRequest(profile.business_name || 'A client', (queuedFor ? `QUEUED for ${queuedFor}: ` : '') + check.title, check.label, profile.email, row.id) }).catch((e) => console.error('owner email', e.message));

  return json(200, { id: row.id, title: row.title, status: row.status, counts: place.counts, queued: place.queued, allowance_month: place.month, queued_for: queuedFor });
};
