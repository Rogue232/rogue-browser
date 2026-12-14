// The Fleet's roster: who Sunstead runs something for, read from the database every time.
//
// A client is an account in `profiles` (never an admin). Each one is matched, by its domain, to the
// website Sunstead runs for it (netlify/lib/client-sites.js: pages, forms, its own Google tag) and to
// its forms (netlify/lib/form-owners.js and the form_routes table). Two kinds of entry have no
// account behind them and say so:
//   - a website Sunstead runs whose owner has no account yet (kind 'site')
//   - Sunstead's own test business, which exists only as a form (kind 'test')
// Sunstead's own website is on the roster so the checks cover it; it is never counted as a client.
//
// Nothing here is typed in by hand or made up: a field the database doesn't have is null.
const sb = require('./supabase');
const { sites } = require('./client-sites');
const { forms: formOwners } = require('./form-owners');
const { normalizeDomain } = require('./domain');
const P = require('../../portal/lib/plan-core.js');

const hostOf = (origin) => normalizeDomain(origin);

async function read(db, path, missing, name) {
  try { return (await db('GET', path)) || []; } catch (e) { if (missing) missing.add(name); return []; }
}

// The forms a client has, with where each one's alert goes (an address is never returned: only whether
// one is on file).
function formsFor(siteEntry, routes, profileId) {
  const names = new Set([...(siteEntry ? siteEntry.forms : []), ...routes.filter((r) => profileId && r.business_id === profileId).map((r) => r.form_name)]);
  return [...names].map((name) => {
    const owner = formOwners[name] || null;
    const route = routes.find((r) => r.form_name === name) || null;
    const alertTo = !!((owner && owner.ownerEmail) || (route && route.alert_email));
    return { name, lead: !(owner && owner.lead === false), label: (owner && owner.label) || null, house: !!(owner && owner.house), test: !!((owner && owner.test) || (route && route.is_test)), alertOnFile: alertTo, routed: !!(route && route.business_id) };
  });
}

// { clients, unavailable }. Each client: see the comment at the top; `key` is the stable name the
// run log and the stop switches use for it.
async function roster({ db = sb.db } = {}) {
  const missing = new Set();
  const [profiles, setups, routes, conns] = await Promise.all([
    read(db, 'profiles?select=*&is_admin=eq.false&order=created_at.asc&limit=5000', missing, 'profiles'),
    read(db, 'client_setup?select=*&limit=5000', missing, 'client_setup'),
    read(db, 'form_routes?select=*&limit=2000', missing, 'form_routes'),
    read(db, 'google_connections?select=*&limit=5000', missing, 'google_connections'),
  ]);
  const setupBy = Object.fromEntries(setups.map((s) => [s.business_id, s]));
  const connBy = Object.fromEntries(conns.map((c) => [c.business_id, c]));
  const siteByHost = {};
  for (const [key, s] of Object.entries(sites)) siteByHost[hostOf(s.origin)] = { key, ...s };

  const usedSites = new Set(), usedForms = new Set();
  const clients = [];
  for (const p of profiles.filter((x) => !x.is_admin)) {
    const setup = setupBy[p.id] || null;
    const host = normalizeDomain(p.domain) || normalizeDomain(setup && setup.site_url);
    const site = (host && siteByHost[host] && !siteByHost[host].house) ? siteByHost[host] : null;
    if (site) usedSites.add(site.key);
    const forms = formsFor(site, routes, p.id);
    forms.forEach((f) => usedForms.add(f.name));
    const ent = P.entitlements(p);
    clients.push({
      key: site ? site.key : p.id, kind: 'account', test: forms.some((f) => f.test), house: false,
      profileId: p.id, business: p.business_name || p.email || 'Unnamed account', email: p.email || null, ownerFirstName: p.owner_first_name || null, phone: p.phone || null,
      domain: host || null, origin: site ? site.origin : (host ? `https://${host}` : null),
      plan: ent.plan || null, planName: ent.plan ? ent.name : null, planStatus: p.plan_status || null, accountType: p.account_type || null,
      rateCents: P.isActive(p) ? (p.locked_rate_cents != null ? p.locked_rate_cents : (P.PLAN_CENTS[ent.plan] || null)) : null,
      build: p.build_type || p.build || null, buildFeeCents: p.build_fee_cents == null ? null : p.build_fee_cents,
      goLiveAt: p.go_live_at || null, trialEndsAt: p.trial_ends_at || null, billingInterval: p.billing_interval || null,
      stripeCustomerId: p.stripe_customer_id || null, stripeSubscriptionId: p.stripe_subscription_id || null,
      createdAt: p.created_at || null, cancelledAt: p.cancelled_at || null,
      site: site ? { key: site.key, origin: site.origin, ga4: site.ga4, pages: site.pages, forms: site.forms } : null,
      forms, setup, google: connBy[p.id] || null, profile: p,
    });
  }
  // Websites Sunstead runs with no account behind them yet.
  for (const [key, s] of Object.entries(sites)) {
    if (usedSites.has(key)) continue;
    const forms = formsFor({ key, ...s }, routes, null);
    forms.forEach((f) => usedForms.add(f.name));
    clients.push({
      key, kind: s.house ? 'house' : 'site', test: false, house: !!s.house, profileId: null, business: s.business, email: null, ownerFirstName: null, phone: null,
      domain: hostOf(s.origin), origin: s.origin, plan: null, planName: null, planStatus: null, accountType: null, rateCents: null, build: null, buildFeeCents: null,
      goLiveAt: null, trialEndsAt: null, billingInterval: null, stripeCustomerId: null, stripeSubscriptionId: null, createdAt: null, cancelledAt: null,
      site: { key, origin: s.origin, ga4: s.ga4, pages: s.pages, forms: s.forms }, forms, setup: null, google: null, profile: null,
    });
  }
  // The test business: a form with no website and no account.
  for (const [name, o] of Object.entries(formOwners)) {
    if (!o.test || usedForms.has(name)) continue;
    clients.push({
      key: name, kind: 'test', test: true, house: false, profileId: null, business: o.business, email: null, ownerFirstName: o.ownerFirstName || null, phone: null,
      domain: null, origin: null, plan: null, planName: null, planStatus: null, accountType: null, rateCents: null, build: null, buildFeeCents: null,
      goLiveAt: null, trialEndsAt: null, billingInterval: null, stripeCustomerId: null, stripeSubscriptionId: null, createdAt: null, cancelledAt: null,
      site: null, forms: formsFor(null, routes, null).concat([{ name, lead: true, label: null, house: false, test: true, alertOnFile: !!o.ownerEmail, routed: false }]), setup: null, google: null, profile: null,
    });
  }
  return { clients, unavailable: [...missing] };
}

// What the browser may see of a client: no Stripe ids, no raw profile row.
function publicView(c) {
  const { profile, stripeCustomerId, stripeSubscriptionId, setup, google, ...rest } = c;
  return {
    ...rest,
    stripe: { customer: !!stripeCustomerId, subscription: !!stripeSubscriptionId },
    siteLiveAt: (setup && setup.site_live_at) || null, frontDesk: (setup && setup.front_desk_status) || null,
    google: google ? { ga4: google.ga4_status || null, gbp: google.gbp_status || null, ga4Property: !!google.ga4_property_id, gbpLocation: !!google.gbp_location_id, lastPullAt: google.last_pull_at || null } : null,
  };
}

const find = (clients, key) => clients.find((c) => c.key === key || c.profileId === key) || null;

module.exports = { roster, publicView, find };
