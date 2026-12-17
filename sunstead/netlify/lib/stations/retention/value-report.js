// D8.1 · value-report. On the 1st of each month, every active client's report for the month that just
// ended is built from the stored rows (netlify/lib/client-numbers.js), stored in value_reports (the
// portal's Reports view shows it and offers the PDF), and emailed to the client.
//
// Honest zero: a month with no leads (and, on Front Desk, no phone leads) is reported as zero, together
// with what is being changed. That note is Nick's: the report is held as `needs_note` and a flag opens in
// the admin exception queue until he writes it; it then goes out like any other report.
// Recount (D0.15): every number is counted again from the raw rows right before the email leaves.
// Built dark for email: reports are generated and stored, but the email goes out only while
// REPORTS_EMAIL=on is set in Netlify; otherwise the send is recorded as dry_run. Fleet Pause holds it
// like any client email. No revenue figures, ever.
const sb = require('../../supabase');
const { audit } = require('../../audit');
const numbers = require('../../client-numbers');
const P = require('../../../../portal/lib/plan-core.js');
const R = require('../../../../portal/lib/report-core.js');

const STATION = 'D8.1';
const emailOn = (env = process.env) => String(env.REPORTS_EMAIL || '').toLowerCase() === 'on';

async function existing(businessId, month) {
  const rows = await sb.db('GET', `value_reports?select=*&business_id=eq.${businessId}&month=eq.${month}`);
  return rows && rows[0] ? rows[0] : null;
}

// Builds (or rebuilds) one client's report. A report already sent is never rebuilt.
async function generate(profile, month, { actor = 'system' } = {}) {
  const prior = await existing(profile.id, month);
  if (prior && prior.status === 'sent') return prior;
  const data = await numbers.monthData(profile, month);
  const zero = R.isZero(data);
  const note = prior && prior.note ? prior.note : null;
  const status = zero && !note ? 'needs_note' : 'ready';
  const row = { business_id: profile.id, month, plan: data.plan, status, data: { ...data, note }, note, generated_at: new Date().toISOString() };
  const saved = await sb.db('POST', 'value_reports?on_conflict=business_id,month', { body: row, prefer: 'resolution=merge-duplicates,return=representation' });
  const report = saved && saved[0] ? saved[0] : row;
  if (status === 'needs_note') {
    await sb.db('POST', 'risk_flags?on_conflict=kind,source_id', {
      body: { kind: 'report_needs_note', source_id: String(report.id || `${profile.id}:${month}`), business_id: profile.id,
        title: `${profile.business_name || 'A client'}: zero-lead ${R.monthLabel(month)} report needs a note`,
        detail: 'Write what is being changed, then send the report from the client page.' },
      prefer: 'resolution=ignore-duplicates,return=minimal',
    }).catch(() => {});
  }
  await audit({ station: STATION, kind: 'report.generated', item: report.id, businessId: profile.id, actor, outcome: 'done', payload: data, detail: `${R.monthLabel(month)}: ${data.leads.real} leads${data.phoneLeads ? `, ${data.phoneLeads.count} phone leads` : ''}${status === 'needs_note' ? ' (zero month, waiting for a note)' : ''}` });
  return report;
}

// Emails one stored report (after a recount). deps: { sendEmail, templates, env } so tests never send.
async function deliver(report, profile, deps, { actor = 'system', force = false } = {}) {
  if (!report || !profile) return { outcome: 'refused', reason: 'no report' };
  if (report.status === 'needs_note' && !report.note) return { outcome: 'gated', reason: 'needs a note' };
  if (report.status === 'sent' && !force) return { outcome: 'refused', reason: 'already sent' };
  // Recount from the raw rows before anything leaves; if a number moved, the stored report follows it.
  const fresh = await numbers.monthData(profile, String(report.month).slice(0, 10));
  const data = { ...fresh, note: report.note || null };
  const target = profile.email;
  const monthLabel = R.monthLabel(report.month);
  if (!emailOn(deps.env)) {
    await sb.db('PATCH', `value_reports?id=eq.${report.id}`, { body: { data, status: 'ready', email_outcome: 'dry_run' }, prefer: 'return=minimal' });
    await audit({ station: STATION, kind: 'report.email', item: report.id, businessId: profile.id, actor, target, outcome: 'dry_run', payload: data, detail: `REPORTS_EMAIL is not on; ${monthLabel} report stored, not emailed` });
    return { outcome: 'dry_run' };
  }
  try {
    const res = await deps.sendEmail({ to: target, ...deps.templates.monthlyReport(profile.owner_first_name, profile.business_name, monthLabel, R.emailLines(data), report.id) });
    const outcome = res && res.held ? 'held' : 'done';
    await sb.db('PATCH', `value_reports?id=eq.${report.id}`, { body: { data, status: 'sent', emailed_at: new Date().toISOString(), email_outcome: outcome }, prefer: 'return=minimal' });
    await audit({ station: STATION, kind: 'report.email', item: report.id, businessId: profile.id, actor, target, outcome, payload: data, detail: `${monthLabel} report${force ? ' (sent again)' : ''}` });
    return { outcome };
  } catch (e) {
    await sb.db('PATCH', `value_reports?id=eq.${report.id}`, { body: { email_outcome: 'failed' }, prefer: 'return=minimal' }).catch(() => {});
    await audit({ station: STATION, kind: 'report.email', item: report.id, businessId: profile.id, actor, target, outcome: 'failed', detail: e.message });
    return { outcome: 'failed', error: e.message };
  }
}

// The monthly run: last month's report for every active client. Never throws.
async function runMonth({ now = new Date(), deps }) {
  const month = P.lastMonth(now);
  const out = { month, generated: 0, emailed: 0, held: 0, dryRun: 0, needsNote: 0, failed: 0 };
  let clients = [];
  try {
    clients = (await sb.db('GET', 'profiles?select=*&plan_status=eq.active&is_admin=eq.false&limit=5000')) || [];
  } catch (e) {
    await audit({ station: STATION, kind: 'report.run', outcome: 'failed', detail: e.message });
    return { ...out, error: e.message };
  }
  for (const p of clients) {
    if (!P.tier(p)) continue;
    if (p.services_paused_at) { out.paused = (out.paused || 0) + 1; continue; } // invoice unpaid 14 days: the report is a paused plan service
    try {
      const report = await generate(p, month);
      out.generated++;
      if (report.status === 'needs_note') { out.needsNote++; continue; }
      const r = await deliver(report, p, deps);
      if (r.outcome === 'done') out.emailed++; else if (r.outcome === 'held') out.held++; else if (r.outcome === 'dry_run') out.dryRun++; else if (r.outcome === 'failed') out.failed++;
    } catch (e) {
      out.failed++;
      await audit({ station: STATION, kind: 'report.generated', businessId: p.id, outcome: 'failed', detail: e.message });
    }
  }
  await audit({ station: STATION, kind: 'report.run', outcome: 'done', detail: JSON.stringify(out) });
  return out;
}

module.exports = { generate, deliver, runMonth, emailOn, STATION };
