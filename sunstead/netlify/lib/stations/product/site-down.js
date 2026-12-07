// D11.4 · site-down-alert. Reads the daily site checks (health_checks, written by health-check-run every
// 6 hours). A client site that failed its last two checks in a row opens one incident for the owner's
// exception queue (one per outage: a unique index allows only one open site_down incident per client).
// When the site answers again, the incident closes and its downtime is noted. Never emails a client.
const sb = require('../../supabase');
const { audit } = require('../../audit');

const STATION = 'D11.4';

// checks: one business's newest-first checks. Returns 'down' | 'up' | 'unknown'.
function state(checks) {
  if (!checks || !checks.length) return 'unknown';
  if (checks[0].ok) return 'up';
  return checks.length >= 2 && !checks[1].ok ? 'down' : 'unknown';
}

async function run({ now = new Date() } = {}) {
  const since = new Date(now.getTime() - 3 * 86400000).toISOString();
  const [checks, open] = await Promise.all([
    sb.db('GET', `health_checks?select=business_id,ok,checked_at,error,url&checked_at=gte.${encodeURIComponent(since)}&order=checked_at.desc&limit=5000`),
    sb.db('GET', 'incidents?select=*&kind=eq.site_down&closed_at=is.null&limit=500'),
  ]);
  const byBiz = {};
  for (const c of checks || []) (byBiz[c.business_id] = byBiz[c.business_id] || []).push(c);
  const openBy = Object.fromEntries((open || []).map((i) => [i.business_id, i]));
  let opened = 0, closed = 0;
  for (const [biz, list] of Object.entries(byBiz)) {
    const s = state(list);
    if (s === 'down' && !openBy[biz]) {
      const title = `Site down: ${list[0].url}`;
      await sb.db('POST', 'incidents', { body: { business_id: biz, kind: 'site_down', title, detail: list[0].error || 'No answer on two checks in a row' }, prefer: 'return=minimal' })
        .then(() => { opened++; return audit({ station: STATION, kind: 'incident.opened', businessId: biz, target: list[0].url, outcome: 'done', detail: list[0].error || '' }); })
        .catch(() => {}); // already open (unique index): nothing to do
    }
    if (s === 'up' && openBy[biz]) {
      const mins = Math.round((Date.parse(list[0].checked_at) - Date.parse(openBy[biz].opened_at)) / 60000);
      await sb.db('PATCH', `incidents?id=eq.${openBy[biz].id}`, { body: { closed_at: now.toISOString(), closed_by: 'site answered again', detail: `${openBy[biz].detail || ''} · back up after about ${Math.max(1, Math.round(mins / 60))} hour(s)` }, prefer: 'return=minimal' });
      closed++;
      await audit({ station: STATION, kind: 'incident.closed', businessId: biz, target: list[0].url, outcome: 'done', detail: `down about ${mins} minutes` });
    }
  }
  return { opened, closed };
}

module.exports = { run, state, STATION };
