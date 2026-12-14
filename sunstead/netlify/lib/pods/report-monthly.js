// Pod: monthly report. On the 1st, each active client's report for the month that ended is built
// from the stored rows (netlify/lib/stations/retention/value-report.js). Every other day this checks
// that it exists, and builds it if the 1st was missed. The report's own rules are untouched: a zero
// month waits for the owner's note, and the email goes out only while REPORTS_EMAIL=on.
const report = require('../stations/retention/value-report');
const mail = require('../email');
const P = require('../../../portal/lib/plan-core.js');

const label = (month) => new Date(`${month}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

module.exports = {
  key: 'report.monthly',
  name: 'Monthly report',
  does: 'Builds each active client\'s report for the month that ended, from the stored leads, calls and Google numbers.',
  watching: 'A report that wasn\'t built, or one waiting for your note before it can go out.',
  schedule: 'Checked daily at 10:00 UTC; builds on the 1st of each month',
  every: { days: 1, hourUtc: 10 },
  applies(c) {
    if (!c.profileId) return 'No account yet, so there is no report';
    return P.isActive(c.profile) ? null : 'No active plan, so no report';
  },
  async run(c, ctx) {
    const month = P.lastMonth(ctx.now);
    const rows = await ctx.db('GET', `value_reports?select=id,month,status,note,emailed_at,email_outcome,generated_at&business_id=eq.${c.profileId}&month=eq.${month}&limit=1`);
    let rep = rows && rows[0];
    const detail = { month, built: false };
    if (!rep) {
      // The 1st, before the Google pull and the scheduled build have had their turn: not late yet.
      if (ctx.now.getUTCDate() === 1 && ctx.now.getUTCHours() < 10) return { outcome: 'skipped', summary: `${label(month)}'s report is built later today.`, detail };
      rep = await report.generate(c.profile, month);
      detail.built = true;
      if (rep && rep.status !== 'needs_note') {
        const sent = await report.deliver(rep, c.profile, { sendEmail: ctx.sendEmail, templates: mail.templates });
        detail.email = sent.outcome;
        if (sent.outcome === 'failed') return { outcome: 'problem', tier: 'today', title: `${c.business}: ${label(month)}'s report email failed`, summary: `The report was built and stored, and the email failed (${sent.error || 'no reason given'}).`, detail };
        rep = { ...rep, status: sent.outcome === 'done' ? 'sent' : rep.status, email_outcome: sent.outcome };
      }
    }
    detail.status = rep.status; detail.email = detail.email || rep.email_outcome || null;
    if (rep.status === 'needs_note' && !rep.note) {
      // The report's own flag is already in the queue ("Report needs a note"): no second item.
      return { outcome: 'problem', tier: 'today', raise: false, summary: `${label(month)} had no leads, so the report waits for your note before it goes out.`, detail };
    }
    const how = rep.status === 'sent' ? `emailed${rep.emailed_at ? ` on ${String(rep.emailed_at).slice(0, 10)}` : ''}`
      : detail.email === 'dry_run' ? 'stored for the portal; report emails are switched off (REPORTS_EMAIL)'
      : detail.email === 'held' ? 'stored; the email is held by Fleet Pause' : 'stored for the portal';
    return { outcome: 'ok', summary: `${label(month)}'s report is ${detail.built ? 'built and ' : ''}${how}.`, detail };
  },
};
