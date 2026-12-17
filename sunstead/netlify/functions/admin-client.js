// Owner view actions on one client. POST /.netlify/functions/admin-client { action, ... }
// Admins only, and every action is written to the audit log (who, what, when, outcome). Nothing here
// needs a database console: these are the day-to-day tools for running a client's plan.
//
//   grant_update      one extra small update for a month (goodwill); moves the oldest queued request in
//   revoke_override   takes a granted extra update back
//   setup             website live / domain connected (on or off), and the site address. Marking the
//                     website live is go-live: it starts the free month (netlify/lib/go-live.js)
//   preview_create    a free sales preview: who it is for, the build and plan it would cost, its link
//   preview_update    edit a preview that isn't paid yet, withdraw it, or reopen it
//   front_desk        the Front Desk line's state: not_started | setting_up | live
//   google            GA4 property ID, Business Profile location (and account) ID, or "not connected"
//   google_pull       pull this client's Google numbers now (needs the Google credentials in Netlify)
//   gbp_details       the Google profile details, filled in for the client (a draft they confirm), from
//                     the form or from the client's pack; or marked confirmed when they confirmed by email
//   gbp_links         the profile's Place ID, Maps link and review link
//   gbp_manager       "Confirm manager access": Sunstead has accepted the invite and the role is Manager
//                     (an Owner role is refused); or take the confirmation back
//   gbp_on_site       the website now links to the profile (review button, map, schema); or not
//   form_route        which form on which site belongs to this client, and where its alerts go
//   form_route_delete
//   welcome           send the welcome email again (the approved text that fits where the client is)
//   client_facts      the record the emails are filled from: how the domain is held, its renewal date,
//                     what was bought and paid (for a client who paid outside a site-made checkout)
//   intake            tick off what has arrived for the build (logo, photos, services, domain)
//   email_send        an email only the owner starts: the domain step (F3), build-only review and
//                     delivery (B2, B3), "no refund" on a cancellation before go-live (F5-D), the
//                     legacy cancellation (F5-C)
//   email_retry       "Send now" on a held or failed email, with the record as it is now
//   email_dismiss     a held email that should never go
//   report_generate   build (or rebuild) a month's report from the stored rows
//   report_note       save the note on a report (a zero month needs one before it can go out)
//   report_send       email a report (again)
//   flag_resolve      close an item in the exception queue
//   incident_close    close a site-down incident
const sb = require('../lib/supabase');
const stripe = require('../lib/stripe');
const { json, bearer, parseBody } = require('../lib/http');
const { requireAdmin } = require('../lib/admin-data');
const { audit } = require('../lib/audit');
const tiers = require('../lib/tiers');
const confirm = require('../lib/confirm');
const email = require('../lib/email');
const P = require('../../portal/lib/plan-core.js');
const valueReport = require('../lib/stations/retention/value-report');
const googlePull = require('../lib/stations/product/google-pull');
const goLive = require('../lib/go-live');
const previews = require('../lib/previews');
const mailer = require('../lib/mailer');
const triggers = require('../lib/email-triggers');
const pack = require('../lib/email-pack');
const gbp = require('../lib/gbp');
const G = require('../../portal/lib/gbp-core.js');
const cancel = require('../lib/cancel');
const agreements = require('../lib/agreements');
const dunning = require('../lib/dunning');
const legalPdf = require('../lib/legal-pdf');
const legalNotice = require('../lib/legal-notice');
const { settleFlag } = require('../lib/fleet-pods');

const STATION = 'ADMIN';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-\d{2}-01$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

async function upsert(table, conflict, row) {
  const rows = await sb.db('POST', `${table}?on_conflict=${conflict}`, { body: row, prefer: 'resolution=merge-duplicates,return=representation' });
  return rows && rows[0] ? rows[0] : row;
}

const longDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
// What marking a website live did to the client's dates, in the owner's words.
// Front Desk's monthly rate as the catalog prints it (no price is typed in this file).
const FD_RATE = (() => { const c = require('../lib/catalog'); return c.dollars(c.PLANS.front_desk.cents); })();
const GO_LIVE_WORDS = {
  set: (g) => `free month runs to ${longDay(g.trialEndsAt)}; Stripe will take the first charge that day, and it is the build-fee refund deadline`,
  line_hold: (g) => `build-fee refund deadline is ${longDay(g.trialEndsAt)}; the ${FD_RATE} stays held until the phone line is marked live`,
  already_billing: () => 'the plan was already billing in Stripe, so no dates were changed',
  no_subscription: (g) => `free month runs to ${longDay(g.trialEndsAt)} on our side; there is no Stripe subscription on file, so nothing was set in Stripe`,
  none: () => 'no paid plan, so no charge date was set',
  unchanged: (g) => (g.trialEndsAt ? `it went live on ${longDay(g.goLiveAt)}; the first-charge date stays ${longDay(g.trialEndsAt)}` : `it went live on ${longDay(g.goLiveAt)}; no dates were changed`),
};
const previewOut = (row) => previews.ownerView(row);
// What happened to an email, in the owner's words.
const EMAIL_WORDS = (r) => {
  if (!r) return 'not sent';
  if (r.status === 'sent') return 'sent';
  if (r.status === 'queued') return 'held by Fleet Pause; it goes out when sends resume';
  if (r.status === 'held') return `held, not sent (${r.missing && r.missing.length ? `missing: ${r.missing.join(', ')}` : 'see Emails on this page'})`;
  if (r.status === 'duplicate') return 'already sent for this event, so not sent again';
  if (r.status === 'waiting') return r.why || 'waiting';
  if (r.status === 'failed') return `failed (${r.error || 'the mail service refused it'})`;
  if (r.status === 'skipped') return `not sent (${r.reason})`;
  return r.why || 'not sent';
};
const OWNER_EMAILS = ['F3', 'B2', 'B3', 'F5C', 'F5D'];
const HTTPS = /^https:\/\/[^\s/]+\.[^\s]+$/i;

// The handlers. Each returns { status, body, log } where log is the audit row's kind/detail/outcome.
const ACTIONS = {
  async grant_update(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const month = MONTH.test(b.month || '') ? b.month : P.monthOf();
    const reason = clip(b.reason, 300) || 'Goodwill';
    const [row] = await sb.db('POST', 'plan_overrides', { body: { business_id: p.id, month, kind: 'extra_update', amount: 1, reason, granted_by: admin.email }, prefer: 'return=representation' });
    // If a request is waiting in the queue for a later month, it moves into this month now.
    const queued = (await sb.db('GET', `requests?select=id,title,type,allowance_month,counts_toward_allowance&account_id=eq.${p.id}&allowance_month=gt.${month}&order=created_at.asc&limit=1`).catch(() => [])) || [];
    let moved = null;
    if (queued[0] && P.countsTowardAllowance(queued[0])) {
      await sb.db('PATCH', `requests?id=eq.${queued[0].id}`, { body: { allowance_month: month }, prefer: 'return=minimal' });
      moved = { id: queued[0].id, title: queued[0].title };
    }
    return { status: 200, body: { override: row, moved }, log: { kind: 'override.granted', item: row && row.id, detail: `One extra update for ${P.monthName(month)}: ${reason}${moved ? `; "${moved.title}" moved out of the queue` : ''}` } };
  },

  async revoke_override(b) {
    if (!/^\d+$/.test(String(b.id || '')) && !UUID.test(String(b.id || ''))) return { status: 422, body: { error: 'Pick the extra update to take back.' } };
    const rows = await sb.db('PATCH', `plan_overrides?id=eq.${encodeURIComponent(b.id)}&revoked_at=is.null`, { body: { revoked_at: new Date().toISOString() }, prefer: 'return=representation' });
    if (!rows || !rows[0]) return { status: 404, body: { error: 'That extra update was already taken back.' } };
    return { status: 200, body: { override: rows[0] }, log: { kind: 'override.revoked', item: b.id, businessId: rows[0].business_id, detail: `Extra update for ${P.monthName(rows[0].month)} taken back` } };
  },

  async setup(b, admin, deps = {}) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const row = { business_id: p.id, updated_at: new Date().toISOString(), updated_by: admin.email };
    const now = new Date().toISOString();
    if (b.field === 'site_live') row.site_live_at = b.on ? now : null;
    else if (b.field === 'domain_connected') row.domain_connected_at = b.on ? now : null;
    else if (b.field !== 'site_url') return { status: 422, body: { error: 'Unknown setup step.' } };
    if (b.site_url !== undefined) {
      const url = clip(b.site_url, 200);
      if (url && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url)) return { status: 422, body: { error: 'The site address should start with https://' } };
      row.site_url = url || null;
    }
    // Go-live is a money action: it starts the free month. The date is set on the Stripe subscription
    // first and saved here second, so a Stripe refusal leaves nothing half done. Doing it twice is
    // safe: a site that already has its go-live date keeps it.
    let golive = null;
    if (b.field === 'site_live' && b.on) {
      if (!('go_live_at' in p)) {
        return { status: 409, body: { error: 'Run supabase/migration-finish-dec13.sql in Supabase first: going live needs the go-live date column. Nothing was changed.' }, log: { kind: 'setup.go_live', outcome: 'gated', detail: 'Go-live refused: migration-finish-dec13.sql has not been run' } };
      }
      try {
        golive = await goLive.anchor(p, { save: (patch) => sb.updateProfile(p.id, patch) });
      } catch (e) {
        console.error('go-live', e.message);
        const msg = e.code === 'save_failed'
          ? 'The go-live date couldn\'t be saved, so the website was NOT marked live. Press Mark live again: it is safe to repeat.'
          : 'Stripe didn\'t accept the first-charge date, so the website was NOT marked live and nothing changed. Try again in a moment.';
        return { status: 502, body: { error: msg }, log: { kind: 'setup.go_live', outcome: 'failed', detail: `Go-live stopped: ${e.message}` } };
      }
    }
    const saved = await upsert('client_setup', 'business_id', row);
    // The approved site-live email (F4), once per client, filled from the dates just set. A missing
    // fact (no site address, no first name) holds it and flags it; it never blocks going live.
    let mailed = null;
    if (golive && golive.anchored) {
      const fresh = (await sb.getProfile(p.id).catch(() => null)) || p;
      mailed = await triggers.siteLive(fresh, { setup: saved, sendEmail: deps.sendEmail }).catch((e) => ({ status: 'failed', error: e.message }));
    }
    let what = b.field === 'site_live' ? `Website ${b.on ? 'marked live' : 'marked not live'}` : b.field === 'domain_connected' ? `Domain ${b.on ? 'marked connected' : 'marked not connected'}` : 'Site address saved';
    if (golive) what += `; ${GO_LIVE_WORDS[golive.billing](golive)}`;
    if (mailed) what += `; site-live email: ${EMAIL_WORDS(mailed)}`;
    if (b.field === 'site_live' && !b.on && p.go_live_at) what += '; the go-live date and first-charge date stay as they were';
    return { status: 200, body: { setup: saved, golive: golive && { ...golive, message: GO_LIVE_WORDS[golive.billing](golive), email: mailed && { status: mailed.status, message: EMAIL_WORDS(mailed) } } }, log: { kind: golive && golive.anchored ? 'setup.go_live' : 'setup.changed', detail: what } };
  },

  async front_desk(b, admin, deps) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    if (!['not_started', 'setting_up', 'live'].includes(b.status)) return { status: 422, body: { error: 'Pick the line\'s state.' } };
    if (b.status === 'live' && P.tier(p) !== 'front_desk') return { status: 422, body: { error: 'Only a Front Desk client has a phone line.' } };
    const row = { business_id: p.id, front_desk_status: b.status, front_desk_live_at: b.status === 'live' ? new Date().toISOString() : null, updated_at: new Date().toISOString(), updated_by: admin.email };
    const saved = await upsert('client_setup', 'business_id', row);
    // Front Desk has no free month: its checkout holds the monthly rate on a trial until the line goes live.
    // Marking the line live ends that trial, so billing starts today. A failure is shown, never hidden.
    let billing = null;
    if (b.status === 'live' && p.stripe_subscription_id) {
      try {
        const key = process.env.STRIPE_SECRET_KEY;
        const sub = await stripe.stripeRequest('GET', `subscriptions/${encodeURIComponent(p.stripe_subscription_id)}`, null, key);
        if (sub && sub.status === 'trialing') {
          await stripe.stripeRequest('POST', `subscriptions/${encodeURIComponent(p.stripe_subscription_id)}`, { trial_end: 'now', proration_behavior: 'none' }, key);
          billing = 'started';
        } else billing = 'already';
      } catch (e) {
        console.error('front desk billing start', e.message);
        billing = 'failed';
      }
    }
    // The site-live email states the phone billing: it goes once the line is live and Stripe has dated
    // the next charge (the webhook and the scheduled run ask again; it is sent once).
    if (b.status === 'live' && p.go_live_at) await triggers.siteLive(p, { setup: saved, sendEmail: deps && deps.sendEmail }).catch(() => {});
    const note = billing === 'started' ? `; ${FD_RATE} billing started today` : billing === 'failed' ? '; billing could NOT be started in Stripe: end the trial by hand' : '';
    return { status: 200, body: { setup: saved, billing }, log: { kind: 'frontdesk.status', detail: `Front Desk line: ${b.status.replace('_', ' ')}${note}` } };
  },

  async google(b) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const row = { business_id: p.id, updated_at: new Date().toISOString() };
    const ga4 = clip(b.ga4_property_id, 40).replace(/^properties\//, '');
    const gbp = clip(b.gbp_location_id, 60).replace(/^locations\//, '');
    const acct = clip(b.gbp_account_id, 60).replace(/^accounts\//, '');
    if (/^G-[A-Z0-9]{6,14}$/i.test(ga4)) return { status: 422, body: { error: 'That is the tag ID (it starts with G-), which goes on the website. The property ID is a number: in Google Analytics, Admin → Property details, top right.', fields: { ga4_property_id: 'This is the tag ID. The property ID is a number.' } } };
    if (ga4 && !/^\d{6,15}$/.test(ga4)) return { status: 422, body: { error: 'A GA4 property ID is a number, like 412345678.', fields: { ga4_property_id: 'Numbers only' } } };
    if (gbp && !/^\d{6,25}$/.test(gbp)) return { status: 422, body: { error: 'A Business Profile location ID is a number.', fields: { gbp_location_id: 'Numbers only' } } };
    if (acct && !/^\d{6,25}$/.test(acct)) return { status: 422, body: { error: 'A Business Profile account ID is a number.', fields: { gbp_account_id: 'Numbers only' } } };
    const prev = ((await sb.db('GET', `google_connections?select=*&business_id=eq.${p.id}`).catch(() => [])) || [])[0] || {};
    if (b.ga4_property_id !== undefined) {
      row.ga4_property_id = ga4 || null;
      // A new ID waits for the first successful pull before it counts as connected.
      row.ga4_status = !ga4 ? 'not_connected' : ga4 === prev.ga4_property_id && prev.ga4_status === 'connected' ? 'connected' : 'pending';
    }
    if (b.gbp_location_id !== undefined) {
      row.gbp_location_id = gbp || null;
      row.gbp_status = !gbp ? 'not_connected' : gbp === prev.gbp_location_id && prev.gbp_status === 'connected' ? 'connected' : 'pending';
    }
    if (b.gbp_account_id !== undefined) row.gbp_account_id = acct || null;
    const saved = await upsert('google_connections', 'business_id', row);
    return { status: 200, body: { google: saved }, log: { kind: 'google.ids', target: [ga4 && `ga4:${ga4}`, gbp && `gbp:${gbp}`].filter(Boolean).join(' '), detail: `Google IDs saved (GA4 ${row.ga4_status || prev.ga4_status || 'not_connected'}, Business Profile ${row.gbp_status || prev.gbp_status || 'not_connected'})` } };
  },

  // The Google profile card (portal/lib/gbp-core.js). The owner can fill the details in for a client,
  // but only two things move the card: the client confirming them, and Sunstead confirming its access.
  async gbp_details(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const cur = await gbp.read(p.id);
    if (!cur.available) return { status: 409, body: { error: 'Run supabase/migration-finish-dec13.sql first: the Google profile table doesn\'t exist yet.' } };
    const pk = gbp.packFor(p);
    if (b.from_pack && !pk) return { status: 422, body: { error: 'There is no pack for this client\'s website.' } };
    const input = b.from_pack ? pk.details : b.details;
    const managed = !!(cur.row && cur.row.manager_confirmed_at);
    if (b.from_pack && cur.row && cur.row.details && Object.keys(cur.row.details).length) return { status: 409, body: { error: 'Details are already saved for this client. Edit them instead: starting from the pack would overwrite what is there.' } };
    // A draft: only what is filled in is checked. The client confirming it checks everything.
    const v = G.validate(input, { managerEmail: email.OWNER, accountName: p.business_name, final: !!b.confirmed || managed });
    if (!v.ok) return { status: 422, body: { error: (b.confirmed || managed) ? `These details aren't complete yet: ${G.missing(input).join(', ') || 'see the fields'}.` : 'Please fix the highlighted fields.', fields: v.errors } };
    const now = new Date().toISOString();
    const patch = { details: v.clean, prefilled_by: admin.email, updated_by: admin.email };
    // "Confirmed" here means the client confirmed these exact details to the owner outside the portal.
    if (b.confirmed && !managed) { patch.details_confirmed_at = now; patch.details_confirmed_by = `${admin.email} (confirmed with the client)`; }
    // A changed draft needs the client's Confirm again. Once Sunstead manages the profile, a change here
    // is a correction to the record (the client asked for it as a change request), so the step stays done.
    else if (cur.row && cur.row.details_confirmed_at && !cur.row.manager_confirmed_at && JSON.stringify(cur.row.details) !== JSON.stringify(v.clean)) { patch.details_confirmed_at = null; patch.details_confirmed_by = null; }
    const row = await gbp.write(p.id, patch);
    const what = managed ? 'corrected; the profile is already managed, so the client\'s card stays on "Done"' : b.confirmed ? 'saved and marked confirmed with the client' : b.from_pack ? `started from the ${pk.business} pack` : 'saved as a draft for the client to confirm';
    return { status: 200, body: { gbp: gbp.ownerView(p, row, await gbp.connection(p.id), true) }, log: { kind: 'gbp.details', detail: `Google profile details ${what}${v.warnings.length ? `. To check: ${v.warnings.join(' ')}` : ''}` } };
  },

  async gbp_links(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const cur = await gbp.read(p.id);
    if (!cur.available) return { status: 409, body: { error: 'Run supabase/migration-finish-dec13.sql first: the Google profile table doesn\'t exist yet.' } };
    const place = clip(b.place_id, 200), maps = clip(b.maps_url, 500), review = clip(b.review_url, 500);
    const google = /^https:\/\/([a-z0-9-]+\.)*(google\.com|goo\.gl|g\.page|g\.co)\//i;
    if (place && !/^[A-Za-z0-9_-]{20,200}$/.test(place)) return { status: 422, body: { error: 'A Place ID is one run of letters, numbers, dashes and underscores, usually starting with ChIJ.', fields: { place_id: 'Not a Place ID' } } };
    if (maps && !google.test(maps)) return { status: 422, body: { error: 'Paste the profile\'s link from Google Maps (it starts with https:// and is a Google address).', fields: { maps_url: 'Not a Google link' } } };
    if (review && !google.test(review)) return { status: 422, body: { error: 'Paste the review link from the profile ("Ask for reviews"). It is a Google address.', fields: { review_url: 'Not a Google link' } } };
    const patch = { place_id: place || null, maps_url: maps || null, review_url: review || null, updated_by: admin.email };
    // "Live on site" can't outlive the links it stands for.
    if (!maps && !review && cur.row && cur.row.on_site_at) patch.on_site_at = null;
    const row = await gbp.write(p.id, patch);
    return { status: 200, body: { gbp: gbp.ownerView(p, row, await gbp.connection(p.id), true) }, log: { kind: 'gbp.links', target: place || null, detail: `Google profile links saved (${[place && 'Place ID', maps && 'Maps link', review && 'review link'].filter(Boolean).join(', ') || 'all cleared'})` } };
  },

  async gbp_manager(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const cur = await gbp.read(p.id);
    if (!cur.available) return { status: 409, body: { error: 'Run supabase/migration-finish-dec13.sql first: the Google profile table doesn\'t exist yet.' } };
    if (b.on === false) {
      const row = await gbp.write(p.id, { manager_confirmed_at: null, manager_confirmed_by: null, on_site_at: null, updated_by: admin.email });
      return { status: 200, body: { gbp: gbp.ownerView(p, row, await gbp.connection(p.id), true) }, log: { kind: 'gbp.manager_unconfirmed', detail: 'Manager access confirmation taken back; the client\'s card returns to "Verify with Google"' } };
    }
    // The role is asked for in words and checked here: Sunstead manages a profile, it never owns one.
    if (b.role === 'owner') return { status: 422, body: { error: 'Not confirmed. Sunstead is never an Owner of a client\'s profile. Ask the client to change the access to Manager (Business Profile settings → People and access), then confirm here.', code: 'owner_role' }, log: { kind: 'gbp.manager_refused', outcome: 'refused', detail: 'Refused: the role on the profile is Owner, and Sunstead may only be a Manager' } };
    if (b.role !== 'manager') return { status: 422, body: { error: 'Say which access Google shows for the studio account: Manager or Owner.' } };
    if (!cur.row || !cur.row.details_confirmed_at) return { status: 409, body: { error: 'The details aren\'t confirmed yet. The client confirms them in their portal, or you mark them confirmed here once they have told you.' } };
    if (cur.row.manager_confirmed_at) return { status: 200, body: { gbp: gbp.ownerView(p, cur.row, await gbp.connection(p.id), true), already: true } };
    const row = await gbp.write(p.id, { manager_confirmed_at: new Date().toISOString(), manager_confirmed_by: admin.email, updated_by: admin.email });
    return { status: 200, body: { gbp: gbp.ownerView(p, row, await gbp.connection(p.id), true) }, log: { kind: 'gbp.manager_confirmed', detail: `Manager access confirmed by ${admin.email}: invite accepted, role is Manager. The client's card now says "Done, we're managing it"${cur.row.manager_added_at ? '' : ' (the client had not pressed "I\'ve added Sunstead" in the portal)'}` } };
  },

  async gbp_on_site(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const cur = await gbp.read(p.id);
    if (!cur.available) return { status: 409, body: { error: 'Run supabase/migration-finish-dec13.sql first: the Google profile table doesn\'t exist yet.' } };
    const r = cur.row || {}, conn = await gbp.connection(p.id);
    if (b.on !== false) {
      if (G.clientStep(G.status(r, conn)) !== 3 || G.status(r, conn) === 'access_lost') return { status: 409, body: { error: 'Confirm manager access first: the website can\'t be said to link to a profile we don\'t manage yet.' } };
      if (!r.maps_url && !r.review_url) return { status: 409, body: { error: 'Save the profile\'s Maps link or review link first: those are what the website links to.' } };
    }
    const row = await gbp.write(p.id, { on_site_at: b.on === false ? null : (r.on_site_at || new Date().toISOString()), updated_by: admin.email });
    return { status: 200, body: { gbp: gbp.ownerView(p, row, conn, true) }, log: { kind: b.on === false ? 'gbp.off_site' : 'gbp.on_site', detail: b.on === false ? 'Marked: the website no longer links to the Google profile' : 'Marked: the website links to the Google profile (review button, map or schema applied by hand)' } };
  },

  async google_pull(b) {
    if (!googlePull.configured()) return { status: 409, body: { error: 'Google credentials aren\'t set in Netlify yet, so nothing can be pulled. The IDs are saved and will be used once they are.' }, log: { kind: 'google.pull', outcome: 'gated', detail: 'Google credentials not set' } };
    const conn = ((await sb.db('GET', `google_connections?select=*&business_id=eq.${b.business_id}`)) || [])[0];
    if (!conn || (!conn.ga4_property_id && !conn.gbp_location_id)) return { status: 422, body: { error: 'Add a GA4 property ID or a Business Profile location ID first.' } };
    const token = await googlePull.accessToken({});
    const months = [P.monthOf(), P.addMonths(P.monthOf(), -1)];
    const r = await googlePull.pullOne(conn, months, { token, fetchImpl: fetch, now: new Date() });
    return { status: r.ok ? 200 : 502, body: r.ok ? { ok: true } : { error: r.errors.join(' · ') }, log: null }; // pullOne writes its own audit row
  },

  async form_route(b, admin) {
    const formName = clip(b.form_name, 120);
    if (!/^[a-z0-9][a-z0-9_-]{1,119}$/i.test(formName)) return { status: 422, body: { error: 'The form name is the name Netlify shows for the form, like carone-quote.', fields: { form_name: 'Letters, numbers and dashes' } } };
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const alert = clip(b.alert_email, 200).toLowerCase();
    if (alert && !EMAIL.test(alert)) return { status: 422, body: { error: 'Enter the email address the lead alerts go to.', fields: { alert_email: 'Enter a valid email' } } };
    const site = clip(b.site_url, 200);
    // The consent line printed under the form's submit button, word for word: lead-record stores it with
    // every real lead from this form as that person's consent record (surface 'form').
    const consentLine = clip(b.consent_line, 300).replace(/\s+/g, ' ');
    const row = { form_name: formName, business_id: p.id, business_name: p.business_name || null, site_url: site || null, alert_email: alert || null, is_test: !!b.is_test, active: b.active !== false, consent_line: consentLine || null, updated_at: new Date().toISOString() };
    const saved = await upsert('form_routes', 'form_name', row);
    return { status: 200, body: { route: saved }, log: { kind: 'form_route.saved', target: formName, detail: `${formName}${row.is_test ? ' (test)' : ''} → ${alert || 'no alert address'}${consentLine ? ' · consent line set' : ''}` } };
  },

  async form_route_delete(b) {
    const formName = clip(b.form_name, 120);
    if (!formName) return { status: 422, body: { error: 'Pick the form first.' } };
    const rows = await sb.db('DELETE', `form_routes?form_name=eq.${encodeURIComponent(formName)}`, { prefer: 'return=representation' });
    const gone = rows && rows[0];
    return { status: 200, body: { deleted: formName }, log: { kind: 'form_route.deleted', target: formName, businessId: gone && gone.business_id, detail: formName } };
  },

  async welcome(b, admin, deps) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    if (!p.email) return { status: 422, body: { error: 'This client has no email address.' } };
    // The approved text that fits where they are: no plan → the account-ready email; a live launch
    // client → the site-live email again; a grandfathered plan → the legacy "plan is active" email.
    // Pressing the button is its own event, so it sends even though the first one went.
    const again = `again:${p.id}:${Date.now()}`;
    const { PLANS } = require('../lib/catalog');
    let r, which;
    if (!P.isActive(p)) { which = 'welcomeFree'; r = await mailer.send('welcomeFree', { to: p.email, fields: { first: p.owner_first_name, business_suffix: pack.businessSuffix(p.business_name) }, eventKey: again, businessId: p.id, sendEmail: deps.sendEmail }); }
    else if (PLANS[p.plan] && PLANS[p.plan].legacy) { which = 'welcomePaid'; r = await mailer.send('welcomePaid', { to: p.email, fields: { first: p.owner_first_name, plan: P.planName(p) }, eventKey: again, businessId: p.id, sendEmail: deps.sendEmail }); }
    else if (p.go_live_at) {
      // The site-live email states the first charge as a date ahead. Once that date has passed it no longer fits.
      if (P.tier(p) !== 'front_desk' && !(p.trial_ends_at && Date.parse(p.trial_ends_at) > Date.now())) {
        return { status: 409, body: { error: 'Their free month has ended, so the site-live email no longer fits. Nothing was sent.' }, log: { kind: 'email.welcome', target: p.email, outcome: 'gated', detail: 'Site-live email not sent again: the first charge date has passed' } };
      }
      which = 'F4'; r = await triggers.fire('F4', p, { eventKey: again, sendEmail: deps.sendEmail });
    }
    else return { status: 409, body: { error: 'This client has paid and isn\'t live yet. Their next email is the site-live one, sent when you mark the website live.' }, log: { kind: 'email.welcome', target: p.email, outcome: 'gated', detail: 'Nothing to send again before go-live' } };
    const ok = r.status === 'sent' || r.status === 'queued';
    return { status: ok ? 200 : 409, body: ok ? { sent: r.status === 'sent', held: r.status === 'queued', template: which } : { error: `That email was ${EMAIL_WORDS(r)}.` }, log: { kind: 'email.welcome', target: p.email, outcome: r.status === 'sent' ? 'done' : r.status === 'queued' ? 'held' : 'gated', detail: `${mailer.label(which)}: ${EMAIL_WORDS(r)}` } };
  },

  // The record the emails are filled from. Every field is optional; only what is sent is changed.
  async client_facts(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    if (!('domain_hold' in p)) return { status: 409, body: { error: 'Run supabase/migration-finish-dec13.sql in Supabase first. Nothing was changed.' }, log: { kind: 'client.facts', outcome: 'gated', detail: 'Refused: migration-finish-dec13.sql has not been run' } };
    const patch = {}, setup = {}, said = [];
    if (b.domain !== undefined) {
      const d = clip(b.domain, 120).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (d && !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(d)) return { status: 422, body: { error: 'Enter the domain on its own, like example.com.', fields: { domain: 'Like example.com' } } };
      patch.domain = d || null; said.push(`domain ${d || 'cleared'}`);
    }
    if (b.domain_hold !== undefined) {
      if (b.domain_hold && !['client_owned', 'sunstead_registered', 'transferred_in', 'none'].includes(b.domain_hold)) return { status: 422, body: { error: 'Pick how the domain is held.', fields: { domain_hold: 'Pick one' } } };
      patch.domain_hold = b.domain_hold || null; said.push(`domain held: ${b.domain_hold || 'not recorded'}`);
    }
    if (b.build_type !== undefined) {
      if (b.build_type && !pack.BUILD_TYPES.includes(b.build_type)) return { status: 422, body: { error: 'Pick the build.', fields: { build_type: 'Pick one' } } };
      patch.build_type = b.build_type || null; said.push(`build: ${b.build_type || 'not recorded'}`);
    }
    for (const [key, words] of [['build_fee_dollars', 'build fee paid'], ['setup_fee_dollars', 'setup fee paid']]) {
      if (b[key] === undefined) continue;
      const raw = String(b[key]).trim().replace(/^\$/, '').replace(/,/g, '');
      if (raw && !/^\d{1,6}(\.\d{1,2})?$/.test(raw)) return { status: 422, body: { error: 'Enter the amount in dollars, like 950.', fields: { [key]: 'Like 950' } } };
      patch[key.replace('_dollars', '_cents')] = raw ? Math.round(Number(raw) * 100) : null; said.push(`${words}: ${raw ? pack.money(Math.round(Number(raw) * 100)) : 'not recorded'}`);
    }
    if (b.build_fee_paid_on !== undefined) {
      const d = clip(b.build_fee_paid_on, 10);
      if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))) return { status: 422, body: { error: 'Enter the date the build fee was paid.', fields: { build_fee_paid_on: 'A date' } } };
      patch.build_fee_paid_at = d ? `${d}T17:00:00.000Z` : null; said.push(`build fee paid on ${d || 'not recorded'}`);
    }
    if (b.domain_renews_on !== undefined) {
      const d = clip(b.domain_renews_on, 10);
      if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))) return { status: 422, body: { error: 'Enter the date the domain renews.', fields: { domain_renews_on: 'A date' } } };
      setup.domain_renews_at = d || null; said.push(`domain renews ${d || 'not recorded'}`);
    }
    for (const [key, col, words] of [['review_url', 'review_url', 'review link'], ['files_url', 'files_url', 'files link'], ['dns_guide_url', 'dns_guide_url', 'domain guide']]) {
      if (b[key] === undefined) continue;
      const u = clip(b[key], 300);
      if (u && !HTTPS.test(u)) return { status: 422, body: { error: 'That link should start with https://', fields: { [key]: 'Start with https://' } } };
      setup[col] = u || null; said.push(`${words} ${u ? 'saved' : 'cleared'}`);
    }
    if (!said.length) return { status: 422, body: { error: 'Nothing to save.' } };
    if (Object.keys(patch).length) await sb.updateProfile(p.id, patch);
    let savedSetup = null;
    if (Object.keys(setup).length) savedSetup = await upsert('client_setup', 'business_id', { business_id: p.id, ...setup, updated_at: new Date().toISOString(), updated_by: admin.email });
    return { status: 200, body: { profile: { ...p, ...patch }, setup: savedSetup }, log: { kind: 'client.facts', detail: said.join('; ') } };
  },

  // What has arrived for the build. The "still need a few things" email (F2) reads this two days
  // after the payment email, so tick things off as they come in.
  async intake(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    if (!['logo', 'photos', 'services', 'domain'].includes(b.item)) return { status: 422, body: { error: 'Pick what arrived.' } };
    const [cur] = (await sb.db('GET', `client_setup?select=*&business_id=eq.${p.id}`).catch(() => [])) || [];
    if (cur && !('intake' in cur)) return { status: 409, body: { error: 'Run supabase/migration-finish-dec13.sql in Supabase first. Nothing was changed.' } };
    const intake = { ...((cur && cur.intake) || {}) };
    if (b.on) intake[b.item] = new Date().toISOString(); else delete intake[b.item];
    const saved = await upsert('client_setup', 'business_id', { business_id: p.id, intake, updated_at: new Date().toISOString(), updated_by: admin.email });
    return { status: 200, body: { setup: saved }, log: { kind: 'client.intake', detail: `${b.item} ${b.on ? 'received' : 'marked not received'}` } };
  },

  // An email only the owner starts. Each is the approved text, filled from the record; a missing
  // fact holds it and says which.
  async email_send(b, admin, deps) {
    if (!OWNER_EMAILS.includes(b.template)) return { status: 422, body: { error: 'Pick the email to send.' } };
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const [setup] = (await sb.db('GET', `client_setup?select=*&business_id=eq.${p.id}`).catch(() => [])) || [];
    let eventKey = `${b.template.toLowerCase()}:${p.id}`, kept = null;
    if (b.template === 'F3') {
      // The domain step moves a live domain: the client's existing records (their email above all)
      // must be copied into our zone first. The owner says so here, every time.
      if (b.dns_copied !== true) return { status: 422, body: { error: 'Confirm that their existing DNS records, including email (MX), are copied into our zone first.', fields: { dns_copied: 'Confirm this first' } } };
      if (!setup || !setup.dns_guide_url) return { status: 422, body: { error: 'Save the link to the registrar guide first (Record, below).', fields: { dns_guide_url: 'Add the guide link' } } };
      await upsert('client_setup', 'business_id', { business_id: p.id, dns_copied_at: new Date().toISOString(), updated_at: new Date().toISOString(), updated_by: admin.email });
    }
    if (b.template === 'F5C' || b.template === 'F5D') {
      if (!p.cancelled_at) return { status: 409, body: { error: 'This client has not cancelled, so there is nothing to confirm.' } };
      eventKey = triggers.cancelKey(p);
      if (b.template === 'F5D') {
        if (p.go_live_at) return { status: 409, body: { error: 'This client went live, so the before-go-live confirmation does not fit. Their confirmation is on the Emails list.' } };
        kept = { no_refund: b.no_refund === true };
      } else eventKey = `legacy-${triggers.cancelKey(p)}`;
    }
    const r = await triggers.fire(b.template, p, { eventKey, kept, sendEmail: deps.sendEmail, setup: setup || null });
    const ok = r.status === 'sent' || r.status === 'queued';
    return { status: ok ? 200 : 409, body: ok ? { status: r.status, message: `${mailer.label(b.template)}: ${EMAIL_WORDS(r)}.` } : { error: `${mailer.label(b.template)} was ${EMAIL_WORDS(r)}.`, missing: r.missing || null },
      log: { kind: 'email.owner_send', target: p.email, outcome: r.status === 'sent' ? 'done' : r.status === 'queued' || r.status === 'held' ? 'held' : 'gated', detail: `${mailer.label(b.template)}: ${EMAIL_WORDS(r)}` } };
  },

  // "Send now" on a held or failed email: the same event, filled from the record as it is now.
  async email_retry(b, admin, deps) {
    if (!UUID.test(String(b.id || ''))) return { status: 422, body: { error: 'Pick the email first.' } };
    const [row] = (await sb.db('GET', `email_sends?select=*&id=eq.${b.id}`)) || [];
    if (!row) return { status: 404, body: { error: 'That email is no longer on the list.' } };
    if (!['held', 'failed'].includes(row.status)) return { status: 409, body: { error: 'That email has already gone (or was dismissed).' } };
    const r = await triggers.retry(row, { sendEmail: deps.sendEmail });
    const ok = r.status === 'sent' || r.status === 'queued';
    return { status: ok ? 200 : 409, body: ok ? { status: r.status, message: `${mailer.label(row.template)}: ${EMAIL_WORDS(r)}.` } : { error: `${mailer.label(row.template)} was ${EMAIL_WORDS(r)}.`, missing: r.missing || null },
      log: { kind: 'email.retry', item: row.id, businessId: row.business_id, target: row.to_email, outcome: r.status === 'sent' ? 'done' : ok || r.status === 'held' ? 'held' : 'gated', detail: `${mailer.label(row.template)}: ${EMAIL_WORDS(r)}` } };
  },

  async email_dismiss(b, admin) {
    if (!UUID.test(String(b.id || ''))) return { status: 422, body: { error: 'Pick the email first.' } };
    const row = await mailer.dismiss(b.id, admin.email);
    if (!row) return { status: 409, body: { error: 'That email has already gone (or was dismissed).' } };
    return { status: 200, body: { dismissed: row.id }, log: { kind: 'email.dismissed', item: row.id, businessId: row.business_id, target: row.to_email, detail: `${mailer.label(row.template)} dismissed: it will not be sent` } };
  },

  async report_generate(b, admin) {
    const p = await sb.getProfile(b.business_id);
    if (!p) return { status: 404, body: { error: 'That client no longer exists.' } };
    const month = MONTH.test(b.month || '') ? b.month : P.lastMonth();
    if (month > P.monthOf()) return { status: 422, body: { error: 'That month hasn\'t started yet.' } };
    const report = await valueReport.generate(p, month, { actor: admin.email });
    return { status: 200, body: { report }, log: null }; // generate writes its own audit row
  },

  async report_note(b, admin) {
    if (!UUID.test(String(b.report_id || ''))) return { status: 422, body: { error: 'Pick a report first.' } };
    const note = clip(b.note, 1200);
    if (!note) return { status: 422, body: { error: 'Write what is being changed first.', fields: { note: 'Write a note' } } };
    const [report] = (await sb.db('GET', `value_reports?select=*&id=eq.${b.report_id}`)) || [];
    if (!report) return { status: 404, body: { error: 'That report no longer exists.' } };
    if (report.status === 'sent') return { status: 409, body: { error: 'This report has already gone out. Notes can be added before it is sent.' } };
    const data = { ...(report.data || {}), note };
    const status = report.status === 'needs_note' ? 'ready' : report.status;
    const [saved] = await sb.db('PATCH', `value_reports?id=eq.${report.id}`, { body: { note, data, status }, prefer: 'return=representation' });
    await sb.db('PATCH', `risk_flags?kind=eq.report_needs_note&source_id=eq.${report.id}&resolved_at=is.null`, { body: { resolved_at: new Date().toISOString(), resolved_by: admin.email }, prefer: 'return=minimal' }).catch(() => {});
    return { status: 200, body: { report: saved }, log: { kind: 'report.note', item: report.id, businessId: report.business_id, detail: `Note added to the ${P.monthName(report.month)} report` } };
  },

  async report_send(b, admin, deps) {
    if (!UUID.test(String(b.report_id || ''))) return { status: 422, body: { error: 'Pick a report first.' } };
    const [report] = (await sb.db('GET', `value_reports?select=*&id=eq.${b.report_id}`)) || [];
    if (!report) return { status: 404, body: { error: 'That report no longer exists.' } };
    const p = await sb.getProfile(report.business_id);
    const r = await valueReport.deliver(report, p, deps, { actor: admin.email, force: true });
    const words = { done: 'Report emailed.', held: 'Report held by Fleet Pause; it goes out when sends resume.', dry_run: 'Report emails are off (REPORTS_EMAIL is not on), so it was stored and not emailed.', gated: 'This zero month needs a note before it can go out.', failed: 'The email didn\'t send.' };
    const ok = ['done', 'held', 'dry_run'].includes(r.outcome);
    return { status: ok ? 200 : r.outcome === 'gated' ? 409 : 502, body: ok ? { outcome: r.outcome, message: words[r.outcome] } : { error: words[r.outcome] || 'That didn\'t send.' }, log: null }; // deliver writes its own audit row
  },

  // ---- legal records (Dec 17, 2026)
  // One client's full agreement history as a PDF: every agreement, cancellation and notice on record.
  async agreement_history(b, admin) {
    const profile = await sb.getProfile(b.business_id);
    if (!profile) return { status: 404, body: { error: 'That client was not found.' } };
    let h;
    try { h = await agreements.history(profile.id); }
    catch (e) { return { status: 409, body: { error: 'The agreement log starts once supabase/migration-legal-dec17.sql has run.' } }; }
    const buf = legalPdf.agreementHistory({ client: { id: profile.id, business: profile.business_name, email: profile.email }, agreements: h.agreements, notices: h.notices, generatedBy: admin.email });
    const slug = String(profile.business_name || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'client';
    return { status: 200, body: { pdf: buf.toString('base64'), filename: `agreement-history-${slug}.pdf`, entries: h.agreements.length, notices: h.notices.length },
      log: { kind: 'legal.history_exported', item: profile.id, businessId: profile.id, detail: `Agreement history exported as a PDF (${h.agreements.length} entries, ${h.notices.length} notices)` } };
  },
  // The terms-change notice, word for word, for everyone it would go to. Sends nothing.
  async legal_notice_draft() {
    const d = await legalNotice.draft();
    return { status: 200, body: { notice: { available: d.available, key: d.key, version: d.version, effectiveIfSentToday: d.effectiveIfSentToday, sent: d.sent, emails: d.emails } }, log: null };
  },
  async legal_notice_send(b, admin) {
    const d = await legalNotice.draft();
    if (!d.available) return { status: 409, body: { error: 'Run supabase/migration-legal-dec17.sql first: the record of who was sent the notice lives there.' } };
    const ready = d.emails.filter((e) => e.ok);
    if (!ready.length) return { status: 409, body: { error: d.emails.length ? 'Every remaining notice is missing a field (a first name). Fix those and try again.' : 'Everyone with an active plan has already been sent this notice.' } };
    const ask = confirm.need(b, `This emails the terms change notice to ${ready.length} ${ready.length === 1 ? 'client' : 'clients'} now: ${ready.map((e) => e.business).slice(0, 8).join(', ')}${ready.length > 8 ? ' and more' : ''}. It tells them the new Terms and Privacy Policy apply to them on ${pack.day(`${d.effectiveIfSentToday}T12:00:00Z`)}. It can't be unsent, and each client gets it once.`, ['legal_notice_send', d.key, ready.length]);
    if (ask) return { status: 409, body: ask, log: null };
    const out = await legalNotice.send({ by: admin.email });
    return { status: 200, body: { result: out }, log: { kind: 'legal.notice_sent', item: d.key, detail: `Terms change notice: ${out.sent} sent, ${out.held} held, ${out.failed} failed` } };
  },

  // ---- cancelling on a client's behalf (Dec 17, 2026). Both restate first and wait for the second press.
  // A cancellation the client sent by email: the owner records it and it runs exactly as the button
  // in their account would (today inside the free month, otherwise at the end of the paid period).
  async email_cancel(b, admin, deps) {
    const via = deps && deps.stripeRequest ? { stripe: deps.stripeRequest } : {};
    const profile = await sb.getProfile(b.business_id);
    if (!profile) return { status: 404, body: { error: 'That client was not found.' } };
    const received = /^\d{4}-\d{2}-\d{2}$/.test(String(b.received_on || '')) ? b.received_on : null;
    if (!received) return { status: 422, body: { error: 'Enter the date their email arrived.' } };
    if (Date.parse(`${received}T00:00:00Z`) > Date.now() + 86400000) return { status: 422, body: { error: 'That date is in the future.' } };
    const note = String(b.note || '').trim().slice(0, 500);
    const seen = await cancel.look(profile, via);
    if (seen.error === 'no_plan') return { status: 409, body: { error: 'This client has no plan with a subscription to cancel.' } };
    if (seen.error) return { status: 502, body: { error: 'Stripe could not be reached, so nothing was cancelled. Try again in a minute.' } };
    const { sub, what } = seen;
    if (!what.can) return { status: 409, body: { error: what.why || 'This plan can\'t be cancelled right now.' } };
    const name = profile.business_name || profile.email;
    const ask = confirm.need(b, `This cancels ${name}'s plan from their email of ${received}. ${what.mode === 'now' ? 'It stops today.' : `It runs to ${what.endsOn}, then stops.`} They get the cancellation confirmation email, and it is logged in their agreement history as an email reply. No refund is issued by this press.`, ['email_cancel', profile.id, received]);
    if (ask) return { status: 409, body: ask, log: null };
    const done = await cancel.execute(profile, sub, what, { source: 'an emailed request', actor: admin.email, ...via });
    if (!done.ok) return { status: 502, body: { error: 'Stripe refused the cancellation, so nothing changed.' } };
    await agreements.cancelled({ clientId: profile.id, email: profile.email, method: 'email reply', recordedBy: admin.email, sourceRef: `cancel:${sub.id}:email:${received}`,
      detail: `Cancelled by email received ${received}; recorded by the owner. Service ends ${what.mode === 'now' ? 'today' : what.endsOn}. Shown to the client in the confirmation: ${what.lines.join(' ')}${note ? ` Note: ${note}` : ''}` });
    return { status: 200, body: { cancelled: true, mode: done.mode, endsOn: what.endsOn }, log: { kind: 'billing.cancel_recorded', item: sub.id, businessId: profile.id, detail: `Emailed cancellation (${received}) recorded; ${done.mode === 'now' ? 'stopped today' : `runs to ${what.endsOn}`}` } };
  },

  // An invoice unpaid 30 days: the plan "may be cancelled" (Terms, section 3). Only this press does it.
  async dunning_cancel(b, admin, deps) {
    const via = deps && deps.stripeRequest ? { stripe: deps.stripeRequest } : {};
    const profile = await sb.getProfile(b.business_id);
    if (!profile) return { status: 404, body: { error: 'That client was not found.' } };
    if (profile.account_type === 'comp') return { status: 409, body: { error: 'A complimentary account has no invoices.' } };
    const open = await dunning.openFor(profile.id);
    if (!open || open.days < dunning.CANCEL_DAYS) return { status: 409, body: { error: open ? `Their open invoice is ${open.days} days unpaid. The terms allow cancelling after ${dunning.CANCEL_DAYS}.` : 'This client has no unpaid invoice on record.' } };
    const seen = await cancel.look(profile, via);
    if (seen.error === 'no_plan') return { status: 409, body: { error: 'This client has no plan with a subscription to cancel.' } };
    if (seen.error) return { status: 502, body: { error: 'Stripe could not be reached, so nothing was cancelled. Try again in a minute.' } };
    const { sub, what } = seen;
    const name = profile.business_name || profile.email;
    const ask = confirm.need(b, `This cancels ${name}'s plan today for non-payment: their invoice has been unpaid for ${open.days} days. Plan services stop today and their site goes offline. Their domain stays theirs and their files are kept 60 days. They get the cancellation confirmation email. It does not refund anything and does not write off the unpaid invoice.`, ['dunning_cancel', profile.id, open.invoice]);
    if (ask) return { status: 409, body: ask, log: null };
    const done = await cancel.execute(profile, sub, what, { source: `the owner, after ${open.days} days unpaid`, actor: admin.email, today: true, ...via });
    if (!done.ok) return { status: 502, body: { error: 'Stripe refused the cancellation, so nothing changed.' } };
    await agreements.cancelled({ clientId: profile.id, email: profile.email, method: 'owner action', recordedBy: admin.email, sourceRef: `cancel:${sub.id}:unpaid:${open.invoice}`,
      detail: `Cancelled by the owner for non-payment: invoice ${open.invoice} unpaid ${open.days} days (Terms, section 3: after 30 days unpaid the plan may be cancelled). Service ended today.` });
    await settleFlag(sb.db, { sourceId: dunning.SOURCES.cancel(open.invoice), by: `${admin.email}: cancelled for non-payment` });
    return { status: 200, body: { cancelled: true, mode: 'now' }, log: { kind: 'billing.cancel_unpaid', item: sub.id, businessId: profile.id, detail: `Cancelled for non-payment (${open.days} days unpaid)` } };
  },

  async flag_resolve(b, admin) {
    if (!/^\d+$/.test(String(b.id || ''))) return { status: 422, body: { error: 'Pick the item first.' } };
    // Money, refunds and disputes: say exactly what closing does, and wait for the second press.
    const open = await sb.db('GET', `risk_flags?select=id,kind,source_id,title&id=eq.${b.id}&resolved_at=is.null&limit=1`);
    if (!open || !open[0]) return { status: 404, body: { error: 'That item was already closed.' } };
    if (tiers.careful(open[0])) {
      const ask = confirm.need(b, tiers.restateResolve(open[0]), ['flag_resolve', open[0].id]);
      if (ask) return { status: 409, body: ask, log: null };
    }
    const rows = await sb.db('PATCH', `risk_flags?id=eq.${b.id}&resolved_at=is.null`, { body: { resolved_at: new Date().toISOString(), resolved_by: admin.email }, prefer: 'return=representation' });
    if (!rows || !rows[0]) return { status: 404, body: { error: 'That item was already closed.' } };
    return { status: 200, body: { flag: rows[0] }, log: { kind: 'flag.resolved', item: b.id, businessId: rows[0].business_id, detail: rows[0].title } };
  },

  async incident_close(b, admin) {
    if (!/^\d+$/.test(String(b.id || '')) && !UUID.test(String(b.id || ''))) return { status: 422, body: { error: 'Pick the incident first.' } };
    const rows = await sb.db('PATCH', `incidents?id=eq.${encodeURIComponent(b.id)}&closed_at=is.null`, { body: { closed_at: new Date().toISOString(), closed_by: admin.email }, prefer: 'return=representation' });
    if (!rows || !rows[0]) return { status: 404, body: { error: 'That incident was already closed.' } };
    return { status: 200, body: { incident: rows[0] }, log: { kind: 'incident.closed', item: b.id, businessId: rows[0].business_id, detail: rows[0].title } };
  },

  // A free sales preview. Nothing here charges anyone: the row only says what approving would cost.
  async preview_create(b, admin) {
    const v = previews.validate(b);
    if (v.error) return { status: 422, body: { error: v.error, fields: v.fields } };
    const row = { ...v.row, token: previews.newToken(), created_by: admin.email };
    const [saved] = await sb.db('POST', 'previews', { body: row, prefer: 'return=representation' });
    const q = previews.quote(saved);
    return { status: 200, body: { preview: previewOut(saved) }, log: { kind: 'preview.created', item: saved.id, target: saved.preview_url, detail: `${saved.business_name}: ${q.bundle}${q.extraPages ? ` + ${q.extraPages} extra` : ''}, ${q.launch === 'ready' ? 'ready to launch' : 'mockup'}` } };
  },

  async preview_update(b, admin) {
    if (!UUID.test(String(b.id || ''))) return { status: 422, body: { error: 'Pick the preview first.' } };
    const [cur] = (await sb.db('GET', `previews?select=*&id=eq.${b.id}`)) || [];
    if (!cur) return { status: 404, body: { error: 'That preview no longer exists.' } };
    if (cur.status === 'paid') return { status: 409, body: { error: 'This preview is paid. It is a record now and can\'t be changed.' } };
    let patch = {};
    let what;
    if (b.set === 'withdraw') { patch.status = 'withdrawn'; what = 'withdrawn'; }
    else if (b.set === 'reopen') { patch.status = 'open'; what = 'reopened'; }
    else {
      const fields = ['business_name', 'first_name', 'email', 'preview_url', 'build', 'plan', 'billing', 'extra_pages', 'launch', 'domain', 'domain_mode'];
      // Rules span fields (yearly is for Lead Catch only, extra pages need a plan), so check the whole row.
      const merged = {};
      for (const k of fields) merged[k] = b[k] !== undefined ? b[k] : cur[k];
      const v = previews.validate(merged);
      if (v.error) return { status: 422, body: { error: v.error, fields: v.fields } };
      patch = v.row;
      // A checkout already opened was made from the old terms: approving again makes a fresh one.
      if (cur.status === 'approved') patch.status = 'open';
      what = 'edited';
    }
    patch.updated_at = new Date().toISOString();
    const [saved] = await sb.db('PATCH', `previews?id=eq.${cur.id}&status=neq.paid`, { body: patch, prefer: 'return=representation' });
    if (!saved) return { status: 409, body: { error: 'This preview was paid a moment ago. It can\'t be changed.' } };
    return { status: 200, body: { preview: previewOut(saved) }, log: { kind: `preview.${what}`, item: saved.id, businessId: saved.business_id, detail: `${saved.business_name}: preview ${what}` } };
  },
};

// Business-scoped actions must name a valid client id.
const NEEDS_CLIENT = ['grant_update', 'setup', 'front_desk', 'google', 'google_pull', 'gbp_details', 'gbp_links', 'gbp_manager', 'gbp_on_site', 'form_route', 'welcome', 'report_generate', 'client_facts', 'intake', 'email_send', 'email_cancel', 'dunning_cancel', 'agreement_history'];

async function run(event, deps) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const admin = await requireAdmin(bearer(event));
  if (!admin) return json(403, { error: 'Not allowed.' });
  const b = parseBody(event);
  if (b === null) return json(400, { error: 'Something went wrong. Please try again.' });
  const handler = ACTIONS[b.action];
  if (!handler) return json(422, { error: 'Unknown action.' });
  if (NEEDS_CLIENT.includes(b.action) && !UUID.test(String(b.business_id || ''))) return json(422, { error: 'Pick a client first.' });
  let out;
  try {
    out = await handler(b, admin, deps);
  } catch (e) {
    console.error('admin-client', b.action, e.message);
    await audit({ station: STATION, kind: `admin.${b.action}`, actor: admin.email, businessId: UUID.test(String(b.business_id || '')) ? b.business_id : null, outcome: 'failed', payload: b, detail: e.message });
    return json(502, { error: 'That didn\'t save. Please try again in a moment.' });
  }
  if (out.log) {
    await audit({ station: STATION, kind: out.log.kind, item: out.log.item, actor: admin.email, target: out.log.target,
      businessId: out.log.businessId || (UUID.test(String(b.business_id || '')) ? b.business_id : null),
      outcome: out.log.outcome || (out.status < 300 ? 'done' : out.status === 409 ? 'gated' : 'refused'), payload: b, detail: out.log.detail });
  }
  return json(out.status, out.body);
}

exports.handler = (event) => run(event, { sendEmail: email.sendEmail, templates: email.templates });
exports.run = run;
exports.ACTIONS = ACTIONS;
exports.previewOut = previewOut;
