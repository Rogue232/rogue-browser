// Pod: site health. Loads the website, makes sure every page answers, and reads when the
// certificate and the domain run out. For a client with an account it writes the same health_checks
// row the portal's "website is up" line reads, so there is one record of a check, not two.
const { checkSite, daysUntil } = require('../health');
const { answers, pool, plural, loudest, sleep } = require('./_util');

const SSL_SOON = 21, SSL_NOW = 7, DOMAIN_SOON = 30, DOMAIN_NOW = 10, MAX_PAGES = 30;
const SWEEP_EVERY_MS = 20 * 3600000;   // every page once a day; the home page every run

module.exports = {
  key: 'site.health',
  name: 'Site health',
  does: 'Checks that each website answers every 6 hours and every page on it once a day, and reads when the certificate and the domain run out. It reads the start of the home page and only the headers of the rest, so it costs the site almost nothing.',
  watching: 'Is the site up, do all its pages answer, and is anything about to expire.',
  schedule: 'Every 6 hours',
  every: { hours: 6 },
  thresholds: { sslSoonDays: SSL_SOON, sslNowDays: SSL_NOW, domainSoonDays: DOMAIN_SOON, domainNowDays: DOMAIN_NOW, pageSweepEveryHours: SWEEP_EVERY_MS / 3600000 },
  applies(c) {
    if (!c.origin || !c.domain) return 'No website on file';
    if (c.kind === 'account' && !c.site && c.planStatus !== 'active') return 'No active plan';
    return null;
  },
  async run(c, ctx) {
    const deps = { fetch: ctx.fetch, sslExpiry: ctx.sslExpiry };
    let r = await checkSite(c.domain, deps);
    if (!r) return { outcome: 'skipped', summary: 'The domain on file isn\'t one that can be checked.' };
    // One failed load can be a blip. Try once more before calling it down.
    let tries = 1;
    if (!r.ok) { await sleep(ctx.retryMs == null ? 4000 : ctx.retryMs); const again = await checkSite(c.domain, deps); tries = 2; if (again && again.ok) r = again; }
    if (c.profileId) await ctx.db('POST', 'health_checks', { body: { business_id: c.profileId, ...r }, prefer: 'return=minimal' }).catch((e) => console.error('[site.health] row not written', e.message));

    const problems = [];
    const detail = { url: r.url, status: r.status_code, ms: r.response_ms, sslExpiresAt: r.ssl_expires_at, domainExpiresAt: r.domain_expires_at, downStreak: 0 };
    if (!r.ok) {
      detail.downStreak = ((ctx.last && ctx.last.detail && ctx.last.detail.downStreak) || 0) + 1;
      problems.push({ tier: 'now', text: `The site did not answer (${r.error || 'no reason given'}), tried ${tries === 2 ? 'twice' : 'once'}` });
    } else {
      const pages = ((c.site && c.site.pages) || ['/']).filter((p) => p !== '/').slice(0, MAX_PAGES);
      // Every page once a day, or when the owner presses Run now. In between, only the pages that
      // were broken at the last look are asked again (so a fixed page closes its item within 6 hours)
      // and the rest of the last sweep is carried forward.
      const prev = (ctx.last && ctx.last.detail) || {};
      const daily = ctx.full || ctx.actor !== 'schedule' || !prev.pagesAt || (ctx.now.getTime() - Date.parse(prev.pagesAt)) >= SWEEP_EVERY_MS;
      const look = daily ? pages : (prev.brokenPaths || []).filter((p) => pages.includes(p));
      const got = await pool(look, 5, async (p) => ({ p, res: await answers(ctx.fetch, c.origin + p, { timeout: 8000 }) }));
      const bad = got.filter((g) => g.res.error || g.res.status >= 400);
      const broken = bad.map((g) => `${g.p} (${g.res.error || `HTTP ${g.res.status}`})`);
      detail.pages = pages.length + 1; detail.broken = broken; detail.brokenPaths = bad.map((g) => g.p);
      detail.pagesAt = daily ? ctx.now.toISOString() : prev.pagesAt; detail.swept = !!daily;
      if (broken.length) problems.push({ tier: 'today', text: `${plural(broken.length, 'page')} did not answer: ${broken.slice(0, 5).join(', ')}${broken.length > 5 ? `, and ${broken.length - 5} more` : ''}`, short: bad.length === 1 ? `the page ${bad[0].p} did not answer (${bad[0].res.error || `HTTP ${bad[0].res.status}`})` : `${broken.length} pages did not answer` });
      const ssl = daysUntil(r.ssl_expires_at, ctx.now.getTime()), dom = daysUntil(r.domain_expires_at, ctx.now.getTime());
      detail.sslDays = ssl; detail.domainDays = dom;
      if (ssl != null && ssl <= SSL_SOON) problems.push({ tier: ssl <= SSL_NOW ? 'now' : 'today', text: ssl < 0 ? 'The certificate has expired' : `The certificate runs out in ${plural(ssl, 'day')}` });
      if (dom != null && dom <= DOMAIN_SOON) problems.push({ tier: dom <= DOMAIN_NOW ? 'now' : 'today', text: dom < 0 ? 'The domain has expired' : `The domain runs out in ${plural(dom, 'day')}` });
    }
    if (problems.length) {
      return { outcome: 'problem', tier: loudest(problems.map((p) => p.tier)), title: !r.ok ? `${c.business}: the website is down` : `${c.business}: ${problems[0].short || `${problems[0].text.charAt(0).toLowerCase()}${problems[0].text.slice(1)}`}`,
        summary: `${problems.map((p) => p.text).join('. ')}.`, detail };
    }
    const bits = [`Up in ${r.response_ms} ms`, detail.swept ? `${plural(detail.pages, 'page')} answer` : `all ${plural(detail.pages, 'page')} answered at the daily sweep`];
    bits.push(detail.sslDays == null ? 'certificate date not read' : `certificate good for ${plural(detail.sslDays, 'day')}`);
    bits.push(detail.domainDays == null ? 'domain renewal date not read' : `domain for ${plural(detail.domainDays, 'day')}`);
    return { outcome: 'ok', summary: `${bits.join(', ')}.`, detail };
  },
};
