// Owner view → Fleet. Admins only; internal tooling, never client-visible.
//
// Reads ({ read }): overview, clients, client, pods, pod, river, money, board. Each one carries the
// strip every Fleet screen shows: Fleet Pause, and what is open on the vulnerability board.
//
// Actions ({ action }), every one written to the audit log:
//   pod_stop       any admin: stop a check for everyone ('all') or one client. No deploy.
//   pod_resume     the owner only (the same rule as Fleet Pause)
//   pod_run        run one check for one client now; `full` asks for the fuller test where there is
//                  one; `drill` makes up a failure instead, to prove the alert reaches you
//   vuln_file      put something on the vulnerability board by hand
//   vuln_fix       "fix applied": still open, waiting for proof
//   vuln_verify    close one filed by hand, with what was checked written down
//   vuln_rescan    scan again now: the only way a scanned item closes
//   review_decide  approve (posts that exact reply to Google in the client's name) or skip a drafted reply
//   spam_rescue    a request held as spam is real: count it and send the client their alert now
//   spam_keep      it is spam: mark it looked at
//
// The two that reach outside (posting a reply, emailing a client) are never one tap: the first press
// comes back with a sentence saying exactly what will happen, and only the second press does it.
const sb = require('../lib/supabase');
const fleet = require('../lib/fleet');
const pods = require('../lib/pods');
const vulns = require('../lib/vulns');
const view = require('../lib/fleet-view');
const roster = require('../lib/fleet-roster');
const fleetPods = require('../lib/fleet-pods');
const consoleData = require('../lib/admin-console');
const confirm = require('../lib/confirm');
const mail = require('../lib/email');
const replies = require('../lib/gbp-replies');
const { forms: formOwners } = require('../lib/form-owners');
const { requireAdmin } = require('../lib/admin-data');
const { audit } = require('../lib/audit');
const { json, bearer, parseBody } = require('../lib/http');

const STATION = fleetPods.STATION;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const RUN_BUDGET_MS = 8500;   // a button press has about ten seconds

const queue = () => consoleData.overview().then((o) => o.exceptions, () => []);

const READS = {
  overview: async (b, admin) => view.overview({ admin, queue: await queue() }),
  clients: async (b, admin) => view.clientsList({ admin, queue: await queue() }),
  client: async (b, admin) => (KEY.test(String(b.key || '')) ? view.dossier(String(b.key), { admin, queue: await queue() }) : null),
  pods: (b, admin) => view.podsList({ admin }),
  pod: (b, admin) => view.podPage(String(b.key || ''), { admin }),
  river: (b, admin) => view.riverView({ admin, before: b.before, client: b.client, source: b.source }),
  money: (b, admin) => view.moneyView({ admin }),
  board: (b, admin) => view.boardView({ admin }),
};

async function clientFor(key) {
  if (!KEY.test(String(key || ''))) return null;
  const { clients } = await roster.roster();
  return { c: roster.find(clients, String(key)), clients };
}
const log = (admin, row) => audit({ station: STATION, actor: admin.email, outcome: 'done', ...row });

// The address a form's alert goes to: the code map first, then a route saved in the owner view.
async function alertAddress(formName) {
  const owner = formOwners[formName] || null;
  if (owner && owner.ownerEmail) return { to: owner.ownerEmail, business: owner.business, house: !!owner.house };
  const rows = await sb.db('GET', `form_routes?select=alert_email,business_name,form_name&form_name=eq.${encodeURIComponent(formName)}&limit=1`).catch(() => []);
  const r = rows && rows[0];
  return { to: (r && r.alert_email) || null, business: (owner && owner.business) || (r && r.business_name) || formName, house: !!(owner && owner.house) };
}

const ACTIONS = {
  async pod_stop(b, admin) {
    const pod = fleetPods.byKey[b.pod];
    if (!pod) return [422, { error: 'Pick a check first.' }];
    const scope = b.scope == null || b.scope === 'all' ? 'all' : String(b.scope);
    let who = 'every client';
    if (scope !== 'all') { const f = await clientFor(scope); if (!f || !f.c) return [422, { error: 'That client isn\'t on the roster.' }]; who = f.c.business; }
    const row = await pods.setSwitch(pod.key, scope === 'all' ? 'all' : scope, true, { by: admin.email, reason: clip(b.reason, 300) || null });
    await log(admin, { kind: 'pod.stop', item: pod.key, target: scope, detail: `${pod.name} stopped for ${who}${row.reason ? `: ${row.reason}` : ''}` });
    return [200, { ok: true, did: 'stopped', pod: pod.key, scope, message: `${pod.name} is stopped for ${who}. It will not run again until the owner resumes it.` }];
  },
  async pod_resume(b, admin) {
    const pod = fleetPods.byKey[b.pod];
    if (!pod) return [422, { error: 'Pick a check first.' }];
    const scope = b.scope == null || b.scope === 'all' ? 'all' : String(b.scope);
    if (!KEY.test(scope)) return [422, { error: 'Bad request' }];
    if (!fleet.isOwner(admin)) {
      await audit({ station: STATION, kind: 'pod.resume', item: pod.key, actor: admin.email, target: scope, outcome: 'refused', detail: 'Only the owner can resume a check.' });
      return [403, { error: 'Only the owner can resume a check.' }];
    }
    await pods.setSwitch(pod.key, scope, false, { by: admin.email });
    await log(admin, { kind: 'pod.resume', item: pod.key, target: scope, detail: `${pod.name} resumed${scope === 'all' ? ' for every client' : ` for ${scope}`}. It runs again at its next scheduled time.` });
    return [200, { ok: true, did: 'resumed', pod: pod.key, scope, message: `${pod.name} is running again. Its next run is at its usual time.` }];
  },
  async pod_run(b, admin) {
    const pod = fleetPods.byKey[b.pod];
    if (!pod) return [422, { error: 'Pick a check first.' }];
    const f = await clientFor(b.client);
    if (!f || !f.c) return [422, { error: 'Pick a client to run it for.' }];
    const drill = b.drill === true;
    if (!drill) { const why = pod.applies(f.c); if (why) return [409, { error: `This check doesn't apply to ${f.c.business}: ${why}.` }]; }
    const r = await fleetPods.runPod(pod.key, { clients: f.clients, only: drill ? null : f.c.key, simulate: drill ? f.c.key : null, full: b.full === true, actor: admin.email, budgetMs: RUN_BUDGET_MS });
    const one = r.results.find((x) => x.client === f.c.key) || null;
    if (!drill) await log(admin, { kind: 'pod.run', item: pod.key, target: f.c.key, businessId: f.c.profileId, outcome: one && (one.outcome === 'failed' || one.outcome === 'problem') ? 'failed' : 'done', detail: `${pod.name} run by hand for ${f.c.business}: ${one ? clip(one.summary, 300) : 'no result'}` });
    return [200, { ok: true, did: drill ? 'drill' : 'run', pod: pod.key, client: f.c.key, result: one, logged: r.logged }];
  },

  async vuln_file(b, admin) {
    const r = await vulns.file({ title: b.title, severity: b.severity, exposed: b.exposed, fix: b.fix, owner: b.owner, scope: 'manual' }, admin.email);
    if (r.error) return [422, { error: r.error }];
    await log(admin, { kind: 'vuln.filed', item: r.row && r.row.id, detail: `${vulns.SEV_WORDS[b.severity]}: ${clip(b.title, 200)}` });
    return [200, { ok: true, row: r.row }];
  },
  async vuln_fix(b, admin) {
    const r = await vulns.claimFix(b.id, admin.email);
    if (r.error) return [r.status || 422, { error: r.error }];
    await log(admin, { kind: 'vuln.fix_claimed', item: r.row.id, detail: `Fix applied, not yet verified: ${r.row.title}` });
    return [200, { ok: true, row: r.row, message: r.row.source === 'scan' ? 'Marked "fix applied". It stays open until a scan no longer finds it: press "Scan again".' : 'Marked "fix applied". It stays open until you verify it and write what you checked.' }];
  },
  async vuln_verify(b, admin) {
    const r = await vulns.verifyByHand(b.id, b.how, admin.email);
    if (r.error) return [r.status || 422, { error: r.error, needsScan: !!r.needsScan }];
    await log(admin, { kind: 'vuln.verified', item: r.row.id, detail: `Verified by hand: ${r.row.title}. Checked: ${clip(b.how, 300)}` });
    return [200, { ok: true, row: r.row }];
  },
  async vuln_rescan(b, admin) {
    const row = await vulns.get(b.id, sb.db);
    if (!row) return [404, { error: 'That item no longer exists.' }];
    if (row.source !== 'scan') return [409, { error: 'This one was filed by hand, so a scan can\'t check it. Verify it and write what you checked.' }];
    const key = row.scope === 'platform' ? 'sunstead' : String(row.scope).replace(/^site:/, '');
    const f = await clientFor(key);
    if (!f || !f.c) return [409, { error: 'The site this was found on is no longer on the roster.' }];
    const r = await fleetPods.runPod('security.scan', { clients: f.clients, only: f.c.key, actor: admin.email, budgetMs: RUN_BUDGET_MS });
    const after = await vulns.get(b.id, sb.db);
    const one = r.results.find((x) => x.client === f.c.key) || null;
    const verified = !!(after && after.status === 'verified');
    await log(admin, { kind: verified ? 'vuln.verified' : 'pod.run', item: row.id, target: f.c.key, outcome: verified ? 'done' : 'gated', detail: verified ? `Verified by re-scan: ${row.title}` : `Re-scan still finds it: ${row.title}${after && after.last_result ? ` (${clip(after.last_result, 160)})` : ''}` });
    return [200, { ok: true, verified, row: after, result: one, message: verified ? 'The scan no longer finds it. Verified and closed.' : (one && one.outcome === 'failed' ? 'The scan could not finish, so nothing changed.' : 'The scan still finds it, so it stays open.') }];
  },

  async review_decide(b, admin) {
    if (!/^\d+$/.test(String(b.id || ''))) return [422, { error: 'Pick the review first.' }];
    const rows = await sb.db('GET', `gbp_reviews?select=*&id=eq.${b.id}&limit=1`);
    const rv = rows && rows[0];
    if (!rv) return [404, { error: 'That review is no longer on file.' }];
    if (!['drafted', 'failed'].includes(rv.draft_status)) return [409, { error: 'That reply was already decided.' }];
    const f = await clientFor(rv.business_id);
    const c = f && f.c;
    const source = `review:${rv.business_id}:${rv.review_id}`;
    const settle = (by) => fleetPods.settleFlag(sb.db, { sourceId: source, by });
    if (b.decision === 'skip') {
      await sb.db('PATCH', `gbp_reviews?id=eq.${rv.id}`, { body: { draft_status: 'skipped', decided_at: new Date().toISOString(), decided_by: admin.email }, prefer: 'return=minimal' });
      await settle(`${admin.email}: no reply`);
      await log(admin, { kind: 'review.skipped', item: rv.id, businessId: rv.business_id, detail: `No reply posted to the ${rv.stars}-star review${c ? ` for ${c.business}` : ''}` });
      return [200, { ok: true, did: 'skipped', message: 'No reply will be posted.' }];
    }
    if (b.decision !== 'approve') return [422, { error: 'Approve or skip.' }];
    const text = clip(b.text == null ? rv.draft : b.text, replies.MAX_REPLY);
    if (text.length < 10) return [422, { error: 'The reply is empty.' }];
    if (!c || !c.google || !c.google.gbp_location_id || !c.google.gbp_account_id) return [409, { error: 'Their Business Profile isn\'t connected, so nothing can be posted.' }];
    const sw = await pods.switches('gbp.reviews');
    if (!sw.ok || sw.all || sw.scopes[c.key]) return [409, { error: sw.ok ? 'The Google reviews check is stopped, so replies are not posted. The owner can resume it on its page.' : 'The stop switch can\'t be read right now, so nothing is posted.' }];
    let paused = null;
    try { paused = !!(await fleet.pauseState({ fresh: true })).paused; } catch (e) { paused = null; }
    if (paused !== false) return [409, { error: paused ? 'Fleet Pause is on. Nothing is posted in a client\'s name until the owner resumes.' : 'Fleet Pause can\'t be read right now, so nothing is posted.' }];
    const sentence = `This posts a public reply on Google, in ${c.business}'s name, to the ${rv.stars}-star review from ${clip(rv.reviewer, 60) || 'a customer'}. The reply will read: "${text}" Anyone can see it, and it can only be changed or removed in Google afterwards.`;
    const ask = confirm.need(b, sentence, ['review_decide', rv.id, text]);
    if (ask) return [409, ask];
    await sb.db('PATCH', `gbp_reviews?id=eq.${rv.id}`, { body: { draft: text, draft_status: 'approved', decided_at: new Date().toISOString(), decided_by: admin.email, error: null }, prefer: 'return=minimal' });
    try {
      await fleetPods.byKey['gbp.reviews'].postReply(c.google, rv.review_id, text, { fetch: (...a) => fetch(...a), env: process.env });
    } catch (e) {
      await sb.db('PATCH', `gbp_reviews?id=eq.${rv.id}`, { body: { draft_status: 'failed', error: clip(e.message, 300) }, prefer: 'return=minimal' }).catch(() => {});
      await audit({ station: STATION, kind: 'review.approved', item: rv.id, businessId: rv.business_id, actor: admin.email, outcome: 'failed', detail: `Google refused the reply: ${clip(e.message, 200)}` });
      return [502, { error: `Google did not accept the reply (${clip(e.message, 160)}). Nothing was posted; it is still waiting here.` }];
    }
    await sb.db('PATCH', `gbp_reviews?id=eq.${rv.id}`, { body: { draft_status: 'posted', posted_at: new Date().toISOString(), has_reply: true }, prefer: 'return=minimal' });
    await settle(`${admin.email}: reply posted`);
    await log(admin, { kind: 'review.approved', item: rv.id, businessId: rv.business_id, target: c.key, payload: { text }, detail: `Reply posted to the ${rv.stars}-star review for ${c.business}` });
    return [200, { ok: true, did: 'posted', message: 'The reply is posted on Google.' }];
  },

  async spam_rescue(b, admin) {
    if (!UUID.test(String(b.id || ''))) return [422, { error: 'Pick the request first.' }];
    const rows = await sb.db('GET', `leads?select=*&id=eq.${b.id}&limit=1`);
    const lead = rows && rows[0];
    if (!lead) return [404, { error: 'That request is no longer on file.' }];
    if (lead.classification !== 'spam') return [409, { error: 'That one isn\'t held as spam any more.' }];
    const route = await alertAddress(lead.form_name);
    const when = new Date(lead.received_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' });
    const sentence = route.to
      ? `This counts the request from ${clip(lead.contact_name, 60) || 'this sender'} as a real lead for ${route.business}, and emails it to their alert address now, with a line saying it arrived on ${when} and was held by the spam filter.`
      : `This counts the request from ${clip(lead.contact_name, 60) || 'this sender'} as a real lead for ${route.business}. No alert address is on file for them, so nothing is emailed: it only appears in their lead list.`;
    const ask = confirm.need(b, sentence, ['spam_rescue', lead.id, route.to ? 'email' : 'none']);
    if (ask) return [409, ask];
    await sb.db('PATCH', `leads?id=eq.${lead.id}`, { body: { classification: 'real', class_reason: `Held as spam (${clip(lead.class_reason, 120)}); checked by the owner on ${new Date().toISOString().slice(0, 10)} and counted as real` }, prefer: 'return=minimal' });
    let emailed = false, error = null;
    if (route.to && !route.house) {
      const lines = [['Note', `This request arrived on ${when} and was held by the spam filter. Sunstead checked it by hand and is passing it on.`], ['Name', lead.contact_name], ['Email', lead.email], ['Phone', lead.phone], ['Service', lead.service], ['Message', lead.message]]
        .filter(([, v]) => v).map(([k, v]) => `${k}: ${String(v).slice(0, 2000)}`).join('\n');
      try {
        await mail.sendEmail({ to: route.to, ...mail.templates.formLeadOwner(lead.contact_name || null, lines, lead.email ? {} : { noReply: true }), replyTo: lead.email || mail.OWNER });
        emailed = true;
      } catch (e) { error = clip(e.message, 200); }
    }
    await audit({ station: STATION, kind: 'spam.rescued', item: lead.id, businessId: lead.business_id, actor: admin.email, target: lead.form_name, outcome: error ? 'failed' : 'done', detail: `Held request counted as real for ${route.business}${emailed ? ' and emailed to their alert address' : error ? `; the alert email failed (${error})` : '; no alert address on file, nothing emailed'}` });
    if (error) return [502, { error: `It is counted as a real lead now, and the alert email did not send (${error}). Forward it by hand.` }];
    return [200, { ok: true, did: 'rescued', emailed, message: emailed ? `Counted as a real lead and emailed to ${route.business}.` : 'Counted as a real lead. Nothing was emailed: no alert address is on file.' }];
  },
  async spam_keep(b, admin) {
    if (!UUID.test(String(b.id || ''))) return [422, { error: 'Pick the request first.' }];
    const rows = await sb.db('GET', `leads?select=id,classification,class_reason,business_id,form_name&id=eq.${b.id}&limit=1`);
    const lead = rows && rows[0];
    if (!lead) return [404, { error: 'That request is no longer on file.' }];
    if (lead.classification !== 'spam') return [409, { error: 'That one isn\'t held as spam any more.' }];
    const CHECKED = fleetPods.byKey['spam.check'].CHECKED;
    if (!String(lead.class_reason || '').includes(CHECKED)) await sb.db('PATCH', `leads?id=eq.${lead.id}`, { body: { class_reason: `${clip(lead.class_reason, 200)} ${CHECKED}`.trim() }, prefer: 'return=minimal' });
    await log(admin, { kind: 'spam.kept', item: lead.id, businessId: lead.business_id, target: lead.form_name, detail: 'Looked at by hand: it is spam. Not counted, nobody emailed.' });
    return [200, { ok: true, did: 'kept', message: 'Marked as looked at. It stays out of the lead count.' }];
  },
};

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const admin = await requireAdmin(bearer(event)).catch(() => null);
  if (!admin) return json(403, { error: 'Only the owner view can do that.' });
  const body = parseBody(event);
  if (!body) return json(400, { error: 'Bad request' });
  try {
    if (body.read) {
      const fn = READS[body.read];
      if (!fn) return json(400, { error: 'Unknown screen.' });
      const out = await fn(body, admin);
      if (!out) return json(404, { error: 'That isn\'t on the roster.' });
      return json(200, { ok: true, ...out });
    }
    const fn = ACTIONS[body.action];
    if (!fn) return json(400, { error: 'Unknown action.' });
    const [status, out] = await fn(body, admin);
    return json(status, out);
  } catch (e) {
    console.error('[fleet-admin]', body.read || body.action, e.message);
    if (body.action) await audit({ station: STATION, kind: `fleet.${String(body.action).slice(0, 40)}`, actor: admin.email, outcome: 'failed', detail: String(e.message || e).slice(0, 300) });
    return json(500, { error: 'That did not go through. Please try again.' });
  }
};
