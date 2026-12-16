// Per-client vendor costs: release them when a client stops paying for them, and check every month
// that nothing is still billing Sunstead for a client who left.
//
// Scope: costs Sunstead pays per client inside the plan price. Today that is a Retell phone number,
// agent and the call minutes they take (Front Desk) and a domain at Porkbun. Fixed overhead (Netlify,
// Google Workspace, Claude) is not per client and is not checked. Hosting never leaks per client.
//
// Teardown (stripe-webhook): when a Front Desk subscription ENDS (customer.subscription.deleted, or an
// update to an ended status; never a cancel request that is still running) or moves off Front Desk,
// the client's Retell number, agent and LLM are deleted in that same run. Each is tried twice; what
// still fails is logged as an orphan-number risk, shown in the admin view and emailed to the owner.
// Nothing fails silently.
//
// Monthly audit (rides the daily admin snapshot run, once per calendar month): compares what is live at
// each vendor with who is actually paying. One email, exceptions named by client, and no email at all
// when everything matches. A new kind of per-client cost joins the audit by being recorded in
// vendor_resources (see supabase/migration-vendors-dec6.sql); the registry check needs no new code.
const sb = require('./supabase');
const retell = require('./retell');
const email = require('./email');

// Plan names come from the catalog (the one place they live). A key that is no longer sold carries the
// name of the plan whose rules it follows.
const { PLANS } = require('./catalog');
const PLAN_NAMES = Object.fromEntries(Object.entries(PLANS).map(([k, p]) => [k, p.name]));
const RELEASE_ORDER = { phone_number: 0, agent: 1, llm: 2 }; // the number first, so no call reaches a deleted agent
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clientName = (acc, row) => (acc && (acc.business_name || acc.email)) || (row && row.business_name) || 'No client';

function prettyPhone(e164) {
  const d = String(e164 || '').replace(/\D/g, '');
  const n = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
  return n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : String(e164 || '');
}
function describe(row) {
  if (row.vendor === 'retell' && row.kind === 'phone_number') return `Retell number ${prettyPhone(row.external_id)}`;
  if (row.vendor === 'retell') return `Retell ${row.kind} ${row.external_id}`;
  if (row.vendor === 'porkbun') return `Domain ${row.external_id}`;
  return `${row.vendor} ${row.kind} ${row.external_id}`;
}

/* ======================= teardown ======================= */
async function logTeardown(entry) {
  try {
    await sb.db('POST', 'vendor_teardowns', { body: entry, prefer: 'return=minimal' });
  } catch (e) {
    console.error('[vendors] could not write the teardown log:', e.message, JSON.stringify(entry));
  }
}

async function alertOwner(account, trigger, lines) {
  const business = clientName(account);
  await email.sendEmail({
    to: email.OWNER,
    subject: `Phone line not released: ${business}`,
    text: `${business}'s Front Desk ${trigger === 'moved_off_front_desk' ? 'plan moved to a plan without phone answering' : 'subscription ended'}, and the phone line wasn't fully released at Retell. Until it is, Retell may keep billing for it (orphan-number risk).

${lines.join('\n')}

Release it in Retell (Phone numbers, then Agents). The next monthly cost audit clears this flag once the number is gone. The admin view lists it under Needs attention.

${email.siteUrl()}/portal/admin.html#/costs`,
  }).catch((e) => console.error('[vendors] could not email the owner about a failed teardown:', e.message));
}

// Releases a client's Retell resources. Never throws: the caller is the Stripe webhook, and the account
// is already marked inactive. Returns { released, failed, missing, error? }.
async function teardownFrontDesk(account, { trigger = 'subscription_ended', now = new Date(), retryDelayMs = 1500 } = {}) {
  const out = { released: [], failed: [], missing: false };
  const base = { account_id: account.id, business_name: account.business_name || account.email || null, vendor: 'retell', trigger };
  let rows;
  try {
    rows = await sb.db('GET', `vendor_resources?select=*&account_id=eq.${encodeURIComponent(account.id)}&vendor=eq.retell&status=in.(active,release_failed)`);
  } catch (e) {
    out.error = e.message;
    console.error('[vendors] teardown could not read the vendor records:', e.message);
    await logTeardown({ ...base, ok: false, attempts: 0, result: `Could not read the vendor records: ${e.message}` });
    await alertOwner(account, trigger, [`- The records of their Retell number and agent couldn't be read (${e.message}). Check Retell for anything still set up for them.`]);
    return out;
  }
  if (!rows || !rows.length) {
    out.missing = true;
    const result = 'No Retell number or agent is recorded for this client, so nothing was released automatically.';
    await logTeardown({ ...base, ok: false, attempts: 0, result });
    await alertOwner(account, trigger, [`- ${result} Check Retell for a number still set up for them.`]);
    return out;
  }
  rows.sort((a, b) => (RELEASE_ORDER[a.kind] ?? 9) - (RELEASE_ORDER[b.kind] ?? 9));
  for (const r of rows) {
    let ok = false, result = '', attempts = 0;
    while (attempts < 2 && !ok) {
      attempts += 1;
      try {
        result = (await retell.release(r.kind, r.external_id)).result;
        ok = true;
      } catch (e) {
        result = `${e.status ? `HTTP ${e.status}: ` : ''}${e.message}`;
        if (attempts < 2) await sleep(retryDelayMs);
      }
    }
    await logTeardown({ ...base, kind: r.kind, external_id: r.external_id, ok, attempts, result });
    await sb.db('PATCH', `vendor_resources?id=eq.${r.id}`, {
      body: ok ? { status: 'released', released_at: now.toISOString(), last_error: null } : { status: 'release_failed', last_error: result },
    }).catch((e) => console.error('[vendors] could not update a vendor record:', e.message));
    (ok ? out.released : out.failed).push({ kind: r.kind, external_id: r.external_id, result });
  }
  if (out.failed.length) {
    await alertOwner(account, trigger, out.failed.map((f) => `- ${describe({ vendor: 'retell', ...f })}: ${f.result} (tried twice)`));
  }
  console.log(`[vendors] Front Desk teardown for ${base.business_name || account.id}: ${out.released.length} released, ${out.failed.length} failed`);
  return out;
}

/* ======================= monthly audit ======================= */
async function porkbunDomains() {
  const apikey = process.env.PORKBUN_API_KEY, secretapikey = process.env.PORKBUN_SECRET_API_KEY;
  if (!apikey || !secretapikey) { const e = new Error('PORKBUN_API_KEY / PORKBUN_SECRET_API_KEY are not set'); e.missingKey = true; throw e; }
  const out = [];
  for (let start = 0; start < 20000; start += 1000) {
    const res = await fetch('https://api.porkbun.com/api/json/v3/domain/listAll', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apikey, secretapikey, start: String(start) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status !== 'SUCCESS') throw new Error(`Porkbun said: ${String(data.message || res.status).slice(0, 200)}`);
    const list = data.domains || [];
    out.push(...list);
    if (list.length < 1000) break;
  }
  return out;
}
const autoRenewOn = (d) => d.autoRenew === true || String(d.autoRenew) === '1' || String(d.autoRenew).toLowerCase() === 'yes';
const normDomain = (s) => String(s || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '');

// Compares live vendor items with who is paying. `deps` lets tests pass fake listings.
async function audit({ now = new Date(), deps = {} } = {}) {
  const listNumbers = deps.listPhoneNumbers || retell.listPhoneNumbers;
  const listAgents = deps.listAgents || retell.listAgents;
  const listDomains = deps.porkbunDomains || porkbunDomains;
  const retellReady = deps.retellConfigured != null ? deps.retellConfigured : retell.configured();

  const [profiles, resources, openTeardowns] = await Promise.all([
    sb.db('GET', 'profiles?select=id,email,business_name,plan,plan_status,domain,is_admin&limit=5000'),
    sb.db('GET', 'vendor_resources?select=*&limit=5000'),
    sb.db('GET', 'vendor_teardowns?select=*&ok=eq.false&resolved_at=is.null&order=created_at.asc&limit=500'),
  ]);
  const accounts = new Map((profiles || []).map((p) => [p.id, p]));
  const isActive = (acc) => !!(acc && acc.plan_status === 'active' && !acc.is_admin);
  const covers = (acc, needs) => isActive(acc) && (!needs || acc.plan === needs);
  const why = (acc, needs) => (!acc ? 'it isn’t linked to any client account' : !isActive(acc) ? 'their plan has ended' : `they’re on ${PLAN_NAMES[acc.plan] || acc.plan}, which doesn’t include it`);
  const exceptions = [];
  const checked = {};
  const liveChecked = new Set();
  const add = (x) => exceptions.push({ severity: 'high', ...x });

  /* Retell: every live number and agent must belong to an active Front Desk client (or be Sunstead's own). */
  const liveRetell = new Set();
  if (retellReady) {
    try {
      const [numbers, agents] = await Promise.all([listNumbers(), listAgents()]);
      liveChecked.add('retell');
      checked.retell = { numbers: numbers.length, agents: agents.length };
      const rec = (kind, id) => (resources || []).find((r) => r.vendor === 'retell' && r.kind === kind && r.external_id === id);
      for (const n of numbers) {
        liveRetell.add(n.phone_number);
        if (retell.isHouse(n.nickname)) continue;
        const row = rec('phone_number', n.phone_number);
        const acc = row && accounts.get(row.account_id);
        if (row && covers(acc, row.needs_plan || 'front_desk')) continue;
        add({ client: clientName(acc, row), vendor: 'retell', item: `Retell number ${prettyPhone(n.phone_number)}`, problem: `still live, but ${why(acc, 'front_desk')}${row && row.status === 'released' ? ' (it was marked released)' : ''}`, action: 'Release the number in Retell' });
      }
      for (const a of agents) {
        liveRetell.add(a.agent_id);
        if (retell.isHouse(a.agent_name)) continue;
        const row = rec('agent', a.agent_id);
        const acc = row && accounts.get(row.account_id);
        if (row && covers(acc, row.needs_plan || 'front_desk')) continue;
        add({ client: clientName(acc, row), vendor: 'retell', item: `Retell agent “${a.agent_name || a.agent_id}”`, problem: `still set up, but ${why(acc, 'front_desk')}`, action: 'Delete the agent in Retell' });
      }
    } catch (e) {
      add({ client: null, vendor: 'retell', item: 'Retell account', problem: `couldn’t be checked: ${e.message}`, action: 'The audit runs again next month; check Retell by hand if a client left' });
    }
  } else {
    const anyRetell = (resources || []).some((r) => r.vendor === 'retell' && r.status !== 'released') || (profiles || []).some((p) => p.plan === 'front_desk') || (openTeardowns || []).length;
    if (anyRetell) add({ client: null, vendor: 'retell', item: 'Retell account', problem: 'not checked: RETELL_API_KEY isn’t set in Netlify', action: 'Add the key so live numbers can be compared with Front Desk clients' });
  }

  /* Porkbun: a cancelled client's domain transfers back for free, so it should not still be here, and
     must not renew on Sunstead's card. */
  const houseDomains = new Set(String(process.env.PORKBUN_HOUSE_DOMAINS || 'sunsteadstudio.com').split(',').map(normDomain).filter(Boolean));
  const domainOwner = (d) => {
    const row = (resources || []).find((r) => r.vendor === 'porkbun' && r.kind === 'domain' && normDomain(r.external_id) === d);
    if (row) return { row, acc: accounts.get(row.account_id) };
    const acc = (profiles || []).find((p) => normDomain(p.domain) === d);
    return { row: null, acc };
  };
  try {
    const domains = await listDomains();
    liveChecked.add('porkbun');
    checked.porkbun = { domains: domains.length };
    for (const d of domains) {
      const name = normDomain(d.domain);
      if (!name || houseDomains.has(name)) continue;
      const { row, acc } = domainOwner(name);
      if (isActive(acc)) continue;
      const renew = autoRenewOn(d);
      const transfer = row && row.transfer_started_at ? `transfer back started ${String(row.transfer_started_at).slice(0, 10)} but not finished` : 'transfer back not started';
      add({
        client: clientName(acc, row), vendor: 'porkbun', item: `Domain ${name}`,
        problem: !acc ? `in Sunstead’s Porkbun account but not linked to any client${renew ? '; auto-renew is ON' : ''}` : `their plan has ended and the domain is still in Sunstead’s Porkbun account: ${transfer}; auto-renew is ${renew ? 'ON' : 'off'}`,
        action: renew ? 'Turn auto-renew off, then send them the transfer code (the transfer back is free)' : 'Send them the transfer code (the transfer back is free)',
      });
    }
  } catch (e) {
    const anyDomains = (resources || []).some((r) => r.vendor === 'porkbun' && r.status === 'active') || (profiles || []).some((p) => p.domain && !isActive(p) && !p.is_admin);
    if (e.missingKey) {
      if (anyDomains) add({ client: null, vendor: 'porkbun', item: 'Porkbun account', problem: 'not checked: PORKBUN_API_KEY and PORKBUN_SECRET_API_KEY aren’t set in Netlify', action: 'Add the keys so cancelled clients’ domains are checked for auto-renew and transfer back' });
    } else {
      add({ client: null, vendor: 'porkbun', item: 'Porkbun account', problem: `couldn’t be checked: ${e.message}`, action: 'The audit runs again next month' });
    }
  }

  /* Anything else recorded per client (future vendors), where no live listing was checked: the record
     says it is active, so the client must still be paying for it. */
  for (const r of (resources || []).filter((x) => x.status === 'active' && !liveChecked.has(x.vendor))) {
    if (r.vendor === 'porkbun' || r.vendor === 'retell') continue; // reported above, from the live listing or the missing key
    const acc = accounts.get(r.account_id);
    if (covers(acc, r.needs_plan)) continue;
    add({ client: clientName(acc, r), vendor: r.vendor, item: describe(r), problem: `recorded as active, but ${why(acc, r.needs_plan)}`, action: `Cancel it with ${r.vendor}, then mark it released` });
  }

  /* Failed teardowns stay flagged until the item is gone from Retell. */
  const resolved = [];
  for (const t of openTeardowns || []) {
    if (liveChecked.has('retell') && (!t.external_id || !liveRetell.has(t.external_id))) { resolved.push(t.id); continue; }
    add({ client: t.business_name || 'Unknown client', vendor: 'retell', item: t.external_id ? describe({ vendor: 'retell', kind: t.kind, external_id: t.external_id }) : 'Retell line', problem: `orphan-number risk: release failed on ${String(t.created_at).slice(0, 10)} (${t.result || 'no answer'})`, action: 'Release it in Retell' });
  }
  if (resolved.length) {
    await sb.db('PATCH', `vendor_teardowns?id=in.(${resolved.join(',')})`, { body: { resolved_at: now.toISOString() } }).catch(() => {});
  }
  // One line per item: the live listing and the teardown log can both name the same number.
  const seen = new Set();
  const unique = exceptions.filter((x) => { const k = `${x.vendor}|${x.item}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { exceptions: unique, checked, resolved: resolved.length };
}

function auditEmail(exceptions, now = new Date()) {
  const month = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return {
    subject: `Cost audit, ${month}: ${exceptions.length} ${exceptions.length === 1 ? 'thing' : 'things'} to fix`,
    text: `The monthly check of per-client vendor costs found ${exceptions.length === 1 ? 'one item' : `${exceptions.length} items`} still costing money without a client paying for it.

${exceptions.map((x) => `- ${x.client || 'Sunstead'} · ${x.item}: ${x.problem}. ${x.action}.`).join('\n')}

Fixed costs (Netlify, Google Workspace, Claude) aren't part of this check. When everything matches, this email doesn't come.

${email.siteUrl()}/portal/admin.html#/costs`,
  };
}

// Runs the audit, stores the result, and emails the owner only when something doesn't match.
async function runAudit({ now = new Date(), deps } = {}) {
  const r = await audit({ now, deps });
  let emailed = false;
  if (r.exceptions.length) {
    try { await email.sendEmail({ to: email.OWNER, ...auditEmail(r.exceptions, now) }); emailed = true; } catch (e) {
      console.error('[vendors] could not email the cost audit:', e.message);
    }
  }
  await sb.db('POST', 'vendor_audit_runs', { body: { ran_at: now.toISOString(), month: now.toISOString().slice(0, 7), exceptions: r.exceptions, checked: r.checked, emailed }, prefer: 'return=minimal' });
  return { ...r, emailed };
}

// Once per calendar month, from the daily admin snapshot run.
async function maybeMonthlyAudit(now = new Date(), deps) {
  const month = now.toISOString().slice(0, 7);
  const done = await sb.db('GET', `vendor_audit_runs?select=id&month=eq.${month}&limit=1`);
  if (done && done.length) return null;
  return runAudit({ now, deps });
}

module.exports = { teardownFrontDesk, audit, runAudit, maybeMonthlyAudit, auditEmail, prettyPhone, describe };
