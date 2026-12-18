// The one list Sunstead's own functions read to know about kit clients: which form belongs to whom,
// where a lead alert goes, which GA4 tag is whose. It is GENERATED from clients/*/client.json into
// netlify/lib/clients.generated.json (form-owners.js and client-sites.js read that file), so a
// client's alert address and tag ID are typed once, in their own client.json, and nowhere else.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, listSlugs, readClient, loadTemplate, loadTier, tierBuilt } from './core.mjs';
import { makeSite } from './site.mjs';

export const REGISTRY_FILE = path.join(ROOT, 'netlify/lib/clients.generated.json');

export async function expectedRegistry() {
  const clients = [];
  for (const slug of listSlugs()) {
    const { client, errors } = readClient(slug);
    if (!client || errors.length || !tierBuilt(client.tier)) continue; // an unfinished file registers nothing
    const live = client.stage === 'live' && !client.sample;
    const row = { slug, form: `${slug}-quote`, business: client.business.display_name, stage: client.stage, sample: !!client.sample, tier: client.tier };
    if (live) {
      row.alert_emails = (client.lead_alerts && client.lead_alerts.alert_emails) || [];
      row.domain = (client.domain && client.domain.name) || null;
      row.ga4 = (client.google && client.google.ga4_measurement_id) || null;
      const T = await loadTemplate(client.template); const M = await loadTier(client.tier);
      row.pages = T.pages(makeSite({ client, slug, template: client.template, tier: M }), M).filter((p) => p.index !== false).map((p) => p.path);
    }
    clients.push(row);
  }
  return { note: 'GENERATED from clients/*/client.json by the client kit (npm run client:build). Never edit by hand.', clients };
}
export const registryText = async () => `${JSON.stringify(await expectedRegistry(), null, 2)}\n`;
export const registryCurrent = async () => fs.existsSync(REGISTRY_FILE) && fs.readFileSync(REGISTRY_FILE, 'utf8') === await registryText();
export async function writeRegistry() { const t = await registryText(); const changed = !fs.existsSync(REGISTRY_FILE) || fs.readFileSync(REGISTRY_FILE, 'utf8') !== t; if (changed) fs.writeFileSync(REGISTRY_FILE, t); return changed; }
