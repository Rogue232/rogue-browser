// Server-side reads for the owner view's numbers (service role), and the admin check every admin
// function uses. The numbers themselves come from portal/lib/admin-core.js, shared with the page.
const sb = require('./supabase');
const core = require('../../portal/lib/admin-core.js');

const PROFILE_FIELDS = 'id,email,business_name,plan,plan_status,account_type,locked_rate_cents,is_admin,trial_ends_at,portal_addon_status,portal_addon_rate_cents,created_at';

// Returns the admin's profile, or null when the caller isn't an admin.
async function requireAdmin(token) {
  const user = await sb.userFromToken(token);
  if (!user) return null;
  const me = await sb.getProfile(user.id);
  return me && me.is_admin ? me : null;
}

async function loadNumbers() {
  const [clients, requests, payments, conversations, messages, snaps] = await Promise.all([
    sb.db('GET', `profiles?select=${PROFILE_FIELDS}&limit=5000`),
    sb.db('GET', 'requests?select=id,account_id,title,status,created_at,updated_at&order=created_at.desc&limit=5000'),
    sb.db('GET', 'unmatched_payments?select=id,email,mode,amount_cents,created_at&resolved_account_id=is.null&limit=500'),
    sb.db('GET', 'conversations?select=business_id,sunstead_read_at&limit=5000'),
    sb.db('GET', 'messages?select=business_id,created_at,from_sunstead&from_sunstead=eq.false&order=created_at.desc&limit=2000'),
    sb.db('GET', 'admin_snapshots?select=*&order=day.desc&limit=400'),
  ]);
  // Per-client vendor costs (migration-vendors-dec6.sql). Optional: before that migration runs, or if
  // these reads fail, the owner view and snapshot simply leave them out.
  const [vendorRuns, teardowns] = await Promise.all([
    sb.db('GET', 'vendor_audit_runs?select=*&order=ran_at.desc&limit=1').catch(() => []),
    sb.db('GET', 'vendor_teardowns?select=*&order=created_at.desc&limit=100').catch(() => []),
  ]);
  return { clients: clients || [], requests: requests || [], payments: payments || [], conversations: conversations || [], messages: messages || [], snaps: snaps || [], vendorRun: (vendorRuns && vendorRuns[0]) || null, teardowns: teardowns || [] };
}

// Writes (or rewrites) today's snapshot. Safe to call many times a day.
async function takeSnapshot(data, now) {
  const row = core.snapshot(data.clients, data.requests, now);
  await sb.db('POST', 'admin_snapshots', { body: row, prefer: 'resolution=merge-duplicates,return=minimal' });
  return row;
}

module.exports = { requireAdmin, loadNumbers, takeSnapshot, PROFILE_FIELDS };
