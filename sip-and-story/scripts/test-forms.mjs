#!/usr/bin/env node
// End-to-end check of every form and the lead alert email.
//
// Starts the real Pages Function under `wrangler pages dev`, points it at a
// local mock of the email API, then fills and submits each form in a real
// browser and inspects the email the function tried to send.
// No real email is sent and no real key is needed.
//
//   npm run test:forms        (needs Playwright available to Node)
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// the build turns straight apostrophes into curly ones, so the tests read content the same way
const content = JSON.parse(await readFile(join(root, 'content.json'), 'utf8'), (key, value) =>
  typeof value === 'string' && !key.startsWith('_') && !/^(https?:|\/)|@.*\./.test(value) ? value.replace(/'/g, '\u2019') : value
);

const MOCK_PORT = 8799;
const REPLY_LINE = 'You can reply to this email to reach the customer directly.';
const OWNER = 'owner@example.test';

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !detail ? '' : `\n      ${detail}`}`);
};

// ---- mock email API ----
const sent = [];
let mockStatus = 200;
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    sent.push({ auth: req.headers.authorization, payload: JSON.parse(body || '{}') });
    res.writeHead(mockStatus, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'mock' }));
  });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---- wrangler pages dev ----
function startSite(port, bindings) {
  const args = ['wrangler', 'pages', 'dev', 'dist', '--port', String(port), '--ip', '127.0.0.1', '--show-interactive-dev-session=false'];
  for (const [k, v] of Object.entries(bindings)) args.push('--binding', `${k}=${v}`);
  const proc = spawn('npx', args, { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  const ready = (async () => {
    for (let i = 0; i < 120; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/`);
        if (r.ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`wrangler did not start:\n${log.slice(-2000)}`);
  })();
  // wrangler runs as a child of npx, so stop the whole process group and wait for the port to free up
  const signal = (sig) => {
    try {
      process.kill(-proc.pid, sig);
    } catch {}
  };
  const stop = async () => {
    signal('SIGTERM');
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try {
        await fetch(`http://127.0.0.1:${port}/`);
      } catch {
        return;
      }
      if (i === 16) signal('SIGKILL');
    }
  };
  return { proc, ready, url: `http://127.0.0.1:${port}`, stop };
}

const base = { EMAIL_API_URL: `http://127.0.0.1:${MOCK_PORT}/emails` };
// one local server at a time: each wrangler instance wants the same internal sockets
let site = startSite(8788, { ...base, RESEND_API_KEY: 'test-key-not-real', OWNER_EMAIL: OWNER });
const withOwner = site;
const browser = await chromium.launch();

try {
  await withOwner.ready;
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

  const cases = [
    {
      name: 'newsletter (home)',
      path: '/',
      form: '#newsletter',
      email: 'reader.one@example.test',
      fill: async (f) => {
        await f.getByLabel(content.forms.newsletter.emailLabel).fill('reader.one@example.test');
      },
      success: content.forms.newsletter.success,
      expectText: ['Newsletter signup', 'reader.one@example.test'],
    },
    {
      name: 'event interest (events)',
      path: '/events/',
      form: '#event-interest',
      email: 'reader.two@example.test',
      fill: async (f) => {
        await f.getByLabel(content.forms.event.nameLabel).fill('Riley Reader');
        await f.getByLabel(content.forms.event.emailLabel).fill('reader.two@example.test');
        await f.getByLabel(content.events.kinds[0].name, { exact: true }).check();
        await f.getByLabel(content.events.kinds[2].name, { exact: true }).check();
        await f.getByLabel(content.forms.event.noteLabel).fill('Weekday evenings are best.');
      },
      success: content.forms.event.success,
      expectText: ['Event interest', 'Riley Reader', content.events.kinds[0].name, content.events.kinds[2].name, 'Weekday evenings are best.'],
    },
    {
      name: 'contact (visit)',
      path: '/visit/',
      form: '#contact',
      email: 'reader.three@example.test',
      fill: async (f) => {
        await f.getByLabel(content.forms.contact.nameLabel).fill('Sam Shelf');
        await f.getByLabel(content.forms.contact.emailLabel).fill('reader.three@example.test');
        await f.getByLabel(content.forms.contact.messageLabel).fill('Do you have a copy of The Women?');
      },
      success: content.forms.contact.success,
      expectText: ['Contact message', 'Sam Shelf', 'Do you have a copy of The Women?'],
    },
  ];

  for (const t of cases) {
    sent.length = 0;
    await page.goto(withOwner.url + t.path, { waitUntil: 'load' });
    const form = page.locator(t.form);
    await form.scrollIntoViewIfNeeded();

    // empty submit must show inline errors and send nothing
    await form.locator('button[type=submit]').click();
    const invalid = await form.locator('[aria-invalid=true]').count();
    check(`${t.name}: empty submit shows an inline error and focuses the field`, invalid > 0 && (await form.locator('[aria-invalid=true]').first().evaluate((el) => el === document.activeElement)));
    check(`${t.name}: empty submit sends nothing`, sent.length === 0);

    await t.fill(form);
    await form.locator('button[type=submit]').click();
    await form.locator('.form__status').filter({ hasText: t.success }).waitFor({ timeout: 15000 }).catch(() => {});
    const statusText = (await form.locator('.form__status').textContent()) || '';
    check(`${t.name}: success message shown on the page`, statusText.trim() === t.success, `got "${statusText}"`);

    const mail = sent[0]?.payload;
    check(`${t.name}: exactly one alert email sent`, sent.length === 1, `sent ${sent.length}`);
    if (!mail) continue;
    check(`${t.name}: goes to the owner`, JSON.stringify(mail.to) === JSON.stringify([OWNER]), JSON.stringify(mail.to));
    check(`${t.name}: copy to ${content.leads.ccEmail}`, JSON.stringify(mail.cc) === JSON.stringify([content.leads.ccEmail]), JSON.stringify(mail.cc));
    check(`${t.name}: sent from ${content.leads.fromEmail}`, mail.from.includes(`<${content.leads.fromEmail}>`), mail.from);
    check(`${t.name}: reply-to is the customer`, mail.reply_to === t.email, mail.reply_to);
    check(`${t.name}: text includes the reply line`, mail.text.includes(REPLY_LINE) && mail.html.includes(REPLY_LINE));
    check(`${t.name}: email carries what was typed`, t.expectText.every((s) => mail.text.includes(s)), mail.text);
    check(`${t.name}: API key sent as a bearer header only`, sent[0].auth === 'Bearer test-key-not-real' && !JSON.stringify(mail).includes('test-key-not-real'));
  }

  // ---- no-JavaScript fallback: plain form post redirects to /thanks/ ----
  sent.length = 0;
  const plain = await fetch(`${withOwner.url}/api/lead`, {
    method: 'POST',
    body: new URLSearchParams({ type: 'newsletter', email: 'nojs@example.test' }),
    redirect: 'manual',
  });
  check('no-JS post: redirects to the thank-you page', plain.status === 303 && (plain.headers.get('location') || '').endsWith('/thanks/'), `${plain.status} ${plain.headers.get('location')}`);
  check('no-JS post: still sends the alert', sent.length === 1 && sent[0].payload.reply_to === 'nojs@example.test');

  // ---- guards ----
  const post = (url, data) =>
    fetch(`${url}/api/lead`, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams(data) });

  sent.length = 0;
  let r = await post(withOwner.url, { type: 'newsletter', email: 'not-an-email' });
  check('bad email is rejected with 400 and nothing is sent', r.status === 400 && sent.length === 0, String(r.status));

  r = await post(withOwner.url, { type: 'newsletter', email: 'bot@example.test', company: 'Acme' });
  check('honeypot submissions are dropped silently', r.status === 200 && sent.length === 0, String(r.status));

  r = await post(withOwner.url, { type: 'something-else', email: 'a@example.test' });
  check('unknown form type is rejected', r.status === 400 && sent.length === 0, String(r.status));

  r = await post(withOwner.url, { type: 'contact', name: 'Header\r\nBcc: evil@example.test', email: 'c@example.test', message: 'hi' });
  check('line breaks cannot be smuggled into the subject', r.status === 200 && sent.length === 1 && !/[\r\n]/.test(sent[0].payload.subject), sent[0]?.payload.subject);

  sent.length = 0;
  mockStatus = 500;
  r = await post(withOwner.url, { type: 'newsletter', email: 'y@example.test' });
  check('email provider failure: 502 passed back to the page', r.status === 502, String(r.status));
  mockStatus = 200;

  r = await fetch(`${withOwner.url}/api/lead`);
  check('GET /api/lead is refused', r.status === 405, String(r.status));

  await site.stop();
  site = startSite(8788, { ...base, RESEND_API_KEY: 'test-key-not-real' });
  const noOwner = site;
  await noOwner.ready;
  sent.length = 0;
  r = await post(noOwner.url, { type: 'newsletter', email: 'early@example.test' });
  const m = sent[0]?.payload;
  check(
    'owner email not set: alert goes to the studio copy address only and is flagged',
    r.status === 200 && m && JSON.stringify(m.to) === JSON.stringify([content.leads.ccEmail]) && !m.cc && m.subject.startsWith('[owner email not set]'),
    JSON.stringify(m && { to: m.to, cc: m.cc, subject: m.subject })
  );

  await site.stop();
  site = startSite(8788, base);
  const noKey = site;
  await noKey.ready;
  sent.length = 0;
  r = await post(noKey.url, { type: 'newsletter', email: 'x@example.test' });
  check('missing API key: 503, so the page shows its error instead of a false thank-you', r.status === 503 && sent.length === 0, String(r.status));

  // and the page itself tells the visitor it did not go through
  await page.goto(noKey.url + '/', { waitUntil: 'load' });
  const nf = page.locator('#newsletter');
  await nf.getByLabel(content.forms.newsletter.emailLabel).fill('z@example.test');
  await nf.locator('button[type=submit]').click();
  await nf.locator('.form__status.is-error').waitFor({ timeout: 15000 }).catch(() => {});
  check('missing API key: visitor sees the error message, not a thank-you', ((await nf.locator('.form__status').textContent()) || '').trim() === content.forms.errorGeneric);
} catch (err) {
  failures++;
  console.error('ERROR', err);
} finally {
  await browser.close();
  await site.stop();
  mock.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll form and lead-alert checks passed');
process.exit(failures ? 1 : 0);
