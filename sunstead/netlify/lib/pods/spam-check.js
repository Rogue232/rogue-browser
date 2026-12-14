// Pod: spam folder check. Once a week, per client, two places a real request can get stuck:
//   1. our own "held as spam" pile: requests the spam score kept from the owner's inbox
//   2. Netlify's spam folder for the site's forms (needs NETLIFY_API_TOKEN in Netlify; without it
//      this half is dark and the run says so)
// Anything found is one item in the owner's queue to look over. Nothing is deleted or released here:
// "Not spam" and "It is spam" are the owner's presses (fleet-admin).
const { DAY, get, plural, inList } = require('./_util');

const CHECKED = '(checked by the owner)';

// Held-as-spam rows nobody has looked at yet, newest first.
async function heldRows(c, ctx, days = 7) {
  const names = c.forms.filter((f) => !f.house).map((f) => f.name);
  if (!names.length) return [];
  const since = new Date(ctx.now.getTime() - days * DAY).toISOString();
  const rows = (await ctx.db('GET', `leads?select=id,received_at,contact_name,email,phone,service,message,class_reason,form_name,business_id&classification=eq.spam&form_name=${inList(names)}&received_at=gte.${encodeURIComponent(since)}&order=received_at.desc&limit=200`)) || [];
  return rows.filter((r) => !String(r.class_reason || '').includes(CHECKED));
}

module.exports = {
  key: 'spam.check',
  name: 'Spam folder check',
  does: 'Looks through what was held as spam for each client, here and in Netlify\'s own spam folder, so a real request isn\'t lost there.',
  watching: 'Requests held as spam in the last 7 days that nobody has looked at.',
  schedule: 'Mondays at 13:00 UTC',
  every: { weekly: { dow: 1, hourUtc: 13 } },
  CHECKED, heldRows,
  applies: (c) => (c.forms.length ? null : 'No form on file'),
  async run(c, ctx) {
    const held = await heldRows(c, ctx);
    const detail = { held: held.length, heldIds: held.slice(0, 50).map((r) => r.id), netlify: null };
    const token = ctx.env.NETLIFY_API_TOKEN;
    const parts = [];
    if (!token || !c.domain) {
      detail.netlify = c.domain ? 'not_set' : 'no_site';
    } else {
      const res = await get(ctx.fetch, `https://api.netlify.com/api/v1/sites/${encodeURIComponent(c.domain)}/submissions?state=spam&per_page=100`, { timeout: 9000, max: 2000000, headers: { Authorization: `Bearer ${token}` } });
      if (res.error || res.status !== 200) detail.netlify = `error: ${res.error || `HTTP ${res.status}`}`;
      else {
        let list = []; try { list = JSON.parse(res.text); } catch { list = []; }
        const since = ctx.now.getTime() - 7 * DAY;
        detail.netlify = Array.isArray(list) ? list.filter((s) => Date.parse(s.created_at) >= since).length : 0;
      }
    }
    if (held.length) parts.push(`${plural(held.length, 'request')} ${held.length === 1 ? 'was' : 'were'} held as spam here`);
    if (typeof detail.netlify === 'number' && detail.netlify) parts.push(`${plural(detail.netlify, 'submission')} ${detail.netlify === 1 ? 'is' : 'are'} in Netlify's spam folder (Netlify → ${c.domain} → Forms → Spam submissions)`);
    const dark = detail.netlify === 'not_set' ? ' Netlify\'s own spam folder was not checked: NETLIFY_API_TOKEN isn\'t set in Netlify.' : String(detail.netlify).startsWith('error') ? ` Netlify's spam folder could not be read (${String(detail.netlify).slice(7)}).` : '';
    if (parts.length) return { outcome: 'problem', tier: 'today', title: `${c.business}: held as spam this week, look them over`, summary: `${parts.join(', and ')} in the last 7 days. Look them over on this pod's page.${dark}`, detail };
    if (!c.forms.some((f) => !f.house) && typeof detail.netlify !== 'number') return { outcome: 'dark', summary: `Nothing could be checked.${dark || ' This form\'s submissions aren\'t stored here.'}`, detail };
    return { outcome: 'ok', summary: `Nothing was held as spam in the last 7 days${typeof detail.netlify === 'number' ? ', here or in Netlify' : ' here'}.${dark}`, detail };
  },
};
