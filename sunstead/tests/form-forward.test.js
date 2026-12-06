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
