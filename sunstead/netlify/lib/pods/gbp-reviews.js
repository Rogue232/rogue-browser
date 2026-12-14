// Pod: Google reviews. Each day, for a client whose Business Profile is connected: read the rating,
// the review count and the newest reviews, keep each review once, and draft a reply to any new one
// that has none. A draft goes to the owner's queue for approval; this pod never posts anything.
// Posting happens only in fleet-admin, on the owner's press, for that exact text.
//
// Dark until three things exist: the studio's Google sign-in in Netlify, Google's approval for the
// Business Profile API, and the client's own profile with Sunstead added as Manager.
const google = require('../stations/product/google-pull');
const replies = require('../gbp-replies');
const { DAY, plural } = require('./_util');

const DRAFT_WINDOW_DAYS = 30;   // on the first look at a profile, only recent reviews get a draft
const RATING_DROP = 0.2;        // an average that falls by this much since the last look is worth a line

const paths = (conn) => ({
  acct: String(conn.gbp_account_id).replace(/^.*?(accounts\/[^/]+)$/, '$1'),
  loc: String(conn.gbp_location_id).replace(/^.*?(locations\/[^/]+)$/, '$1'),
});
async function call(ctx, token, url, init = {}) {
  const res = await ctx.fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((body && body.error && (body.error.message || body.error.status)) || `HTTP ${res.status}`), { status: res.status });
  return body;
}

// Posts one approved reply. Used by fleet-admin only.
async function postReply(conn, reviewId, text, ctx) {
  const { acct, loc } = paths(conn);
  const token = await google.accessToken({ fetchImpl: ctx.fetch, env: ctx.env });
  return call(ctx, token, `https://mybusiness.googleapis.com/v4/${acct}/${loc}/reviews/${encodeURIComponent(reviewId)}/reply`, { method: 'PUT', body: JSON.stringify({ comment: String(text).slice(0, replies.MAX_REPLY) }) });
}

module.exports = {
  key: 'gbp.reviews',
  name: 'Google reviews',
  does: 'Reads each client\'s Google rating and newest reviews, and drafts a reply to a new review for your approval. Nothing is posted without your press.',
  watching: 'New reviews, one- and two-star reviews, and a rating that drops.',
  schedule: 'Daily at 09:00 UTC',
  every: { days: 1, hourUtc: 9 },
  thresholds: { draftWindowDays: DRAFT_WINDOW_DAYS, ratingDrop: RATING_DROP },
  postReply,
  applies: (c) => (c.profileId ? null : 'No account yet, so there is no Business Profile to read'),
  async run(c, ctx) {
    if (!google.configured(ctx.env)) return { outcome: 'dark', summary: 'The studio\'s Google sign-in isn\'t set in Netlify yet.' };
    const conn = c.google;
    if (!conn || !conn.gbp_location_id || !conn.gbp_account_id) return { outcome: 'dark', summary: 'Their Business Profile isn\'t connected: the location and account numbers aren\'t on file (Owner view → client → Google).' };
    let known;
    try { known = (await ctx.db('GET', `gbp_reviews?select=review_id,has_reply,draft_status&business_id=eq.${c.profileId}&limit=2000`)) || []; }
    catch (e) { return { outcome: 'dark', summary: 'The reviews table isn\'t there yet (run supabase/migration-finish-dec13.sql, section 10).' }; }
    const token = await ctx.once('google.token', () => google.accessToken({ fetchImpl: ctx.fetch, env: ctx.env }));
    const { acct, loc } = paths(conn);
    const body = await call(ctx, token, `https://mybusiness.googleapis.com/v4/${acct}/${loc}/reviews?pageSize=50&orderBy=updateTime%20desc`);
    const rating = body.averageRating != null ? Math.round(Number(body.averageRating) * 10) / 10 : null;
    const total = Number(body.totalReviewCount) || 0;
    const seen = new Set(known.map((k) => k.review_id));
    const first = known.length === 0;
    const cutoff = ctx.now.getTime() - DRAFT_WINDOW_DAYS * DAY;
    let fresh = 0, drafted = 0, low = 0;
    for (const rv of body.reviews || []) {
      const id = String(rv.reviewId || '').slice(0, 200);
      if (!id || seen.has(id)) continue;
      const stars = replies.starsOf(rv.starRating), hasReply = !!(rv.reviewReply && rv.reviewReply.comment);
      const when = rv.createTime || rv.updateTime || null;
      const wants = !hasReply && stars && (!first || (when && Date.parse(when) >= cutoff));
      const d = wants ? replies.draft({ stars, reviewer: rv.reviewer && rv.reviewer.displayName, business: c.business, owner: c.ownerFirstName }) : null;
      await ctx.db('POST', 'gbp_reviews?on_conflict=business_id,review_id', {
        body: { business_id: c.profileId, review_id: id, stars, reviewer: rv.reviewer && rv.reviewer.displayName ? String(rv.reviewer.displayName).slice(0, 120) : null, comment: rv.comment ? String(rv.comment).slice(0, 4000) : null, reviewed_at: when, has_reply: hasReply, draft: d ? d.text : null, draft_status: d ? 'drafted' : 'none' },
        prefer: 'resolution=ignore-duplicates,return=minimal',
      });
      if (!first) fresh += 1;
      if (d) {
        drafted += 1;
        if (stars <= 2) low += 1;
        await ctx.raise(`review:${c.profileId}:${id}`, {
          tier: stars <= 2 ? 'now' : 'today',
          title: `${c.business}: new ${stars}-star Google review, reply drafted`,
          detail: `${rv.reviewer && rv.reviewer.displayName ? `${String(rv.reviewer.displayName).slice(0, 80)} left` : 'Someone left'} ${plural(stars, 'star')}${rv.comment ? ` and wrote: "${String(rv.comment).slice(0, 300)}"` : ' with no words'}. Drafted reply: "${d.text}" Nothing is posted until you approve it.`,
        });
      }
    }
    const before = ctx.last && ctx.last.detail && ctx.last.detail.rating;
    const detail = { rating, total, fresh, drafted, firstLook: first };
    const base = `${rating == null ? 'No rating yet' : `${rating} from ${plural(total, 'review')}`}. ${first ? `First look: ${plural((body.reviews || []).length, 'review')} noted` : `${plural(fresh, 'new review')}`}${drafted ? `, ${plural(drafted, 'reply', 'replies')} drafted for your approval` : ''}.`;
    if (before != null && rating != null && before - rating >= RATING_DROP) return { outcome: 'problem', tier: 'today', title: `${c.business}: Google rating went from ${before} to ${rating}`, summary: `The average fell from ${before} to ${rating}. ${base}`, detail };
    // New reviews have their own queue items; the run itself went fine.
    return { outcome: 'ok', summary: base + (low ? ` ${plural(low, 'low review')} emailed to you at once.` : ''), detail };
  },
};
