#!/usr/bin/env node
// Pushes the owner's HQ fleet data to the website so the admin Fleet view shows it live.
//
//   FLEET_SYNC_SECRET=... node scripts/hq-sync.mjs path/to/hq-export.json   # push a file
//   FLEET_SYNC_SECRET=... HQ_EXPORT_URL=http://localhost:4000/export node scripts/hq-sync.mjs   # pull from HQ, push
//   FLEET_SYNC_SECRET=... node scripts/hq-sync.mjs --status                # is the fleet paused?
//
// FLEET_SYNC_SECRET must match the Netlify environment variable of the same name. It is never printed.
// FLEET_SYNC_URL defaults to https://sunsteadstudio.com/.netlify/functions/fleet-sync.
// Run it on a schedule on the HQ machine (every 5 minutes is plenty), or have HQ call the endpoint itself
// with the same signature: X-Fleet-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">.
//
// Export shape (every list is optional; send only what changed, or everything with "full": true):
// {
//   "source": "hq",
//   "full": true,                      // or ["clients","pods"]: rows not in this push are removed from those lists
//   "clients": [{ "id": "carone", "business_name": "Carone Care Maintenance", "plan": "core", "status": "live",
//                 "pod": "pod-1", "site_url": "https://...", "profile_id": "<portal account uuid, optional>",
//                 "health": "ok|warn|down", "last_check_at": "ISO time", "leads_30d": 4, "phone_leads_30d": 0,
//                 "mrr_cents": 15000, "updated_at": "ISO time" }],
//   "pods":    [{ "id": "pod-1", "name": "Pod 1", "kind": "worker", "status": "ok|degraded|down",
//                 "client_count": 3, "capacity": 25, "last_heartbeat_at": "ISO time" }],
//   "queue":   [{ "id": "q_123", "kind": "lead_reply|followup_day2|followup_day7|review_request|report",
//                 "client_id": "carone", "status": "queued|held|sent|failed", "scheduled_for": "ISO time",
//                 "attempts": 0, "last_error": null }],
//   "money":   [{ "day": "2026-12-06", "mrr_cents": 15000, "collected_cents": 0, "costs_cents": 0, "failed_payments": 0 }],
//   "risks":   [{ "id": "r_1", "client_id": "carone", "severity": "high|medium|low", "title": "Site check failed",
//                 "detail": "...", "opened_at": "ISO time", "resolved_at": null }]
// }
// Leads: leads_30d counts form submissions only; phone_leads_30d counts answered calls tagged "New lead".
// They are always reported separately.
//
// The response says whether the fleet is paused ({ "paused": true }). While paused, HQ pods must hold
// every outbound send (mark it "held" in the queue) and send nothing until a push or --status says
// paused is false.
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';

const secret = process.env.FLEET_SYNC_SECRET;
const url = process.env.FLEET_SYNC_URL || 'https://sunsteadstudio.com/.netlify/functions/fleet-sync';
if (!secret) { console.error('Set FLEET_SYNC_SECRET (the same value as on Netlify).'); process.exit(2); }

const sign = (body) => {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${body}`, 'utf8').digest('hex')}`;
};

async function main() {
  const arg = process.argv[2];
  if (arg === '--status') {
    const res = await fetch(url, { headers: { 'X-Fleet-Signature': sign('') } });
    console.log(res.status, await res.text());
    process.exit(res.ok ? 0 : 1);
  }
  let body;
  if (arg) body = readFileSync(arg, 'utf8');
  else if (process.env.HQ_EXPORT_URL) {
    const r = await fetch(process.env.HQ_EXPORT_URL);
    if (!r.ok) throw new Error(`HQ export answered ${r.status}`);
    body = await r.text();
  } else { console.error('Give an export file, or set HQ_EXPORT_URL.'); process.exit(2); }
  JSON.parse(body); // fail here, not on the server, if HQ's export is broken
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Fleet-Signature': sign(body) }, body });
  const text = await res.text();
  console.log(res.status, text);
  process.exit(res.ok ? 0 : 1);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
