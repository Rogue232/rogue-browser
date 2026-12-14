// Google Business Profile: the stored side of the "Google profile" card.
//
// One row per business in gbp_profiles (supabase/migration-finish-dec13.sql, section 8): the details
// the client confirmed, the two things the client tells us (verification started, Sunstead added as
// Manager), and the one thing only Sunstead can say: that the Manager access is really there
// (manager_confirmed_at). portal/lib/gbp-core.js turns the row into a status and the client's words.
//
// Before the migration has run the table doesn't exist: every read answers { available: false } and
// the portal shows no card, so nothing breaks and nothing is promised.
const sb = require('./supabase');
const G = require('../../portal/lib/gbp-core.js');
const { OWNER } = require('./email');
const clientSites = require('./client-sites');
const { packs } = require('./gbp-packs');

const TABLE = 'gbp_profiles';
function missingTable(e) {
  const text = `${(e && e.message) || ''} ${(e && e.code) || ''}`;
  return !!e && (e.status === 404 || /PGRST205|42P01|does not exist|Could not find the table/i.test(text));
}

// { available, row }. A read that fails for any other reason throws.
async function read(businessId, db = sb.db) {
  try {
    const rows = await db('GET', `${TABLE}?select=*&business_id=eq.${encodeURIComponent(businessId)}`);
    return { available: true, row: (rows && rows[0]) || null };
  } catch (e) {
    if (missingTable(e)) return { available: false, row: null };
    throw e;
  }
}
async function connection(businessId, db = sb.db) {
  const rows = await db('GET', `google_connections?select=gbp_status,gbp_location_id,last_pull_at&business_id=eq.${encodeURIComponent(businessId)}`).catch(() => []);
  return (rows && rows[0]) || {};
}
async function write(businessId, patch, db = sb.db) {
  const body = { business_id: businessId, ...patch, updated_at: new Date().toISOString() };
  const rows = await db('POST', `${TABLE}?on_conflict=business_id`, { body, prefer: 'resolution=merge-duplicates,return=representation' });
  return (rows && rows[0]) || body;
}

// The pack that belongs to a client, matched by the website on their account.
function packFor(profile) {
  const site = clientSites.siteByHost(String((profile && profile.domain) || '').replace(/^https?:\/\//i, '').split('/')[0]);
  return site && packs[site.key] ? { key: site.key, ...packs[site.key] } : null;
}

// What the details form starts from: what was saved, or else what the account already holds.
async function startingDetails(profile, row, db = sb.db) {
  if (row && row.details && Object.keys(row.details).length) return row.details;
  const settings = await db('GET', `business_settings?select=hours&business_id=eq.${encodeURIComponent(profile.id)}`).catch(() => []);
  return G.prefill(profile, { hours: settings && settings[0] && settings[0].hours });
}

// The card as the client sees it. full: also the details, the pack and the links (the Google profile
// page); without it only the status line (Home).
async function clientView(profile, { full = false, db = sb.db } = {}) {
  const { available, row } = await read(profile.id, db);
  if (!available) return { available: false };
  const conn = await connection(profile.id, db);
  const status = G.status(row, conn), card = G.card(status);
  const out = { available: true, status, card, steps: G.STEPS, prefilled: !!(row && row.prefilled_by && !row.details_confirmed_at) };
  if (!full) return out;
  const r = row || {};
  out.details = await startingDetails(profile, row, db);
  out.confirmedAt = r.details_confirmed_at || null;
  out.state = { verifying: !!r.verifying_at, manager_added: !!r.manager_added_at };
  out.managerEmail = OWNER;
  out.expect = G.EXPECT; out.reviews = G.REVIEWS_RULE;
  if (card.step >= 2) out.pack = G.pack(out.details, { managerEmail: OWNER });
  if (card.done) out.links = { maps: r.maps_url || null, review: r.review_url || null, onSite: !!r.on_site_at };
  return out;
}

// The same row as the owner sees it: the status, what is missing, and whether a pack exists.
function ownerView(profile, row, conn, available) {
  if (!available) return { available: false };
  const r = row || {}, status = G.status(r, conn), d = r.details || {};
  const has = Object.keys(d).length > 0;
  const pk = packFor(profile);
  const check = has ? G.validate(d, { accountName: profile.business_name, managerEmail: OWNER }) : { warnings: [] };
  return {
    available: true, status, word: G.STATUS_WORDS[status], step: G.clientStep(status),
    details: has ? d : null, missing: has ? G.missing(d) : [], warnings: check.warnings,
    detailsConfirmedAt: r.details_confirmed_at || null, detailsConfirmedBy: r.details_confirmed_by || null, prefilledBy: r.prefilled_by || null,
    verifyingAt: r.verifying_at || null, managerAddedAt: r.manager_added_at || null,
    managerConfirmedAt: r.manager_confirmed_at || null, managerConfirmedBy: r.manager_confirmed_by || null,
    placeId: r.place_id || '', mapsUrl: r.maps_url || '', reviewUrl: r.review_url || '', onSiteAt: r.on_site_at || null,
    pulled: (conn || {}).gbp_status === 'connected', pack: pk ? { key: pk.key, business: pk.business, source: pk.source, ask: pk.ask || [], suggested: pk.suggested || {} } : null,
    managerEmail: OWNER,
  };
}

module.exports = { TABLE, read, connection, write, packFor, startingDetails, clientView, ownerView, missingTable };
