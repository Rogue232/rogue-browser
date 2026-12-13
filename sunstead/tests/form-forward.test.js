// form-forward: Netlify Forms webhook -> instant owner email. Email is mocked
// (no network, no real sends). Run with: npm test
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fn = (f) => path.join(__dirname, '..', 'netlify', 'functions', f);

// Patch sendEmail BEFORE requiring the function: it destructures the lib at load.
const email = require(path.join(__dirname, '..', 'netlify', 'lib', 'email.js'));
const realSend = email.sendEmail;
let sent;
email.sendEmail = async (msg) => { sent.push(msg); return { id: 'mock' }; };
process.on('exit', () => { email.sendEmail = realSend; });
delete process.env.FORM_FORWARD_SECRET;

const { handler } = require(fn('form-forward.js'));

beforeEach(() => { sent = []; });

const post = (body, extra = {}) => Object.assign({
  httpMethod: 'POST',
  headers: {},
  queryStringParameters: null,
  body: typeof body === 'string' ? body : JSON.stringify(body),
}, extra);

const caronePayload = {
  id: 'sub_01',
  form_id: '6b0f8826338984e8731c3eed',
  form_name: 'carone-quote',
  site_url: 'https://caronecarellc.com',
  created_at: '2026-12-02T15:04:00.000Z',
  data: {
    name: 'Maria Lopez',
    contact: 'maria@example.com',
    service: 'Pressure washing',
    details: 'Driveway and sidewalk, two-car garage.',
  },
  ordered_human_fields: [
    { name: 'name', title: 'Name', value: 'Maria Lopez' },
    { name: 'contact', title: 'Contact', value: 'maria@example.com' },
    { name: 'service', title: 'Service', value: 'Pressure washing' },
    { name: 'details', title: 'Details', value: 'Driveway and sidewalk, two-car garage.' },
  ],
};

test('known form: owner and hello@ both get the submission, fields rendered', async () => {
  const r = await handler(post(caronePayload));
  assert.equal(r.statusCode, 200);
  assert.equal(sent.length, 2);
  const [toOwner, toHello] = sent;
  assert.equal(toOwner.to, 'ccarone103@gmail.com');
  assert.match(toOwner.subject, /New quote request from your website — Maria Lopez/);
  assert.match(toOwner.text, /Name: Maria Lopez/);
  assert.match(toOwner.text, /Service: Pressure washing/);
  assert.match(toOwner.text, /Details: Driveway and sidewalk, two-car garage\./);
  assert.equal(toHello.to, 'hello@sunsteadstudio.com');
  assert.match(toHello.subject, /Carone Care Maintenance/);
  assert.match(toHello.text, /Maria Lopez/);
});

test('TEST-SWEEP probe: hello@ only, never the owner, marked as a test', async () => {
  const probe = {
    form_name: 'carone-quote',
    site_url: 'https://caronecarellc.com',
    data: { name: 'TEST-SWEEP probe', contact: 'hello@sunsteadstudio.com', service: 'Pressure washing', details: 'Scheduled form-health probe.' },
  };
  const r = await handler(post(probe));
  assert.equal(r.statusCode, 200);
  assert.equal(JSON.parse(r.body).test, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'hello@sunsteadstudio.com');
  assert.match(sent[0].subject, /TEST-SWEEP/);
});

test('unknown form: still reaches hello@, never dropped silently', async () => {
  const r = await handler(post({ form_name: 'mystery-form', data: { name: 'Sam', details: 'Hello?' } }));
  assert.equal(r.statusCode, 200);
  assert.equal(JSON.parse(r.body).ownerNotified, false);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'hello@sunsteadstudio.com');
  assert.match(sent[0].text, /no owner is configured/);
});

test('malformed payloads: 400 and no sends', async () => {
  assert.equal((await handler(post('this is not json'))).statusCode, 400);
  assert.equal((await handler(post({ form_name: 'carone-quote' }))).statusCode, 400); // no data object
  assert.equal((await handler(post({ data: 'a string, not fields' }))).statusCode, 400);
  assert.equal(sent.length, 0);
});

test('shared secret: enforced when FORM_FORWARD_SECRET is set (header or ?key=)', async () => {
  process.env.FORM_FORWARD_SECRET = 's3cret-test';
  try {
    assert.equal((await handler(post(caronePayload))).statusCode, 401);
    assert.equal((await handler(post(caronePayload, { queryStringParameters: { key: 'wrong' } }))).statusCode, 401);
    assert.equal(sent.length, 0);
    const viaKey = await handler(post(caronePayload, { queryStringParameters: { key: 's3cret-test' } }));
    assert.equal(viaKey.statusCode, 200);
    assert.equal(sent.length, 2);
    sent = [];
    const viaHeader = await handler(post(caronePayload, { headers: { 'x-forward-secret': 's3cret-test' } }));
    assert.equal(viaHeader.statusCode, 200);
    assert.equal(sent.length, 2);
  } finally {
    delete process.env.FORM_FORWARD_SECRET;
  }
});

test('non-POST is refused', async () => {
  assert.equal((await handler({ httpMethod: 'GET', headers: {}, body: '' })).statusCode, 405);
  assert.equal(sent.length, 0);
});

/* ---------------- The alert standard (owner, Dec 13, 2026) ---------------- */
// At once to the owner, from the alerts address, reply-to the customer, a copy to the studio inbox,
// and the reply line only when a reply would really reach the customer.
const leadRecord = require(path.join(__dirname, '..', 'netlify', 'lib', 'stations', 'product', 'lead-record.js'));
const STUDIO = email.OWNER;
const REPLY = 'You can reply to this email to reach the customer directly.';
const ADDRESS_LINE = '26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559';
const realFind = leadRecord.findRoute, realRecord = leadRecord.record;
let routes, recorded;
function stubRecord() {
  routes = {}; recorded = [];
  leadRecord.findRoute = async (formName, siteUrl) => routes[formName] || routes[String(siteUrl || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '')] || null;
  leadRecord.record = async (a) => { recorded.push(a); return { stored: true }; };
}
function unstub() { leadRecord.findRoute = realFind; leadRecord.record = realRecord; }
const withData = (base, data, extra = {}) => ({ ...base, ...extra, data: { ...data }, ordered_human_fields: undefined });

test('Carone: the email typed into the one "contact" box becomes reply-to, on the alert and the copy', async () => {
  stubRecord();
  try {
    const r = await handler(post(caronePayload));
    assert.equal(r.statusCode, 200);
    const [toOwner, toStudio] = sent;
    assert.equal(toOwner.replyTo, 'maria@example.com');
    assert.match(toOwner.from, /notifications@sunsteadstudio\.com/);
    assert.ok(toOwner.text.includes(REPLY));
    assert.ok(toOwner.text.trim().endsWith(ADDRESS_LINE), 'the alert ends with the mailing address');
    assert.equal(toStudio.to, STUDIO);
    assert.equal(toStudio.replyTo, 'maria@example.com');
    assert.match(toStudio.text, /forwarded to the owner/);
    assert.equal(JSON.parse(r.body).ownerNotified, true);
    assert.equal(recorded.length, 1, 'stored once, after the alerts');
  } finally { unstub(); }
});

test('Carone: a phone number in the contact box means no false promise: the line changes and a reply comes to the studio', async () => {
  stubRecord();
  try {
    await handler(post(withData(caronePayload, { name: 'Dev Patel', contact: '813 555 0142', service: 'Handyman', details: 'Fence gate sags.' })));
    const [toOwner, toStudio] = sent;
    assert.equal(toOwner.to, 'ccarone103@gmail.com');
    assert.ok(!toOwner.text.includes(REPLY), 'never says a reply reaches the customer when it would not');
    assert.match(toOwner.text, /didn't leave an email address, so a reply to this email won't reach them\. Use the contact details above\./);
    assert.match(toOwner.text, /Contact: 813 555 0142/);
    assert.equal(toOwner.replyTo, STUDIO);
    assert.ok(toOwner.text.trim().endsWith(ADDRESS_LINE));
    assert.equal(toStudio.replyTo, undefined);
    assert.match(toStudio.text, /left no email address/);
  } finally { unstub(); }
});

test('reply-to: a named email field wins over an address in the message; a mixed contact box still yields the address', async () => {
  stubRecord();
  try {
    await handler(post(withData(caronePayload, { name: 'A', email: 'ana@example.com', details: 'Invoice goes to billing@other.example please' })));
    assert.equal(sent[0].replyTo, 'ana@example.com');
    sent = [];
    await handler(post(withData(caronePayload, { name: 'B', contact: 'call 813-555-0199 or bo.b+quotes@mail.example.co', details: 'x' })));
    assert.equal(sent[0].replyTo, 'bo.b+quotes@mail.example.co');
    sent = [];
    await handler(post(withData(caronePayload, { name: 'C', contact: 'none', details: 'reach me at cy@example.org.' })));
    assert.equal(sent[0].replyTo, 'cy@example.org');
  } finally { unstub(); }
});

test('reply-to: a header-injection attempt never becomes a header', async () => {
  stubRecord();
  try {
    await handler(post(withData(caronePayload, { name: 'X', email: 'evil@example.com\r\nBcc: victims@example.com', details: 'hi' })));
    assert.equal(sent[0].replyTo, 'evil@example.com');
    assert.doesNotMatch(String(sent[0].replyTo), /[\r\n,<> ]/);
    sent = [];
    await handler(post(withData(caronePayload, { name: 'Y', email: { $ne: 1 }, contact: ['a@b.co'], details: 'hi' })));
    assert.equal(sent[0].replyTo, STUDIO, 'objects and arrays are never read as an address');
  } finally { unstub(); }
});

test("Sunstead's own form: one email to the studio inbox, reply-to the person who wrote, nothing stored as a client lead", async () => {
  stubRecord();
  try {
    const r = await handler(post({ form_name: 'sunstead-inquiry', site_url: 'https://sunsteadstudio.com', data: { name: 'Rosa Diaz', business: 'Diaz Roofing', email: 'rosa@diazroofing.example', phone: '555-0101', need: 'build-website', message: 'Need a site by spring.' } }));
    assert.equal(r.statusCode, 200);
    assert.equal(sent.length, 1, 'no second copy to the same inbox');
    assert.equal(sent[0].to, STUDIO);
    assert.equal(sent[0].replyTo, 'rosa@diazroofing.example');
    assert.match(sent[0].from, /notifications@sunsteadstudio\.com/);
    assert.match(sent[0].subject, /New quote request from your website — Rosa Diaz/);
    assert.ok(sent[0].text.includes(REPLY));
    assert.match(sent[0].text, /Need: build-website/);
    assert.equal(recorded.length, 0);
    // A probe on it is marked as a test and still goes only to the studio.
    sent = [];
    await handler(post({ form_name: 'sunstead-inquiry', data: { name: 'Probe', email: 'p@example.com', message: 'TEST-SWEEP' } }));
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /^\[TEST-SWEEP\]/);
  } finally { unstub(); }
});

test('Lincoln: with no alert address on file the studio gets it, marked not forwarded; once one is saved the owner gets it', async () => {
  stubRecord();
  try {
    const quote = { form_name: 'lincoln-quote', site_url: 'https://lincolnfabfl.com', data: { name: 'Hank Miller', company: 'Miller Farms', phone: '555-0177', email: 'hank@millerfarms.example', project: 'Gate', county: 'Polk', details: 'Two 16 ft gates.' } };
    let r = await handler(post(quote));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, STUDIO);
    assert.match(sent[0].text, /NOT forwarded: no alert address is on file for Lincoln Welding & Fabrication\. Save one in Owner view/);
    assert.equal(sent[0].replyTo, 'hank@millerfarms.example');
    assert.equal(JSON.parse(r.body).ownerNotified, false);
    assert.equal(recorded.length, 1, 'still stored');

    sent = []; recorded = [];
    routes['lincolnfabfl.com'] = { form_name: 'lincoln-quote', business_id: 'biz-lincoln', business_name: 'Lincoln Welding & Fabrication', alert_email: 'office@lincolnfab.example', is_test: false };
    r = await handler(post(quote));
    assert.equal(sent.length, 2);
    assert.equal(sent[0].to, 'office@lincolnfab.example');
    assert.equal(sent[0].replyTo, 'hank@millerfarms.example');
    assert.ok(sent[0].text.includes(REPLY));
    assert.equal(sent[1].to, STUDIO);
    assert.match(sent[1].subject, /Lincoln Welding & Fabrication/);
    assert.equal(JSON.parse(r.body).ownerNotified, true);
  } finally { unstub(); }
});

test("Lincoln's crew and subcontractor forms: forwarded at once, named in the alert, stored as 'other' and never a lead", async () => {
  stubRecord();
  try {
    routes['lincolnfabfl.com'] = { form_name: 'lincoln-quote', business_id: 'biz-lincoln', alert_email: 'office@lincolnfab.example' };
    await handler(post({ form_name: 'lincoln-crew', site_url: 'https://lincolnfabfl.com', data: { name: 'Jo Welder', phone: '555-0123', email: 'jo@example.com', position: 'Fitter', details: '6 years MIG.' } }));
    assert.equal(sent[0].to, 'office@lincolnfab.example');
    assert.match(sent[0].text, /^A new request just came in[\s\S]*\nForm: Join the crew\nName: Jo Welder/);
    assert.equal(sent[0].replyTo, 'jo@example.com');
    assert.equal(recorded[0].owner.lead, false);
    assert.equal(recorded[0].route.business_id, 'biz-lincoln');
    const d = leadRecord.details({ data: { name: 'Jo Welder', email: 'jo@example.com', details: '6 years MIG.' } });
    assert.deepEqual(leadRecord.classify({ payload: { data: {} }, d, isTestTag: false, route: recorded[0].route, owner: recorded[0].owner, recent: [] }), ['other', 'not a quote form: Join the crew']);
    // Spam and tests keep their own labels on those forms.
    assert.equal(leadRecord.classify({ payload: { data: { 'bot-field': 'x' } }, d, isTestTag: false, owner: recorded[0].owner, recent: [] })[0], 'spam');
    assert.equal(leadRecord.classify({ payload: { data: {} }, d, isTestTag: true, owner: recorded[0].owner, recent: [] })[0], 'test');
    // The quote form on the same site is a lead as before.
    assert.deepEqual(leadRecord.classify({ payload: { data: {} }, d, isTestTag: false, owner: { formName: 'lincoln-quote', ownerEmail: 'office@lincolnfab.example' }, recent: [] }), ['real', null]);
  } finally { unstub(); }
});

test('TEST-SWEEP on a client form: the studio only, never the owner, whatever is on file', async () => {
  stubRecord();
  try {
    routes['lincolnfabfl.com'] = { form_name: 'lincoln-quote', business_id: 'biz-lincoln', alert_email: 'office@lincolnfab.example' };
    for (const form of ['carone-quote', 'lincoln-quote', 'lincoln-crew']) {
      sent = []; recorded = [];
      const r = await handler(post({ form_name: form, site_url: form.startsWith('lincoln') ? 'https://lincolnfabfl.com' : 'https://caronecarellc.com', data: { name: 'Sweep', email: 'sweep@example.com', details: 'TEST-SWEEP please ignore' } }));
      assert.equal(sent.length, 1, form);
      assert.equal(sent[0].to, STUDIO, form);
      assert.match(sent[0].subject, /^\[TEST-SWEEP\]/);
      assert.equal(JSON.parse(r.body).ownerNotified, false);
      assert.equal(recorded[0].isTestTag, true, 'stored as a test, so it is never counted');
    }
  } finally { unstub(); }
});

test('the finish migration lets a non-lead form be stored, and reports it', () => {
  const sql = require('node:fs').readFileSync(path.join(__dirname, '..', 'supabase', 'migration-finish-dec13.sql'), 'utf8');
  assert.match(sql, /leads_classification_check check \(classification in \('real','test','spam','duplicate','other'\)\)/);
  assert.match(sql, /as leads_allow_other/);
});
