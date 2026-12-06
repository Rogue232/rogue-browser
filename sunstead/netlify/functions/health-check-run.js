// Scheduled every 6 hours (netlify.toml): health-checks every active client's website and keeps
// 90 days of history. Runs checks 8 at a time within a time budget; the list is shuffled each run,
// so any site not reached is reached next time. A failing check never stops the others.
const sb = require('../lib/supabase');
const { checkSite } = require('../lib/health');
const { normalizeDomain } = require('../lib/domain');
const { json } = require('../lib/http');

const BUDGET_MS = 22000;
const CONCURRENCY = 8;

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const handler = async () => {
  const started = Date.now();
  let checked = 0;
  try {
    const rows = await sb.db('GET', 'profiles?select=id,domain&plan_status=eq.active&domain=not.is.null&limit=500');
    const queue = shuffle((rows || []).filter((p) => normalizeDomain(p.domain)));
    const worker = async () => {
      while (queue.length && Date.now() - started < BUDGET_MS) {
        const p = queue.shift();
        try {
          const result = await checkSite(p.domain);
          if (result) {
            await sb.db('POST', 'health_checks', { body: Object.assign({ business_id: p.id }, result), prefer: 'return=minimal' });
            checked += 1;
          }
        } catch (e) {
          console.error('health-check-run', p.id, e.message);
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    const cutoff = new Date(Date.now() - 90 * 86400000).toISOString();
    await sb.db('DELETE', `health_checks?checked_at=lt.${encodeURIComponent(cutoff)}`, { prefer: 'return=minimal' }).catch((e) => console.error('health prune', e.message));
    return json(200, { ok: true, checked });
  } catch (e) {
    console.error('health-check-run', e.message);
    return json(200, { ok: false, checked });
  }
};

module.exports = { handler };
