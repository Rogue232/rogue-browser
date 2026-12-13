// "Download my data": every form lead and Front Desk call for the business, as a CSV (a type column
// says which is which). Owner or admin only, after a fresh step-up (a code, or the password for accounts
// without two-step sign-in). Every export is written to the audit log. Available while the account
// exists: through the plan and for 30 days after it ends (deletion comes at 60).
const sb = require('../lib/supabase');
const mfa = require('../lib/mfa');
const { resolveBusiness, isOwnerOrAdmin } = require('../lib/access');
const { exportCsv } = require('../lib/account-data');
const { audit } = require('../lib/audit');
const { json, bearer } = require('../lib/http');
const abuse = require('../lib/abuse');

exports.handler = async (event, context, deps = {}) => {
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });
  const user = await (deps.userFromToken || sb.userFromToken)(bearer(event));
  if (!user) return json(401, { error: 'signed_out' });
  const q = event.queryStringParameters || {};
  const access = await resolveBusiness(user, q.business || null);
  if (!isOwnerOrAdmin(access)) return json(403, { error: 'owner_only' });
  const db = deps.db || sb.db;
  const gate = await mfa.stepUpGate(user, { db, now: deps.now });
  if (gate) return json(403, gate);
  // A client's own exports are limited (netlify/lib/abuse.js); the studio's are not.
  if (access.role !== 'admin') {
    const stop = await abuse.gate(event, 'account.export', { account: access.businessId }, { db, now: deps.now || Date.now(), failOpen: true, actor: user.id });
    if (stop) return stop;
  }

  const out = await exportCsv(access.businessId, { db });
  await audit({ station: 'ACCOUNT', kind: 'data.exported', outcome: 'done', actor: access.role === 'admin' ? access.profile.email : user.id, businessId: access.businessId, detail: `CSV: ${out.leads} form leads, ${out.calls} calls` });
  const day = new Date(deps.now || Date.now()).toISOString().slice(0, 10);
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="sunstead-leads-and-calls-${day}.csv"`, 'Cache-Control': 'no-store' },
    body: out.csv,
  };
};
