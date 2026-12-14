// Pod: form test.
//
// Every day, with no email sent and nothing read from the client's website: does each form have
// somewhere to send its alert, is the form handler deployed, and what became of the last test email.
// Once a week (or when the owner presses "Run now"): is each form still on its page with the hidden
// field that catches bots (the one time the page is downloaded: a form can sit anywhere on it), and
// one marked test goes through the real form handler, exactly as a submission from the website would.
// It is tagged TEST-SWEEP, so it goes to the studio inbox only, is stored as a test and is never
// counted as a lead. The email is then traced: the mail service is asked what happened to it, until
// it says "delivered".
//
// What this cannot see, and says so: Netlify receiving the visitor's form post and passing it on
// (that leg is proven by a real submission from a phone), and which folder the inbox filed it in.
const mail = require('../email');
const { DAY, get, plural, loudest, sleep } = require('./_util');

const FULL_EVERY_DAYS = 6.5;      // a real test email at most about once a week
const TRACE_LATE_MS = 3600000;    // accepted by the mail service and not delivered an hour later is a problem
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Where on the site a form lives: the page it was found on last time, then the likely ones.
function candidates(c, name, remembered) {
  const pages = (c.site && c.site.pages) || ['/'];
  const likely = pages.filter((p) => /contact|quote/.test(p)).concat(['/'], pages);
  return [...new Set([remembered && remembered[name], ...likely].filter(Boolean))].slice(0, 8);
}

// null: the pages answered and the form isn't on them. { unread }: no page could be read at all
// (the site is down or erroring), which says nothing about the form.
async function findOnSite(c, name, ctx, remembered, cache) {
  let read = 0;
  for (const p of candidates(c, name, remembered)) {
    if (!cache[p]) cache[p] = await get(ctx.fetch, c.origin + p, { timeout: 12000, whole: true });
    const page = cache[p];
    if (page.error || page.status >= 500) continue;
    read += 1;
    if (page.status >= 400) continue;
    const tag = (page.text.match(new RegExp(`<form\\b[^>]*\\bname=(["'])${esc(name)}\\1[^>]*>`, 'i')) || [])[0];
    if (!tag) continue;
    return { page: p, post: /\bmethod=(["'])post\1/i.test(tag), trap: /name=(["'])bot-field\1/i.test(page.text) };
  }
  return read ? null : { unread: true };
}

// What the mail service says happened to an email. null when it can't be asked.
async function trace(id, ctx) {
  const key = ctx.env.RESEND_API_KEY;
  if (!id || !key) return null;
  try {
    const res = await ctx.fetch(`https://api.resend.com/emails/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${key}` } });
    if (res.status === 401 || res.status === 403) return { readable: false };
    if (!res.ok) return null;
    const body = await res.json().catch(() => ({}));
    return { readable: true, event: body.last_event || null };
  } catch (e) { return null; }
}

async function fullTest(c, form, ctx) {
  const token = `${ctx.now.toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 8)}`;
  const sent = [];
  const stop = mail.watch((msg, res) => sent.push({ to: [].concat(msg.to || []).map((a) => String(a).toLowerCase()), id: res && res.id, error: res && res.error, held: !!(res && res.held) }));
  let res, body = {};
  try {
    res = await require('../../functions/form-forward').handler({
      httpMethod: 'POST', headers: { 'x-forward-secret': ctx.env.FORM_FORWARD_SECRET || '' }, queryStringParameters: null,
      body: JSON.stringify({ form_name: form.name, site_url: c.origin || undefined, data: { name: 'Sunstead form test', message: `TEST-SWEEP ${token}. A scheduled test of this form. Not a customer.` } }),
    });
    try { body = JSON.parse(res.body || '{}'); } catch { body = {}; }
  } finally { stop(); }
  const out = { at: ctx.now.toISOString(), form: form.name, token, http: res ? res.statusCode : null, emails: sent.length, problems: [] };
  if (!res || res.statusCode !== 200 || !body.forwarded || !body.test) { out.problems.push(`The form handler answered HTTP ${res ? res.statusCode : 'nothing'} to the test, so a real request would not have been forwarded`); return out; }
  const studio = String(mail.OWNER).toLowerCase();
  if (sent.some((m) => m.to.some((a) => a !== studio))) out.problems.push('The test email went somewhere other than the studio inbox');
  const first = sent.find((m) => m.id) || null;
  if (!sent.length || sent.every((m) => m.error)) out.problems.push(`The mail service refused the test email (${(sent[0] && sent[0].error) || 'nothing was sent'})`);
  out.mailId = first ? first.id : null;
  // Stored as a test (Sunstead's own form isn't stored at all).
  if (!form.house) {
    const rows = await ctx.db('GET', `leads?select=id,classification&form_name=eq.${encodeURIComponent(form.name)}&message=ilike.*${encodeURIComponent(token)}*&limit=1`).catch(() => []);
    out.stored = rows && rows[0] ? rows[0].classification : null;
    if (!out.stored) out.problems.push('The test was not stored, so a real request would be missing from the lead list');
    else if (out.stored !== 'test') out.problems.push(`The test was stored as "${out.stored}", so it would be counted wrongly`);
  }
  // Ask the mail service what happened to it; it usually knows within a few seconds.
  if (out.mailId) {
    for (let i = 0; i < 3; i++) {
      const t = await trace(out.mailId, ctx);
      if (!t) { out.trace = 'unknown'; break; }
      if (!t.readable) { out.trace = 'unreadable'; break; }
      out.trace = t.event || 'sent';
      if (['delivered', 'bounced', 'complained', 'failed'].includes(out.trace)) break;
      await sleep(ctx.traceWaitMs == null ? 1500 : ctx.traceWaitMs);
    }
  }
  return out;
}

const TRACE_WORDS = {
  delivered: 'delivered to the studio inbox\'s mail server',
  unreadable: 'accepted by the mail service (this key can send but not read delivery, so it can\'t be traced further)',
  unknown: 'accepted by the mail service (it didn\'t answer when asked about delivery)',
};

module.exports = {
  key: 'form.test',
  name: 'Form test',
  does: 'Every day: the form handler answers and each form has somewhere to send its alert. Once a week: each form is still on its page, and one marked test goes through the real form handler and is traced to the studio inbox\'s mail server.',
  watching: 'A form that has left its page, a handler that stopped forwarding, a test email that never arrived.',
  schedule: 'Daily at 13:00 UTC; one real test email a week',
  every: { days: 1, hourUtc: 13 },
  thresholds: { fullTestEveryDays: 7, traceLateMinutes: TRACE_LATE_MS / 60000 },
  applies: (c) => (c.forms.length ? null : 'No form on file'),
  FULL_EVERY_DAYS, trace,
  async run(c, ctx) {
    const prev = (ctx.last && ctx.last.detail) || {};
    const problems = [], notes = [], foundOn = {};
    const cache = {};
    let full = prev.full || null;
    // The weekly part is due: never run, failed last time, about a week old, or the owner asked.
    const weekly = !!(ctx.full || !full || full.failed || (ctx.now.getTime() - Date.parse(full.at)) > FULL_EVERY_DAYS * DAY);
    // 1. Each form, on its page. Weekly only: it is the one read of a whole page this check makes.
    const lookAtPages = !!c.site && (weekly || !prev.foundOn);
    if (c.site && !lookAtPages) Object.assign(foundOn, prev.foundOn);
    if (lookAtPages) {
      for (const f of c.forms.filter((x) => c.site.forms.includes(x.name))) {
        const hit = await findOnSite(c, f.name, ctx, prev.foundOn, cache);
        if (hit && hit.unread) {
          notes.push(`the page for "${f.name}" could not be read this time (a site that is down is site health's to report)`);
          if (prev.foundOn && prev.foundOn[f.name]) foundOn[f.name] = prev.foundOn[f.name];
          continue;
        }
        if (!hit) { problems.push({ tier: 'today', text: `The form "${f.name}" was not found on the website` }); continue; }
        foundOn[f.name] = hit.page;
        if (!hit.post) problems.push({ tier: 'today', text: `The form "${f.name}" on ${hit.page} doesn't send by POST` });
        if (!hit.trap) notes.push(`"${f.name}" has no hidden bot field`);
      }
    }
    // 2. Somewhere to send the alert.
    for (const f of c.forms) if (f.lead && !f.house && !f.test && !f.alertOnFile) notes.push(`"${f.name}" has no alert address on file, so its requests reach the studio inbox only`);
    // 3. The handler itself answers (405 to a GET means it is deployed and refusing the wrong method).
    const site = String(ctx.env.SITE_URL || '').replace(/\/$/, '');
    let handler = null;
    // One handler serves every client, so it is asked once per run, not once per client.
    const once = ctx.once || ((k, fn) => fn());
    if (site) { const h = await once('form-handler', () => get(ctx.fetch, `${site}/.netlify/functions/form-forward`, { timeout: 8000, max: 2000 })); handler = h.error ? h.error : h.status; if (h.error || h.status !== 405) problems.push({ tier: 'now', text: `The form handler did not answer as expected (${h.error || `HTTP ${h.status}`})` }); }

    // 4. The weekly real test, or the trace of the last one.
    const quote = c.forms.find((f) => f.lead) || c.forms[0];
    // A test that failed is tried again at the next run, not a week later.
    if (weekly && quote && !problems.some((p) => p.tier === 'now')) {
      if (!ctx.env.RESEND_API_KEY) {
        problems.push({ tier: 'now', text: 'The mail service key (RESEND_API_KEY) isn\'t set, so no alert email can leave, the test included' });
      } else {
        full = await fullTest(c, quote, ctx);
        full.failed = full.problems.length > 0;
        full.problems.forEach((t) => problems.push({ tier: 'now', text: t }));
      }
    } else if (full && full.mailId && !['delivered', 'unreadable', 'unknown'].includes(full.trace)) {
      const t = await trace(full.mailId, ctx);
      if (t && t.readable) full = { ...full, trace: t.event || full.trace };
    }
    if (full && full.mailId && !full.failed) {
      if (['bounced', 'complained', 'failed'].includes(full.trace)) problems.push({ tier: 'now', text: `The test email of ${full.at.slice(0, 10)} was not delivered (the mail service says "${full.trace}")` });
      else if (full.trace !== 'delivered' && !TRACE_WORDS[full.trace] && ctx.now.getTime() - Date.parse(full.at) > TRACE_LATE_MS) problems.push({ tier: 'now', text: `The test email of ${full.at.slice(0, 10)} was accepted by the mail service and still isn't delivered` });
    }

    const detail = { forms: c.forms.map((f) => f.name), foundOn, pagesAt: lookAtPages ? ctx.now.toISOString() : (prev.pagesAt || null), handler, notes, full: full ? { ...full, problems: undefined } : null };
    const fullLine = !full ? 'No test email has been sent yet.'
      : full.failed ? `The test of ${full.at.slice(0, 10)} through "${full.form}" did not pass; it is tried again at the next run.`
      : `Test email of ${full.at.slice(0, 10)} through "${full.form}": ${TRACE_WORDS[full.trace] || (full.trace ? `the mail service says "${full.trace}"` : 'sent')}${full.stored ? ', stored as a test' : ''}.`;
    if (problems.length) return { outcome: 'problem', tier: loudest(problems.map((p) => p.tier)), title: `${c.business}: the form test found a problem`, summary: `${problems.map((p) => p.text).join('. ')}. ${fullLine}`, detail };
    const wiring = !c.site ? 'No website: the form is reached only by a signed post'
      : lookAtPages ? `${plural(Object.keys(foundOn).length, 'form')} found on the site`
      : `${plural(Object.keys(foundOn).length, 'form')} on the site at the weekly look${detail.pagesAt ? ` (${detail.pagesAt.slice(0, 10)})` : ''}`;
    return { outcome: 'ok', summary: `${wiring}${handler === 405 ? ', handler deployed' : ''}. ${fullLine}${notes.length ? ` Notes: ${notes.join('; ')}.` : ''}`, detail };
  },
};
