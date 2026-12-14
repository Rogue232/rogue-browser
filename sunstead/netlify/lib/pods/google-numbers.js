// Pod: Google numbers. The daily pull of each client's GA4 visitors and Business Profile numbers
// (netlify/lib/stations/product/google-pull.js). Read-only toward Google. Dark until the studio's
// Google sign-in is set in Netlify and the client's property number is on file.
const google = require('../stations/product/google-pull');
const P = require('../../../portal/lib/plan-core.js');

module.exports = {
  key: 'google.numbers',
  name: 'Google numbers',
  does: 'Pulls each client\'s visitors from their own GA4 property and their calls, searches and review count from their Business Profile.',
  watching: 'A pull that Google refuses, which means access was removed or a number is wrong.',
  schedule: 'Daily at 08:00 UTC',
  every: { days: 1, hourUtc: 8 },
  applies: (c) => (c.profileId ? null : 'No account yet, so there is no Google connection to read'),
  async run(c, ctx) {
    if (!google.configured(ctx.env)) return { outcome: 'dark', summary: 'The studio\'s Google sign-in isn\'t set in Netlify yet (GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REFRESH_TOKEN).' };
    const conn = c.google;
    if (!conn || (!conn.ga4_property_id && !conn.gbp_location_id)) return { outcome: 'dark', summary: 'No GA4 property number or Business Profile is on file for this client (Owner view → client → Google).' };
    const token = await ctx.once('google.token', () => google.accessToken({ fetchImpl: ctx.fetch, env: ctx.env }));
    const months = [P.monthOf(ctx.now), P.addMonths(P.monthOf(ctx.now), -1)];
    const r = await google.pullOne(conn, months, { token, fetchImpl: ctx.fetch, now: ctx.now });
    const what = [conn.ga4_property_id && 'GA4', conn.gbp_location_id && 'Business Profile'].filter(Boolean).join(' and ');
    const detail = { months, ga4: !!conn.ga4_property_id, gbp: !!conn.gbp_location_id, errors: r.errors || [] };
    // Access that stopped working is flagged by the pull itself (one item per service), so this run
    // doesn't raise a second item for the same thing.
    if (!r.ok) return { outcome: 'problem', tier: 'today', raise: false, summary: `Google refused part of the pull: ${(r.errors || []).join(' · ').slice(0, 220)}.`, detail };
    return { outcome: 'ok', summary: `Pulled ${what} for this month and last.`, detail };
  },
};
