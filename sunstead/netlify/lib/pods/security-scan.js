// Pod: security scan. Once a week it looks at each website from the outside, the way anyone on the
// internet can, and writes what it finds on the vulnerability board. On Sunstead's own entry it also
// checks a few settings of the platform itself.
//
// The board's rule lives here in practice: a finding this scan opened can only be closed by a later
// scan that no longer finds it. Nobody ticks one off. A check that couldn't be made this time
// (the page didn't load) changes nothing: the finding stays as it was.
//
// It never logs in, never submits anything and never reads a secret's value: for the platform keys
// it only reports whether each one is set.
//
// It is light on the site it scans: the first 256 KB of the home page and the headers of two other
// addresses, once a week. And it never guesses: a site that didn't answer (or answered with a server
// error) is "could not be checked", not a finding.
const { tagsIn } = require('../client-sites');
const vulns = require('../vulns');
const { get, answers, plural, PAGE_CAP } = require('./_util');

const HEAVY_SMALL = 2000000, HEAVY_SOON = 5000000;   // bytes of home-page HTML
const mb = (b) => `${(b / 1048576).toFixed(1)} MB`;
const kb = (b) => `${Math.round(b / 1024)} KB`;

async function siteFindings(c, ctx) {
  const out = [];
  const home = await get(ctx.fetch, `${c.origin}/`, { timeout: 15000 });
  const up = !home.error && home.status < 400;
  const h = up ? home.headers : {};
  const csp = h['content-security-policy'] || '';
  const fix = c.house ? 'Add it in netlify.toml under [[headers]] and deploy.' : 'Add it to the site\'s _headers file (or netlify.toml) and redeploy the site.';
  const add = (key, pass, severity, title, exposed, how, result) => out.push({ key, pass: up ? pass : null, severity, title: `${c.business}: ${title}`, exposed, fix: how, result });

  // http:// must hand over to https://
  const plain = await answers(ctx.fetch, `http://${c.domain}/`, { timeout: 10000, redirect: 'manual' });
  const loc = (plain.headers && plain.headers.location) || '';
  const told = !plain.error && plain.status < 500;   // a server error says nothing about https either way
  out.push({ key: 'https-redirect', pass: told ? (plain.status >= 300 && plain.status < 400 && /^https:\/\//i.test(loc)) : null, severity: 'soon',
    title: `${c.business}: the plain http address doesn't hand over to https`, exposed: 'A visitor who types the address without https stays on an unencrypted page, where a form they fill in can be read on the way.',
    fix: 'Turn on "Force HTTPS" for the site in Netlify (Domain management → HTTPS).', result: plain.error ? plain.error : !told ? `the site answered HTTP ${plain.status}, so this could not be checked` : `http answered ${plain.status}${loc ? ` → ${loc.slice(0, 80)}` : ''}` });

  add('hsts', /max-age=\d{6,}/i.test(h['strict-transport-security'] || ''), 'small', 'browsers aren\'t told to always use https',
    'Without the Strict-Transport-Security header a returning visitor\'s browser may try the unencrypted address first.', fix, h['strict-transport-security'] ? `header: ${h['strict-transport-security'].slice(0, 80)}` : 'header missing');
  add('nosniff', /nosniff/i.test(h['x-content-type-options'] || ''), 'small', 'the "nosniff" header is missing',
    'Browsers may guess a file\'s type instead of trusting the server, which is how an uploaded file can be run as a script. Small on its own; it compounds with any other hole.', `${fix} Header: X-Content-Type-Options: nosniff`, h['x-content-type-options'] ? 'header present' : 'header missing');
  add('frame', /deny|sameorigin/i.test(h['x-frame-options'] || '') || /frame-ancestors/i.test(csp), 'small', 'the site can be shown inside another site\'s frame',
    'Someone can wrap the page in their own and trick a visitor into pressing something on it (clickjacking).', `${fix} Header: X-Frame-Options: SAMEORIGIN`, h['x-frame-options'] || (/frame-ancestors/i.test(csp) ? 'frame-ancestors set' : 'no frame protection header'));
  add('referrer', !!h['referrer-policy'], 'minor', 'no referrer policy is set',
    'Links off the site may tell the next site the full address the visitor came from.', `${fix} Header: Referrer-Policy: strict-origin-when-cross-origin`, h['referrer-policy'] || 'header missing');
  add('csp', !!csp, c.house ? 'small' : 'minor', 'no content security policy',
    c.house ? 'This site carries the client portal. Without a policy, a script injected through any future hole runs with nothing to stop it.' : 'Without a policy, a script injected through any future hole runs with nothing to stop it. The site has no sign-in, so the exposure is small.',
    `${fix} Start in report-only mode and tighten it.`, csp ? 'policy present' : 'header missing');

  // Its own Google tag, and only its own (one property per client, never shared).
  if (c.site && c.site.ga4) {
    const tags = up ? tagsIn(home.text) : [];
    const foreign = tags.filter((t) => t !== c.site.ga4);
    // Only the start of a heavy page is read. Something found there is found; something not found there
    // may be further down, so that is "could not be checked", never a finding.
    add('ga4-foreign', foreign.length ? false : (home.cut ? null : true), 'soon', 'another Google tag is on the home page', 'Visits are being reported to a Google property that isn\'t this client\'s own.', 'Remove the extra tag from the page and redeploy; then run scripts/ga4-verify.cjs.', foreign.length ? `found ${foreign.join(', ')}` : home.cut ? `none in the first ${kb(PAGE_CAP)} of the page; the rest was not read` : 'only its own tag');
    add('ga4-own', tags.includes(c.site.ga4) ? true : (home.cut ? null : false), 'small', 'its own Google tag is missing from the home page', 'Visits to the home page aren\'t being counted, so the monthly numbers run low.', 'Put the site\'s own tag back in the page head and redeploy.', tags.includes(c.site.ga4) ? 'tag present' : home.cut ? `not in the first ${kb(PAGE_CAP)} of the page; the rest was not read (scripts/ga4-verify.cjs settles it)` : 'tag not found');
  }
  // Anything loaded over plain http inside an https page.
  const mixed = up ? (home.text.match(/\b(?:src|href)=["']http:\/\/[^"']+\.(?:js|css|png|jpe?g|webp|gif|svg|woff2?)\b/gi) || []) : [];
  add('mixed', mixed.length ? false : (home.cut ? null : true), 'small', 'the home page loads files over plain http', 'Browsers block or warn about these, and they can be swapped on the way.', 'Change each address to https and redeploy.', mixed.length ? `${plural(mixed.length, 'file')}, first: ${mixed[0].slice(0, 80)}` : home.cut ? `none in the first ${kb(PAGE_CAP)} of the page; the rest was not read` : 'none');
  // Weight of the home page's HTML itself (photos pasted into the page instead of linked).
  // The size comes from what the server says the page weighs; the page itself is not downloaded for it.
  if (up && home.total != null) {
    const b = home.total;
    add('heavy-home', b < HEAVY_SMALL, b >= HEAVY_SOON ? 'soon' : 'small', `the home page is ${mb(b)} before any photo file loads`,
      'A phone on a weak signal waits for all of it before showing anything, and some visitors leave first. Usually photos pasted into the page instead of linked as files.', 'Move the photos out of the HTML into image files, sized for the page, and redeploy.', `${mb(b)} of HTML`);
  }
  // A privacy page that answers.
  const priv = ((c.site && c.site.pages) || []).find((p) => /privacy/.test(p));
  if (priv) {
    const res = await answers(ctx.fetch, c.origin + priv, { timeout: 10000 });
    // Gone (404, 410) is a finding. No answer, or a server error, is the site being down: site health's job.
    out.push({ key: 'privacy', pass: res.error || res.status >= 500 ? null : res.status < 400, severity: 'soon', title: `${c.business}: the privacy page doesn't answer`, exposed: 'The site collects names and contact details through its form and tells visitors nothing about it.', fix: 'Restore the privacy page and redeploy.', result: res.error || `HTTP ${res.status}` });
  } else {
    out.push({ key: 'privacy', pass: false, severity: 'soon', title: `${c.business}: no privacy page is on file`, exposed: 'The site collects names and contact details through its form and tells visitors nothing about it.', fix: 'Add the privacy page from client-site-kit and list it in netlify/lib/client-sites.js.', result: 'no privacy page listed' });
  }
  return { findings: out, up, bytes: home.total != null ? home.total : null, status: home.error ? null : home.status };
}

// Sunstead's own platform. Settings only, never a secret's value.
async function platformFindings(ctx) {
  const out = [];
  let mfa = null;
  try { const rows = await ctx.db('GET', 'app_settings?select=value&key=eq.admin_mfa_required&limit=1'); mfa = rows && rows[0] ? String(rows[0].value).replace(/"/g, '') === 'on' : false; } catch (e) { mfa = null; }
  out.push({ key: 'admin-two-step', pass: mfa, severity: 'soon', title: 'Owner view doesn\'t require two-step sign-in yet', exposed: 'One stolen password opens every client\'s data, the billing actions and Fleet.', fix: 'Enroll in Account → Two-step sign-in, save the backup codes, then turn the requirement on in Owner view → Security.', result: mfa == null ? 'setting could not be read' : mfa ? 'required' : 'not required' });

  let signup = null;
  if (ctx.env.SUPABASE_URL && ctx.env.SUPABASE_ANON_KEY) {
    try {
      const res = await ctx.fetch(`${String(ctx.env.SUPABASE_URL).replace(/\/$/, '')}/auth/v1/settings`, { headers: { apikey: ctx.env.SUPABASE_ANON_KEY } });
      if (res.ok) { const b = await res.json().catch(() => null); if (b && typeof b.disable_signup === 'boolean') signup = b.disable_signup; }
    } catch (e) { signup = null; }
  }
  out.push({ key: 'signup-open', pass: signup, severity: 'soon', title: 'Anyone can create an account straight through Supabase', exposed: 'Accounts are meant to be made only by a payment. With signup open, a script can create accounts and send sign-up emails from your project without touching the site\'s limits.', fix: 'Supabase dashboard → Authentication → Sign In / Up → turn off "Allow new users to sign up".', result: signup == null ? 'setting could not be read' : signup ? 'signup is off' : 'signup is on' });

  for (const [name, sev, what] of [
    ['FORM_FORWARD_SECRET', 'urgent', 'With no secret set the form handler accepts a post from anyone who knows its address, so made-up "quote requests" can be sent to every client\'s inbox in Sunstead\'s name.'],
    ['STRIPE_WEBHOOK_SECRET', 'urgent', 'Stripe\'s messages can\'t be checked, so payments aren\'t recorded and accounts aren\'t made after checkout.'],
    ['PROFILE_WEBHOOK_SECRET', 'soon', 'The new-account check can\'t confirm who is calling it, so welcome emails and the fake-account check don\'t run.'],
  ]) {
    const set = !!ctx.env[name];
    out.push({ key: `env-${name.toLowerCase()}`, pass: set, severity: sev, title: `${name} isn't set in Netlify`, exposed: what, fix: `Netlify → Site configuration → Environment variables → add ${name}, then redeploy.`, result: set ? 'set' : 'not set' });
  }
  return out;
}

module.exports = {
  key: 'security.scan',
  name: 'Security scan',
  does: 'Looks at each website from the outside and writes what it finds on the vulnerability board. A finding closes only when a later scan no longer finds it.',
  watching: 'https, the browser safety headers, stray Google tags, plain-http files, page weight, the privacy page; on Sunstead\'s own site, a few platform settings. It reads the first 256 KB of the home page and the headers of two other addresses.',
  schedule: 'Mondays at 08:00 UTC',
  every: { weekly: { dow: 1, hourUtc: 8 } },
  thresholds: { heavyHomeBytes: HEAVY_SMALL, heavyHomeSoonBytes: HEAVY_SOON },
  siteFindings, platformFindings,
  applies: (c) => (c.origin && c.domain ? null : 'No website on file'),
  async run(c, ctx) {
    const { findings, up, bytes, status } = await siteFindings(c, ctx);
    const scope = `site:${c.key}`;
    const res = await vulns.sync(scope, findings, { db: ctx.db, now: ctx.now.getTime(), businessId: c.profileId || null });
    if (!res.table) return { outcome: 'dark', summary: 'The vulnerability board\'s table isn\'t there yet (run supabase/migration-finish-dec13.sql, section 10).', detail: { checked: findings.length, failing: findings.filter((f) => f.pass === false).map((f) => f.key) } };
    let plat = null;
    if (c.house) {
      const pf = await platformFindings(ctx);
      plat = await vulns.sync('platform', pf, { db: ctx.db, now: ctx.now.getTime() });
      findings.push(...pf);
    }
    const all = (k) => res[k].concat(plat ? plat[k] : []);
    const failing = findings.filter((f) => f.pass === false), unknown = findings.filter((f) => f.pass == null);
    const detail = { checked: findings.length, failing: failing.map((f) => f.key), couldNotCheck: unknown.map((f) => f.key), opened: all('opened').length, reopened: all('reopened').length, verified: all('verified').length, homeBytes: bytes };
    const fresh = all('opened').concat(all('reopened'));
    const urgent = fresh.filter((r) => r.severity === 'urgent');
    const bits = [`${plural(findings.length - unknown.length, 'check')} made`, `${failing.length} on the board`];
    if (fresh.length) bits.push(`${fresh.length} new`);
    if (detail.verified) bits.push(`${detail.verified} verified fixed`);
    if (unknown.length) bits.push(`${unknown.length} could not be checked${up ? '' : status ? ` (the site answered HTTP ${status})` : ' (the site did not answer)'}`);
    const summary = `${bits.join(', ')}.`;
    if (urgent.length) return { outcome: 'problem', tier: 'now', title: `${c.business}: ${urgent[0].title.replace(`${c.business}: `, '')}`, summary: `${summary} Urgent: ${urgent.map((r) => r.title).join('; ')}.`, detail };
    // Everything else waits on the board; the header on every Fleet screen carries the counts.
    return { outcome: 'ok', summary, detail };
  },
};
