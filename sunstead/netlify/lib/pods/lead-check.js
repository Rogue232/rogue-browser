// Pod: lead recording. Every form submission must end up stored once and labelled once (real, test,
// spam, duplicate or other). This reads back what was stored and what failed to store. It never
// changes a lead.
const { DAY, plural, inList } = require('./_util');

module.exports = {
  key: 'lead.record',
  name: 'Lead recording',
  does: 'Reads back what each form stored: every request kept once, labelled once, attached to the right client.',
  watching: 'Requests that failed to store, or that are stored with no client attached.',
  schedule: 'Daily at 12:00 UTC',
  every: { days: 1, hourUtc: 12 },
  applies(c) {
    const stored = c.forms.filter((f) => !f.house);
    if (!c.forms.length) return 'No form on file';
    if (!stored.length) return 'Our own enquiries are kept in Netlify and the inbox, not stored here';
    return null;
  },
  async run(c, ctx) {
    const names = c.forms.filter((f) => !f.house).map((f) => f.name);
    const now = ctx.now.getTime();
    const since30 = new Date(now - 30 * DAY).toISOString(), since1 = new Date(now - DAY).toISOString();
    const rows = (await ctx.db('GET', `leads?select=id,classification,business_id,form_name,received_at&form_name=${inList(names)}&received_at=gte.${encodeURIComponent(since30)}&order=received_at.desc&limit=5000`)) || [];
    // Submissions the recorder could not store, since the last time this ran (or a day).
    const from = (ctx.last && ctx.last.started_at) || since1;
    const failed = (await ctx.db('GET', `audit_log?select=at,target,detail&station=eq.D11.2&kind=eq.lead.recorded&outcome=eq.failed&target=${inList(names)}&at=gte.${encodeURIComponent(from)}&limit=200`).catch(() => [])) || [];
    const count = (list) => list.reduce((m, r) => { m[r.classification || 'unlabelled'] = (m[r.classification || 'unlabelled'] || 0) + 1; return m; }, {});
    const day = count(rows.filter((r) => r.received_at >= since1)), month = count(rows);
    const words = (m) => { const parts = ['real', 'test', 'spam', 'duplicate', 'other', 'unlabelled'].filter((k) => m[k]).map((k) => `${m[k]} ${k}`); return parts.length ? parts.join(', ') : 'none'; };
    const unrouted = c.profileId ? rows.filter((r) => !r.business_id && r.classification !== 'test').length : 0;
    const detail = { forms: names, last24h: day, last30d: month, failed: failed.length, unrouted, lastAt: rows[0] ? rows[0].received_at : null };

    const problems = [];
    if (failed.length) problems.push({ tier: 'now', text: `${plural(failed.length, 'request')} reached the form handler and could not be stored (${String(failed[0].detail || 'no reason given').slice(0, 120)}). The alert email still went; the lead count is short` });
    if (month.unlabelled) problems.push({ tier: 'today', text: `${plural(month.unlabelled, 'stored request')} ${month.unlabelled === 1 ? 'has' : 'have'} no label` });
    if (unrouted) problems.push({ tier: 'today', text: `${plural(unrouted, 'request')} ${unrouted === 1 ? 'is' : 'are'} stored with no client attached, so ${unrouted === 1 ? 'it isn\'t' : 'they aren\'t'} in ${c.business}'s numbers. Save the form route on their page` });
    const base = `Last 24 hours: ${words(day)}. Last 30 days: ${words(month)}.`;
    if (problems.length) return { outcome: 'problem', tier: problems[0].tier, title: `${c.business}: ${failed.length ? 'a request was not stored' : 'stored requests need a look'}`, summary: `${problems.map((p) => p.text).join('. ')}. ${base}`, detail };
    const note = !c.profileId && rows.length ? ' No account yet, so these are kept by form name.' : '';
    return { outcome: 'ok', summary: `${base} Nothing failed to store.${note}`, detail };
  },
};
