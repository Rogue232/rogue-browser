// The owner's console: the client list (admin home), the exception queue, and one client's full record.
// Server-side (service role) so every number is counted from the raw rows in one place, the same way
// the client's own portal counts them (portal/lib/plan-core.js, netlify/lib/client-numbers.js).
//
// Every read here tolerates a missing table (the Dec 7 migration may not have run yet): the part that
// can't be read comes back empty and is named in `unavailable`, never invented.
const sb = require('./supabase');
const P = require('../../portal/lib/plan-core.js');
const numbers = require('./client-numbers');
const previews = require('./previews');
const mailer = require('./mailer');
const gbp = require('./gbp');
const G = require('../../portal/lib/gbp-core.js');
const tiers = require('./tiers');

const DAY = 86400000;
const GOOGLE_GRACE_DAYS = 14; // Google access should be granted within two weeks of going live

const PROFILE_FIELDS = 'id,email,business_name,owner_first_name,phone,domain,plan,plan_status,pending_plan,account_type,locked_rate_cents,build,is_admin,next_billing_date,trial_ends_at,stripe_customer_id,created_at';

// Added by migration-finish-dec13.sql. Until it has run, profiles are read without them.
const GO_LIVE_FIELDS = 'go_live_at,billing_interval';
async function readProfiles(read, query) {
  try { return (await sb.db('GET', `profiles?select=${PROFILE_FIELDS},${GO_LIVE_FIELDS}&${query}`)) || []; } catch (e) { return read('profiles', `select=${PROFILE_FIELDS}&${query}`); }
}

// Reads a table; on failure returns [] and records the table name in `missing`.
function reader(missing) {
  return async (name, query) => {
    try { return (await sb.db('GET', `${name}?${query}`)) || []; } catch (e) { missing.add(name); return []; }
  };
}

// What a held email is waiting on, in the owner's words (the field names are the pack's glossary).
const EMAIL_FIELD_WORDS = {
  first: 'their first name', plan: 'their plan', business: 'the business name', domain: 'their domain', domain_line: 'how the domain is held',
  domain_step: 'how the domain is held', guide_link: 'the registrar guide link', build_type: 'the build they bought', build_only_fee: 'the build fee paid',
  review_link: 'the review link', files_delivery_link: 'the files link', site_address: 'the website address', trial_end_date: 'the first charge date',
  monthly_rate: 'their monthly rate', first_charge_line: 'the first charge date', free_month_line: 'their plan', end_date: 'the day the plan ends',
  files_line: 'the files offer facts', balance_line: 'the open invoice', refund_amount: 'the refund in Stripe', refund_date: 'the refund in Stripe',
  'refund_line or no_refund_line': 'the refund in Stripe, or your word that none is due', charge_status_line: 'the charge status',
  renewal_date: 'the renewal date', annual_amount: 'the yearly amount', missing_items: 'the list of what is still needed', review_days: 'the build they bought',
};
function emailWhy(reason) {
  const r = String(reason || '');
  if (!r.startsWith('missing: ')) return r;
  const words = [...new Set(r.slice(9).split(',').map((k) => EMAIL_FIELD_WORDS[k.trim()] || k.trim()).filter(Boolean))];
  return `Waiting on ${words.join(', ')}`;
}
// This client's emails: null when the log table isn't there yet (before migration-finish-dec13).
async function emailRows(id) {
  try {
    const rows = (await sb.db('GET', `email_sends?select=id,created_at,template,status,reason,subject,to_email,sent_at&business_id=eq.${id}&order=created_at.desc&limit=60`)) || [];
    return rows.map((r) => ({ ...r, label: mailer.label(r.template), why: ['held', 'failed'].includes(r.status) ? emailWhy(r.reason) : null }));
  } catch (e) { return null; }
}

const FLAG_LABELS = {
  payment_failed: 'Failed payment', refund: 'Refund', dispute: 'Dispute', request_two_rounds: 'Two rounds of changes',
  report_needs_note: 'Report needs a note', other: 'Flag',
};

// The client's billing state in one word, for the list.
function billingOf(p, flags, now, setup = {}) {
  const failed = flags.some((f) => f.kind === 'payment_failed' && !f.resolved_at);
  if (failed) return { key: 'failed', label: 'Payment failed' };
  if (flags.some((f) => f.kind === 'dispute' && !f.resolved_at)) return { key: 'failed', label: 'Disputed' };
  if (p.plan_status === 'pending') return { key: 'pending', label: 'Checkout not finished' };
  if (p.plan_status === 'inactive') return { key: 'ended', label: 'Plan ended' };
  if (!p.plan || p.plan_status !== 'active') return { key: 'none', label: 'No plan' };
  if (p.account_type === 'comp') return { key: 'comp', label: 'Complimentary' };
  // Paid, and the first monthly charge is still held: the website (or the Front Desk line) isn't live.
  if ('go_live_at' in p) {
    if (p.plan === 'front_desk') {
      if ((setup || {}).front_desk_status !== 'live') return { key: 'held', label: 'Held until the line is live', why: 'line' };
      return { key: 'active', label: 'Paid up' };   // Front Desk has no free month
    }
    if (!p.go_live_at) return { key: 'held', label: 'Paid, not live yet', why: 'site' };
  }
  if (p.trial_ends_at && Date.parse(p.trial_ends_at) > now.getTime()) return { key: 'free_month', label: 'Free month', until: p.trial_ends_at };
  return { key: 'active', label: 'Paid up' };
}

// The site in one word: down (open incident), up (latest check passed), not live yet, or not checked.
function siteOf(setup, lastCheck, incident) {
  if (incident) return { key: 'down', label: 'Site down', since: incident.opened_at };
  if (!setup.site_live_at && !lastCheck) return { key: 'not_live', label: 'Not live yet' };
  if (!lastCheck) return { key: 'unknown', label: 'Not checked yet' };
  return lastCheck.ok ? { key: 'up', label: 'Up', at: lastCheck.checked_at } : { key: 'warn', label: 'Last check failed', at: lastCheck.checked_at };
}

// When Google access becomes overdue for a client: two weeks after the site went live (or after signup).
function googleDue(p, setup) {
  const from = Date.parse(setup.site_live_at || p.created_at || 0);
  return Number.isFinite(from) ? new Date(from + GOOGLE_GRACE_DAYS * DAY).toISOString() : null;
}

// Never connected, or still waiting. Access that worked and then stopped ('error') has its own flag,
// raised by the daily pull the day it happens, so it isn't listed twice.
function missingGoogle(conn) {
  const out = [];
  if (!conn || !['connected', 'error'].includes(conn.ga4_status)) out.push('Google Analytics');
  if (!conn || !['connected', 'error'].includes(conn.gbp_status)) out.push('Business Profile');
  return out;
}

// The exception queue: one list, oldest first. Each item names the client, what is wrong, since when,
// and where to fix it.
function exceptionItems({ clients, flags, incidents, setups, conns, unmatched, teardowns, gbps = {}, now }) {
  // An item about a site with no account (Sunstead's own, the test business) has no client to name:
  // its title says what it is about, so the chip is left off instead of reading "Unknown client".
  const name = (id) => { if (!id) return null; const c = clients.find((x) => x.id === id); return c ? (c.business_name || c.email) : 'Unknown client'; };
  const items = [];
  for (const f of flags) {
    if (f.resolved_at) continue;
    items.push({ id: `flag:${f.id}`, kind: f.kind, label: FLAG_LABELS[f.kind] || 'Flag', businessId: f.business_id, business: name(f.business_id),
      title: f.title, detail: f.detail || '', since: f.opened_at || f.created_at, resolve: { action: 'flag_resolve', id: f.id } });
  }
  for (const i of incidents) {
    if (i.closed_at) continue;
    items.push({ id: `incident:${i.id}`, kind: i.kind, label: i.kind === 'site_down' ? 'Site down' : 'Incident', businessId: i.business_id, business: name(i.business_id),
      title: i.title, detail: i.detail || '', since: i.opened_at, resolve: { action: 'incident_close', id: i.id } });
  }
  for (const c of clients) {
    if (c.is_admin || c.plan_status !== 'active' || !P.tier(c)) continue;
    const setup = setups[c.id] || {}, conn = conns[c.id] || null, due = googleDue(c, setup);
    const missing = missingGoogle(conn);
    if (!missing.length || !due || Date.parse(due) > now.getTime()) continue;
    items.push({ id: `google:${c.id}`, kind: 'google_missing', label: 'Google access missing', businessId: c.id, business: c.business_name || c.email,
      title: `${c.business_name || c.email}: ${missing.join(' and ')} not connected`, detail: 'Their report can\'t show visitors, calls from Google or reviews until access is granted.', since: due });
  }
  // A client who says they added Sunstead as Manager is waiting on us: accept the invite, check the
  // role, confirm. Their card stays on "Verify with Google" until that is done.
  for (const c of clients) {
    const g = gbps[c.id];
    if (!g || c.is_admin || G.status(g, conns[c.id]) !== 'manager_invited') continue;
    items.push({ id: `gbp:${c.id}`, kind: 'gbp_confirm', label: 'Google profile', businessId: c.id, business: c.business_name || c.email,
      title: `${c.business_name || c.email} says Sunstead was added as Manager`, detail: 'Accept the invite as the studio Google account, check the access says Manager, then confirm it on their page.', since: g.manager_added_at });
  }
  for (const u of unmatched) {
    items.push({ id: `unmatched:${u.id}`, kind: 'unmatched_payment', label: 'Payment not matched', businessId: null, business: u.email || 'Unknown payer',
      title: `A ${u.mode === 'subscription' ? 'plan' : 'one-time'} payment didn't match an account`, detail: `Paid with ${u.email || 'an unknown email'}. Link it to a client in Billing.`, since: u.created_at, amountCents: u.amount_cents });
  }
  for (const t of teardowns) {
    if (t.ok || t.resolved_at) continue;
    items.push({ id: `teardown:${t.id}`, kind: 'teardown_failed', label: 'Phone line not released', businessId: t.account_id, business: t.business_name || name(t.account_id),
      title: `${t.vendor} ${t.kind || 'item'} still active after Front Desk ended`, detail: t.result || '', since: t.created_at });
  }
  // A site that is down is one item. The site check's own item (it knows why, and closes itself when
  // the site answers again) stands in for the older incident row about the same outage.
  const downByCheck = new Set(flags.filter((f) => !f.resolved_at && String(f.source_id || '').startsWith('pod:site.health:')).map((f) => f.business_id).filter(Boolean));
  const kept = items.filter((i) => !(i.kind === 'site_down' && downByCheck.has(i.businessId)));
  const flagById = Object.fromEntries(flags.map((f) => [`flag:${f.id}`, f]));
  for (const i of kept) {
    const f = flagById[i.id] || null;
    const src = f ? String(f.source_id || '') : '';
    // What the item is, for the label and the tier, when it is a plain flag raised by a check.
    if (f && f.kind === 'other') {
      if (src.startsWith('pod:')) i.label = src.endsWith(':drill') ? 'Drill' : 'Check';
      else if (src.startsWith('review:')) i.label = 'Google review';
      else if (src.startsWith('autopilot:')) i.label = 'Autopilot';
      else if (src.startsWith('hold:')) i.label = 'First charge held';
    }
    i.tier = tiers.tierOf(f || { kind: i.kind });
    i.careful = tiers.careful(f || { kind: i.kind });
    if (src.startsWith('pod:')) i.pod = src.split(':')[1];
    if (src.startsWith('review:')) i.pod = 'gbp.reviews';
  }
  return kept.sort((a, b) => String(a.since || '').localeCompare(String(b.since || '')));
}

// Admin home: every client with plan, billing, site, leads this month and setup state; plus the queue.
async function overview(now = new Date()) {
  const missing = new Set();
  const read = reader(missing);
  const month = P.monthOf(now), start = numbers.monthStartUtc(month);
  const since2d = new Date(now.getTime() - 3 * DAY).toISOString();
  const [clients, setupRows, connRows, incidents, flags, leads, checks, reqs, overrides, unmatched, teardowns, previewRows, gbpRead] = await Promise.all([
    readProfiles(read, 'order=created_at.desc&limit=5000'),
    read('client_setup', 'select=*&limit=5000'),
    read('google_connections', 'select=*&limit=5000'),
    read('incidents', 'select=*&closed_at=is.null&order=opened_at.asc&limit=500'),
    read('risk_flags', 'select=*&resolved_at=is.null&order=opened_at.asc&limit=1000'),
    read('leads', `select=business_id,classification&received_at=gte.${encodeURIComponent(start)}&classification=eq.real&limit=20000`),
    read('health_checks', `select=business_id,ok,checked_at&checked_at=gte.${encodeURIComponent(since2d)}&order=checked_at.desc&limit=10000`),
    read('requests', `select=id,account_id,type,status,created_at,allowance_month,counts_toward_allowance&created_at=gte.${encodeURIComponent(new Date(now.getTime() - 120 * DAY).toISOString())}&limit=5000`),
    read('plan_overrides', `select=business_id,month,kind,amount,revoked_at&month=eq.${month}&limit=2000`),
    read('unmatched_payments', 'select=id,email,mode,amount_cents,created_at&resolved_account_id=is.null&order=created_at.asc&limit=200'),
    read('vendor_teardowns', 'select=*&ok=eq.false&resolved_at=is.null&limit=200'),
    read('previews', 'select=*&order=created_at.desc&limit=300'),
    // The Google profile table arrives with the finish migration; until then the checklist reads as before.
    sb.db('GET', `${gbp.TABLE}?select=business_id,details_confirmed_at,verifying_at,manager_added_at,manager_confirmed_at,on_site_at&limit=5000`).then((rows) => ({ ok: true, rows: rows || [] }), () => ({ ok: false, rows: [] })),
  ]);
  if (missing.has('profiles')) throw new Error('profiles could not be read');
  const gbps = {}; gbpRead.rows.forEach((g) => { gbps[g.business_id] = g; });
  const gbpStatus = (id) => (gbpRead.ok ? G.status(gbps[id], conns[id]) : undefined);
  const by = (rows, key = 'business_id') => rows.reduce((m, r) => { (m[r[key]] = m[r[key]] || []).push(r); return m; }, {});
  const setups = {}; setupRows.forEach((s) => { setups[s.business_id] = s; });
  const conns = {}; connRows.forEach((c) => { conns[c.business_id] = c; });
  const leadsBy = by(leads), checkBy = by(checks), reqBy = by(reqs, 'account_id'), ovBy = by(overrides), flagBy = by(flags), incBy = by(incidents);
  const queue = exceptionItems({ clients, flags, incidents, setups, conns, unmatched, teardowns, gbps, now });
  const queueBy = by(queue.filter((q) => q.businessId), 'businessId');

  const rows = clients.filter((c) => !c.is_admin).map((c) => {
    const setup = setups[c.id] || {}, conn = conns[c.id] || {}, lastCheck = (checkBy[c.id] || [])[0] || null;
    const incident = (incBy[c.id] || []).find((i) => i.kind === 'site_down') || null;
    const checklist = P.setupChecklist({ profile: c, setup, google: conn, lastCheck, gbpStatus: gbpStatus(c.id) });
    const ent = P.entitlements(c);
    const allowance = ent.active ? P.allowance({ requests: reqBy[c.id] || [], overrides: ovBy[c.id] || [], month, now }) : null;
    const open = (reqBy[c.id] || []).filter((r) => P.OPEN[r.status]).length;
    return {
      id: c.id, business: c.business_name || '', email: c.email, owner: c.owner_first_name || '', domain: c.domain || setup.site_url || '',
      plan: ent.plan, planName: ent.name, legacy: ent.legacy, rateCents: c.locked_rate_cents || (ent.plan ? P.PLAN_CENTS[ent.plan] : 0),
      billing: billingOf(c, flagBy[c.id] || [], now, setup), site: siteOf(setup, lastCheck, incident),
      leadsThisMonth: (leadsBy[c.id] || []).length,
      setup: { done: checklist.done, total: checklist.total, complete: checklist.complete, missing: checklist.steps.filter((s) => s.state !== 'done').map((s) => s.label) },
      usage: allowance ? { used: allowance.used, limit: allowance.limit, queued: allowance.queued.length } : null,
      openRequests: open, exceptions: (queueBy[c.id] || []).length, created_at: c.created_at,
    };
  });
  return { month, clients: rows, exceptions: queue, previews: previewRows.map((r) => previews.ownerView(r)), unavailable: [...missing] };
}

// Billing history from Stripe (read-only). Returns null without a key or a customer.
async function stripeInvoices(customerId, env = process.env, fetchImpl = fetch) {
  if (!customerId || !env.STRIPE_SECRET_KEY) return null;
  try {
    const res = await fetchImpl(`https://api.stripe.com/v1/invoices?customer=${encodeURIComponent(customerId)}&limit=24`, {
      headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
    });
    if (!res.ok) return null;
    const body = await res.json();
    return (body.data || []).map((i) => ({
      id: i.id, number: i.number, status: i.status, amount_due: i.amount_due, amount_paid: i.amount_paid, currency: i.currency,
      created: new Date(i.created * 1000).toISOString(), url: i.hosted_invoice_url || null,
      description: (i.lines && i.lines.data && i.lines.data[0] && i.lines.data[0].description) || null,
    }));
  } catch (e) { return null; }
}

// One client's full record, for the admin client page: everything the client sees, plus billing
// history, plan-rule usage, notes, the line, the routes and the audit trail.
async function client(id, { now = new Date(), env = process.env, fetchImpl = fetch } = {}) {
  const missing = new Set();
  const read = reader(missing);
  const month = P.monthOf(now), start = numbers.monthStartUtc(month);
  const [profileRows, setupRows, connRows, reqs, overrides, leads, calls, reports, payments, flags, incidents, trail, notes, vendor, routes, checks, metrics, monthLeads, monthCalls] = await Promise.all([
    readProfiles(read, `id=eq.${id}`),
    read('client_setup', `select=*&business_id=eq.${id}`),
    read('google_connections', `select=*&business_id=eq.${id}`),
    read('requests', `select=id,type,title,status,created_at,updated_at,allowance_month,counts_toward_allowance,preview_url&account_id=eq.${id}&order=created_at.desc&limit=200`),
    read('plan_overrides', `select=*&business_id=eq.${id}&order=created_at.desc&limit=100`),
    read('leads', `select=id,received_at,contact_name,email,phone,service,source_page,classification,class_reason,form_name&business_id=eq.${id}&order=received_at.desc&limit=40`),
    read('calls', `select=id,started_at,caller_name,caller_number,duration_s,tag,is_lead,summary&business_id=eq.${id}&order=started_at.desc&limit=25`),
    read('value_reports', `select=id,month,plan,status,note,generated_at,emailed_at,email_outcome&business_id=eq.${id}&order=month.desc&limit=24`),
    read('payments', `select=*&business_id=eq.${id}&order=occurred_at.desc&limit=50`),
    read('risk_flags', `select=*&business_id=eq.${id}&order=opened_at.desc&limit=50`),
    read('incidents', `select=*&business_id=eq.${id}&order=opened_at.desc&limit=20`),
    read('audit_log', `select=id,at,station,kind,actor,target,outcome,detail&business_id=eq.${id}&order=at.desc&limit=100`),
    read('admin_notes', `select=id,body,created_at&business_id=eq.${id}&order=created_at.desc&limit=50`),
    read('vendor_resources', `select=id,vendor,kind,external_id,label,status,created_at&account_id=eq.${id}&order=created_at.desc&limit=50`),
    read('form_routes', `select=*&business_id=eq.${id}`),
    read('health_checks', `select=ok,checked_at,url,status_code,response_ms,error&business_id=eq.${id}&order=checked_at.desc&limit=10`),
    read('google_metrics', `select=*&business_id=eq.${id}&order=month.desc&limit=6`),
    // This month's counts, read in full (the lists above are only the latest rows).
    read('leads', `select=received_at,classification,service&business_id=eq.${id}&received_at=gte.${encodeURIComponent(start)}&limit=20000`),
    read('calls', `select=started_at,tag,is_lead&business_id=eq.${id}&started_at=gte.${encodeURIComponent(start)}&limit=20000`),
  ]);
  const profile = profileRows[0];
  if (!profile) return null;
  const setup = setupRows[0] || {}, conn = connRows[0] || null, lastCheck = checks[0] || null;
  // The previews this client approved or was sent (matched by account, or by the address they were sent to).
  const previewRows = profile.email ? await read('previews', `select=*&or=(business_id.eq.${id},email.eq.${encodeURIComponent('"' + String(profile.email).toLowerCase().replace(/["\\]/g, '') + '"')})&order=created_at.desc&limit=20`) : [];
  const ent = P.entitlements(profile);
  const allowance = P.allowance({ requests: reqs, overrides, month, now });
  const invoices = await stripeInvoices(profile.stripe_customer_id, env, fetchImpl);
  const emails = await emailRows(id);
  const gbpRow = await gbp.read(id).catch(() => ({ available: false, row: null }));
  // The facts the emails are filled from (migration-finish-dec13 section 7): null until it has run.
  const facts = await sb.db('GET', `profiles?select=build_type,build_fee_cents,build_fee_paid_at,setup_fee_cents,files_only,domain_hold,cancelled_at,cancel_effective_at&id=eq.${id}`).then((r) => (r && r[0]) || null).catch(() => null);
  const lc = numbers.leadCounts(monthLeads, [month]);
  const cc = numbers.callCounts(monthCalls, [month]);
  const openIncident = incidents.find((i) => !i.closed_at && i.kind === 'site_down') || null;
  const line = {
    status: setup.front_desk_status || 'not_started', liveAt: setup.front_desk_live_at || null,
    items: vendor.filter((v) => v.vendor === 'retell').map((v) => ({ kind: v.kind, status: v.status, label: v.label, id: v.external_id })),
  };
  return {
    profile, entitlements: ent, setup, google: conn, line,
    checklist: P.setupChecklist({ profile, setup, google: conn || {}, lastCheck, gbpStatus: gbpRow.available ? G.status(gbpRow.row, conn) : undefined }),
    gbp: gbp.ownerView(profile, gbpRow.row, conn, gbpRow.available),
    billing: billingOf(profile, flags, now, setup), site: siteOf(setup, lastCheck, openIncident), checks,
    allowance: { ...allowance, queued: allowance.queued.map((q) => ({ id: q.id, title: q.title, month: P.requestMonth(q) })), line: P.allowanceLine(allowance) },
    overrides, requests: reqs, leads, month, leadCounts: lc[month], callCounts: ent.calls ? cc[month] : null, calls: ent.calls ? calls : [], reports, payments, invoices,
    flags, incidents, trail, notes, vendor, routes, metrics, emails, facts, previews: previewRows.map((r) => previews.ownerView(r)),
    unavailable: [...missing],
  };
}

module.exports = { overview, client, exceptionItems, emailWhy, billingOf, siteOf, googleDue, missingGoogle, stripeInvoices, PROFILE_FIELDS, GOOGLE_GRACE_DAYS, FLAG_LABELS };
