// Owner-only. take  — records today's numbers (the MRR chart's history); called on the first owner-view
//                      visit of the day, alongside the daily schedule (admin-snapshot-run).
//             email — "Email me this snapshot": emails the caller today's key numbers and what needs attention.
const { json, bearer, parseBody } = require('../lib/http');
const { requireAdmin, loadNumbers, takeSnapshot } = require('../lib/admin-data');
const { sendEmail, templates } = require('../lib/email');
const core = require('../../portal/lib/admin-core.js');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const admin = await requireAdmin(bearer(event));
  if (!admin) return json(403, { error: 'Not allowed.' });
  const body = parseBody(event) || {};
  if (!['take', 'email'].includes(body.action)) return json(422, { error: 'Unknown action.' });
  try {
    const now = new Date();
    const data = await loadNumbers();
    const row = await takeSnapshot(data, now);
    if (body.action === 'take') return json(200, { snapshot: row });

    const m = core.mrr(data.clients);
    const monthAgo = core.snapshotAgo(data.snaps, now, 30);
    const t = now.getTime(), DAY = 86400000;
    const people = data.clients.filter((c) => !c.is_admin);
    const signups = core.countSince(people, 'created_at', t - 7 * DAY, t + 1);
    const signupsPrev = core.countSince(people, 'created_at', t - 14 * DAY, t - 7 * DAY);
    const rs = core.requestStats(data.requests, now);
    const items = core.attention({ clients: data.clients, requests: data.requests, payments: data.payments, unread: core.unreadByBusiness(data.conversations, data.messages), vendor: core.vendorItems(data.vendorRun, data.teardowns) }, now);
    const lines = [
      `Monthly recurring revenue: ${core.money(m.total)}/mo (${core.change(m.total, monthAgo && monthAgo.mrr_cents, core.money, '30 days ago').text})`,
      `Paying clients: ${m.paying}${m.addonCount ? ` · Portal add-ons: ${m.addonCount}` : ''}${m.comp ? ` · Complimentary: ${m.comp}` : ''}`,
      `Signups this week: ${signups} (${core.change(signups, signupsPrev, null, 'last week').text})`,
      `Open requests: ${rs.open}${rs.overdue ? ` · ${rs.overdue} open more than 48 hours` : ''}${rs.waiting ? ` · ${rs.waiting} waiting on the client` : ''}`,
    ];
    // Per-client vendor costs: the last monthly audit, and phone lines released in the last 30 days.
    if (data.vendorRun) {
      const n = (data.vendorRun.exceptions || []).length;
      lines.push(`Cost audit (${String(data.vendorRun.ran_at).slice(0, 10)}): ${n ? `${n} to fix` : 'everything matched'}`);
    }
    const recent = (data.teardowns || []).filter((x) => Date.parse(x.created_at) > t - 30 * DAY && x.external_id);
    if (recent.length) {
      lines.push(`Phone lines released, last 30 days: ${recent.map((x) => `${x.business_name || 'a client'} ${core.phoneLabel(x.external_id)} ${x.ok ? 'released' : 'FAILED'} ${String(x.created_at).slice(0, 10)}`).join('; ')}`);
    }
    await sendEmail({ to: admin.email, ...templates.ownerSnapshot(lines, items) });
    return json(200, { sent: true, to: admin.email });
  } catch (e) {
    console.error('admin-snapshot', e.message);
    return json(502, { error: 'That didn\'t go through. Please try again in a moment.' });
  }
};
