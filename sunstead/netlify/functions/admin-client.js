// Owner view actions on one client. POST /.netlify/functions/admin-client { action, ... }
// Admins only, and every action is written to the audit log (who, what, when, outcome). Nothing here
// needs a database console: these are the day-to-day tools for running a client's plan.
//
//   grant_update      one extra small update for a month (goodwill); moves the oldest queued request in
//   revoke_override   takes a granted extra update back
//   setup             website live / domain connected (on or off), and the site address
//   front_desk        the Front Desk line's state: not_started | setting_up | live
//   google            GA4 property ID, Business Profile location (and account) ID, or "not connected"
//   google_pull       pull this client's Google numbers now (needs the Google credentials in Netlify)
//   form_route        which form on which site belongs to this client, and where its alerts go
//   form_route_delete
//   welcome           send the welcome email again
//   report_generate   build (or rebuild) a month's report from the stored rows
//   report_note       save the note on a report (a zero month needs one before it can go out)
//   report_send       email a report (again)
//   flag_resolve      close an item in the exception queue
//   incident_close    close a site-down incident
const sb = require('../lib/supabase');
const stripe = require('../lib/stripe');
const { json, bearer, parseBody } = require('../lib/http');
const { requireAdmin } = require('../lib/admin-data');
const { audit } = require('../lib/audit');
const email = require('../lib/email');
const P = require('../../portal/lib/plan-core.js');
const valueReport = require('../lib/stations/retention/value-report');
const googlePull = require('../lib/stations/product/google-pull');

const STATION = 'ADMIN';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-\d{2}-01$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

async function upsert(table, conflict, row) {
  const rows = await sb.db('POST', `${table}?on_conflict=${conflict}`, { body: row, prefer: 'resolution=merge-duplicates,return=representation' });
  return rows && rows[0] ? rows[0] : row;
}

// The handlers. Each returns { status, body, log } where log is the audit row's kind/detail/outcome.
const ACTIONS = {
  async grant_update(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const month = MONTH.test(b.month || '') ? b.month : P.monthOf();
    const reason = clip(b.reason, 300) || 'Goodwill';
    const [row] = await sb.db('POST', 'plan_overrides', { body: { business_id: p.id, month, kind: 'extra_update', amount: 1, reason, granted_by: admin.email }, prefer: 'return=representation' });
    // If a request is waiting in the queue for a later month, it moves into this month now.
    const queued = (await sb.db('GET', `requests?select=id,title,type,allowance_month,counts_toward_allowance&account_id=eq.${p.id}&allowance_month=gt.${month}&order=created_at.asc&limit=1`).catch(() => [])) || [];
    let moved = null;
    if (queued[0] && P.countsTowardAllowance(queued[0])) {
      await sb.db('PATCH', `requests?id=eq.${queued[0].id}`, { body: { allowance_month: month }, prefer: 'return=minimal' });
      moved = { id: queued[0].id, title: queued[0].title };
    }
    return { status: 200, body: { override: row, moved }, log: { kind: 'override.granted', item: row && row.id, detail: `One extra update for ${P.monthName(month)}: ${reason}${moved ? `; "${moved.title}" moved out of the queue` : ''}` } };
  },

  async revoke_override(b) {
    if (!/^\d+$/.test(String(b.id || '')) && !UUID.test(String(b.id || ''))) return { status: 422, body: { error: 'Pick the extra update to take back.' } };
    const rows = await sb.db('PATCH', `plan_overrides?id=eq.${encodeURIComponent(b.id)}&revoked_at=is.null`, { body: { revoked_at: new Date().toISOString() }, prefer: 'return=representation' });
    if (!rows || !rows[0]) return { status: 404, body: { error: 'That extra update was already taken back.' } };
    return { status: 200, body: { override: rows[0] }, log: { kind: 'override.revoked', item: b.id, businessId: rows[0].business_id, detail: `Extra update for ${P.monthName(rows[0].month)} taken back` } };
  },

  async setup(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const row = { business_id: p.id, updated_at: new Date().toISOString(), updated_by: admin.email };
    const now = new Date().toISOString();
    if (b.field === 'site_live') row.site_live_at = b.on ? now : null;
    else if (b.field === 'domain_connected') row.domain_connected_at = b.on ? now : null;
    else if (b.field !== 'site_url') return { status: 422, body: { error: 'Unknown setup step.' } };
    if (b.site_url !== undefined) {
      const url = clip(b.site_url, 200);
      if (url && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url)) return { status: 422, body: { error: 'The site address should start with https://' } };
      row.site_url = url || null;
    }
    const saved = await upsert('client_setup', 'business_id', row);
    const what = b.field === 'site_live' ? `Website ${b.on ? 'marked live' : 'marked not live'}` : b.field === 'domain_connected' ? `Domain ${b.on ? 'marked connected' : 'marked not connected'}` : 'Site address saved';
    return { status: 200, body: { setup: saved }, log: { kind: 'setup.changed', detail: what } };
  },

  async front_desk(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    if (!['not_started', 'setting_up', 'live'].includes(b.status)) return { status: 422, body: { error: 'Pick the line\'s state.' } };
    if (b.status === 'live' && P.tier(p) !== 'front_desk') return { status: 422, body: { error: 'Only a Front Desk client has a phone line.' } };
    const row = { business_id: p.id, front_desk_status: b.status, front_desk_live_at: b.status === 'live' ? new Date().toISOString() : null, updated_at: new Date().toISOString(), updated_by: admin.email };
    const saved = await upsert('client_setup', 'business_id', row);
    // Front Desk has no free month: its checkout holds the $550 on a trial until the line goes live.
    // Marking the line live ends that trial, so billing starts today. A failure is shown, never hidden.
    let billing = null;
    if (b.status === 'live' && p.stripe_subscription_id) {
      try {
        const key = process.env.STRIPE_SECRET_KEY;
        const sub = await stripe.stripeRequest('GET', `subscriptions/${encodeURIComponent(p.stripe_subscription_id)}`, null, key);
        if (sub && sub.status === 'trialing') {
          await stripe.stripeRequest('POST', `subscriptions/${encodeURIComponent(p.stripe_subscription_id)}`, { trial_end: 'now', proration_behavior: 'none' }, key);
          billing = 'started';
        } else billing = 'already';
      } catch (e) {
        console.error('front desk billing start', e.message);
        billing = 'failed';
      }
    }
    const note = billing === 'started' ? '; $550 billing started today' : billing === 'failed' ? '; billing could NOT be started in Stripe: end the trial by hand' : '';
    return { status: 200, body: { setup: saved, billing }, log: { kind: 'frontdesk.status', detail: `Front Desk line: ${b.status.replace('_', ' ')}${note}` } };
  },

  async google(b) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const row = { business_id: p.id, updated_at: new Date().toISOString() };
    const ga4 = clip(b.ga4_property_id, 40).replace(/^properties\//, '');
    const gbp = clip(b.gbp_location_id, 60).replace(/^locations\//, '');
    const acct = clip(b.gbp_account_id, 60).replace(/^accounts\//, '');
    if (ga4 && !/^\d{6,15}$/.test(ga4)) return { status: 422, body: { error: 'A GA4 property ID is a number, like 412345678.', fields: { ga4_property_id: 'Numbers only' } } };
    if (gbp && !/^\d{6,25}$/.test(gbp)) return { status: 422, body: { error: 'A Business Profile location ID is a number.', fields: { gbp_location_id: 'Numbers only' } } };
    if (acct && !/^\d{6,25}$/.test(acct)) return { status: 422, body: { error: 'A Business Profile account ID is a number.', fields: { gbp_account_id: 'Numbers only' } } };
    const prev = ((await sb.db('GET', `google_connections?select=*&business_id=eq.${p.id}`).catch(() => [])) || [])[0] || {};
    if (b.ga4_property_id !== undefined) {
      row.ga4_property_id = ga4 || null;
      // A new ID waits for the first successful pull before it counts as connected.
      row.ga4_status = !ga4 ? 'not_connected' : ga4 === prev.ga4_property_id && prev.ga4_status === 'connected' ? 'connected' : 'pending';
    }
    if (b.gbp_location_id !== undefined) {
      row.gbp_location_id = gbp || null;
      row.gbp_status = !gbp ? 'not_connected' : gbp === prev.gbp_location_id && prev.gbp_status === 'connected' ? 'connected' : 'pending';
    }
    if (b.gbp_account_id !== undefined) row.gbp_account_id = acct || null;
    const saved = await upsert('google_connections', 'business_id', row);
    return { status: 200, body: { google: saved }, log: { kind: 'google.ids', target: [ga4 && `ga4:${ga4}`, gbp && `gbp:${gbp}`].filter(Boolean).join(' '), detail: `Google IDs saved (GA4 ${row.ga4_status || prev.ga4_status || 'not_connected'}, Business Profile ${row.gbp_status || prev.gbp_status || 'not_connected'})` } };
  },

  async google_pull(b) {
    if (!googlePull.configured()) return { status: 409, body: { error: 'Google credentials aren\'t set in Netlify yet, so nothing can be pulled. The IDs are saved and will be used once they are.' }, log: { kind: 'google.pull', outcome: 'gated', detail: 'Google credentials not set' } };
    const conn = ((await sb.db('GET', `google_connections?select=*&business_id=eq.${b.business_id}`)) || [])[0];
    if (!conn || (!conn.ga4_property_id && !conn.gbp_location_id)) return { status: 422, body: { error: 'Add a GA4 property ID or a Business Profile location ID first.' } };
    const token = await googlePull.accessToken({});
    const months = [P.monthOf(), P.addMonths(P.monthOf(), -1)];
    const r = await googlePull.pullOne(conn, months, { token, fetchImpl: fetch, now: new Date() });
    return { status: r.ok ? 200 : 502, body: r.ok ? { ok: true } : { error: r.errors.join(' · ') }, log: null }; // pullOne writes its own audit row
  },

  async form_route(b, admin) {
    const formName = clip(b.form_name, 120);
    if (!/^[a-z0-9][a-z0-9_-]{1,119}$/i.test(formName)) return { status: 422, body: { error: 'The form name is the name Netlify shows for the form, like carone-quote.', fields: { form_name: 'Letters, numbers and dashes' } } };
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const alert = clip(b.alert_email, 200).toLowerCase();
    if (alert && !EMAIL.test(alert)) return { status: 422, body: { error: 'Enter the email address the lead alerts go to.', fields: { alert_email: 'Enter a valid email' } } };
    const site = clip(b.site_url, 200);
    // The consent line printed under the form's submit button, word for word: lead-record stores it with
    // every real lead from this form as that person's consent record (surface 'form').
    const consentLine = clip(b.consent_line, 300).replace(/\s+/g, ' ');
    const row = { form_name: formName, business_id: p.id, business_name: p.business_name || null, site_url: site || null, alert_email: alert || null, is_test: !!b.is_test, active: b.active !== false, consent_line: consentLine || null, updated_at: new Date().toISOString() };
    const saved = await upsert('form_routes', 'form_name', row);
    return { status: 200, body: { route: saved }, log: { kind: 'form_route.saved', target: formName, detail: `${formName}${row.is_test ? ' (test)' : ''} → ${alert || 'no alert address'}${consentLine ? ' · consent line set' : ''}` } };
  },

  async form_route_delete(b) {
    const formName = clip(b.form_name, 120);
    if (!formName) return { status: 422, body: { error: 'Pick the form first.' } };
    const rows = await sb.db('DELETE', `form_routes?form_name=eq.${encodeURIComponent(formName)}`, { prefer: 'return=representation' });
    const gone = rows && rows[0];
    return { status: 200, body: { deleted: formName }, log: { kind: 'form_route.deleted', target: formName, businessId: gone && gone.business_id, detail: formName } };
  },

  async welcome(b, admin, deps) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    if (!p.email) return { status: 422, body: { error: 'This client has no email address.' } };
    const msg = P.isActive(p) ? email.templates.welcomePaid(p.owner_first_name || 'there', P.planName(p)) : email.templates.welcomeFree(p.owner_first_name || 'there', p.business_name);
    const res = await deps.sendEmail({ to: p.email, ...msg });
    const held = !!(res && res.held);
    return { status: 200, body: { sent: !held, held }, log: { kind: 'email.welcome', target: p.email, outcome: held ? 'held' : 'done', detail: held ? 'Welcome email held by Fleet Pause' : 'Welcome email sent again' } };
  },

  async report_generate(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const month = MONTH.test(b.month || '') ? b.month : P.lastMonth();
    if (month > P.monthOf()) return { status: 422, body: { error: 'That month hasn\'t started yet.' } };
    const report = await valueReport.generate(p, month, { actor: admin.email });
    return { status: 200, body: { report }, log: null }; // generate writes its own audit row
  },

  async report_note(b, admin) {
    if (!UUID.test(String(b.report_id || ''))) return { status: 422, body: { error: 'Pick a report first.' } };
    const note = clip(b.note, 1200);
    if (!note) return { status: 422, body: { error: 'Write what is being changed first.', fields: { note: 'Write a note' } } };
    const [report] = (await sb.db('GET', `value_reports?select=*&id=eq.${b.report_id}`)) || [];
    if (!report) return { status: 404, body: { error: 'That report no longer exists.' } };
    if (report.status === 'sent') return { status: 409, body: { error: 'This report has already gone out. Notes can be added before it is sent.' } };
    const data = { ...(report.data || {}), note };
    const status = report.status === 'needs_note' ? 'ready' : report.status;
    const [saved] = await sb.db('PATCH', `value_reports?id=eq.${report.id}`, { body: { note, data, status }, prefer: 'return=representation' });
    await sb.db('PATCH', `risk_flags?kind=eq.report_needs_note&source_id=eq.${report.id}&resolved_at=is.null`, { body: { resolved_at: new Date().toISOString(), resolved_by: admin.email }, prefer: 'return=minimal' }).catch(() => {});
    return { status: 200, body: { report: saved }, log: { kind: 'report.note', item: report.id, businessId: report.business_id, detail: `Note added to the ${P.monthName(report.month)} report` } };
  },

  async report_send(b, admin, deps) {
    if (!UUID.test(String(b.report_id || ''))) return { status: 422, body: { error: 'Pick a report first.' } };
    const [report] = (await sb.db('GET', `value_reports?select=*&id=eq.${b.report_id}`)) || [];
    if (!report) return { status: 404, body: { error: 'That report no longer exists.' } };
    const p = await sb.getProfile(report.business_id);
    const r = await valueReport.deliver(report, p, deps, { actor: admin.email, force: true });
    const words = { done: 'Report emailed.', held: 'Report held by Fleet Pause; it goes out when sends resume.', dry_run: 'Report emails are off (REPORTS_EMAIL is not on), so it was stored and not emailed.', gated: 'This zero month needs a note before it can go out.', failed: 'The email didn\'t send.' };
    const ok = ['done', 'held', 'dry_run'].includes(r.outcome);
    return { status: ok ? 200 : r.outcome === 'gated' ? 409 : 502, body: ok ? { outcome: r.outcome, message: words[r.outcome] } : { error: words[r.outcome] || 'That didn\'t send.' }, log: null }; // deliver writes its own audit row
  },

  async flag_resolve(b, admin) {
    if (!/^\d+$/.test(String(b.id || ''))) return { status: 422, body: { error: 'Pick the item first.' } };
    const rows = await sb.db('PATCH', `risk_flags?id=eq.${b.id}&resolved_at=is.null`, { body: { resolved_at: new Date().toISOString(), resolved_by: admin.email }, prefer: 'return=representation' });
    if (!rows || !rows[0]) return { status: 404, body: { error: 'That item was already closed.' } };
    return { status: 200, body: { flag: rows[0] }, log: { kind: 'flag.resolved', item: b.id, businessId: rows[0].business_id, detail: rows[0].title } };
  },

  async incident_close(b, admin) {
    if (!/^\d+$/.test(String(b.id || '')) && !UUID.test(String(b.id || ''))) return { status: 422, body: { error: 'Pick the incident first.' } };
    const rows = await sb.db('PATCH', `incidents?id=eq.${encodeURIComponent(b.id)}&closed_at=is.null`, { body: { closed_at: new Date().toISOString(), closed_by: admin.email }, prefer: 'return=representation' });
    if (!rows || !rows[0]) return { status: 404, body: { error: 'That incident was already closed.' } };
    return { status: 200, body: { incident: rows[0] }, log: { kind: 'incident.closed', item: b.id, businessId: rows[0].business_id, detail: rows[0].title } };
  },
};

// Business-scoped actions must name a valid client id.
const NEEDS_CLIENT = ['grant_update', 'setup', 'front_desk', 'google', 'google_pull', 'form_route', 'welcome', 'report_generate'];

async function run(event, deps) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const admin = await requireAdmin(bearer(event));
  if (!admin) return json(403, { error: 'Not allowed.' });
  const b = parseBody(event);
  if (b === null) return json(400, { error: 'Something went wrong. Please try again.' });
  const handler = ACTIONS[b.action];
  if (!handler) return json(422, { error: 'Unknown action.' });
  if (NEEDS_CLIENT.includes(b.action) && !UUID.test(String(b.business_id || ''))) return json(422, { error: 'Pick a client first.' });
  let out;
  try {
    out = await handler(b, admin, deps);
  } catch (e) {
    console.error('admin-client', b.action, e.message);
    await audit({ station: STATION, kind: `admin.${b.action}`, actor: admin.email, businessId: UUID.test(String(b.business_id || '')) ? b.business_id : null, outcome: 'failed', payload: b, detail: e.message });
    return json(502, { error: 'That didn\'t save. Please try again in a moment.' });
  }
  if (out.log) {
    await audit({ station: STATION, kind: out.log.kind, item: out.log.item, actor: admin.email, target: out.log.target,
      businessId: out.log.businessId || (UUID.test(String(b.business_id || '')) ? b.business_id : null),
      outcome: out.log.outcome || (out.status < 300 ? 'done' : out.status === 409 ? 'gated' : 'refused'), payload: b, detail: out.log.detail });
  }
  return json(out.status, out.body);
}

exports.handler = (event) => run(event, { sendEmail: email.sendEmail, templates: email.templates });
exports.run = run;
exports.ACTIONS = ACTIONS;
