// Public site settings, next to the Stripe IDs (./stripe-ids.js). Not secrets: keys stay in Netlify env.
//
// SALES_PHONE: Sunstead's demo phone line, answered by the AI agent set up by scripts/demo-line/setup.mjs.
// When it is set, the site shows a "Call the demo line" button in the header and a "Hear the line live"
// block in the Front Desk section of the Plans page. When it is '' neither is built: no button, no placeholder.
//
// The number is never typed into code. It comes from DEMO_LINE_NUMBER, read from the environment or the
// local, git-ignored sunstead/.env (setup.mjs writes it there when it provisions the line). And it is
// used only once the line is cleared to go public: either scripts/demo-line/test-log.json says every
// critical test call passed (critical_pass: true), or the owner signed it off in
// scripts/demo-line/signoff.json ("live": true). Anything else leaves it ''.
// After the number, the log or the sign-off changes, run `npm run build` so the pages are written again.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

function dotEnvValue(name, file = path.join(ROOT, '.env')) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && m[1] === name) return m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch { /* no local .env */ }
  return '';
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
const readTestLog = (file = path.join(ROOT, 'scripts', 'demo-line', 'test-log.json')) => readJson(file);
const readSignoff = (file = path.join(ROOT, 'scripts', 'demo-line', 'signoff.json')) => readJson(file);

// '(xxx) xxx-xxxx' from any US form of the number, or '' when it isn't a 10-digit US number.
function formatUs(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  const n = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
  return n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : '';
}

function salesPhone({ number, log, signoff } = {}) {
  const shown = formatUs(number);
  if (!shown) return '';
  const passed = !!log && log.critical_pass === true;
  const signedOff = !!signoff && signoff.live === true;
  return passed || signedOff ? shown : '';
}

module.exports = {
  SALES_PHONE: salesPhone({
    number: process.env.DEMO_LINE_NUMBER || dotEnvValue('DEMO_LINE_NUMBER'),
    log: readTestLog(),
    signoff: readSignoff(),
  }),
  _internals: { salesPhone, formatUs, dotEnvValue, readTestLog, readSignoff },
};
