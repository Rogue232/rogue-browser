// The Retell key for the demo-line scripts: RETELL_API_KEY from the environment, or from a local .env
// file (sunstead/.env or scripts/demo-line/.env, both git-ignored). It is never printed, logged,
// written anywhere or committed. Errors name the request, never the key.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
export const STATE_FILE = path.join(HERE, '.state.json');
export const SITE = 'https://sunsteadstudio.com';

function readDotEnv(file) {
  try {
    const out = {};
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
    return out;
  } catch { return {}; }
}
export function envValue(name) {
  if (process.env[name]) return process.env[name];
  for (const f of [path.join(ROOT, '.env'), path.join(HERE, '.env')]) {
    const v = readDotEnv(f)[name];
    if (v) return v;
  }
  return '';
}
// Writes one non-secret line (like DEMO_LINE_NUMBER) into sunstead/.env, keeping every other line.
export function setDotEnv(name, value) {
  const file = path.join(ROOT, '.env');
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { lines = []; }
  const i = lines.findIndex((l) => new RegExp(`^\\s*(export\\s+)?${name}\\s*=`).test(l));
  if (i >= 0) lines[i] = `${name}=${value}`; else lines.push(`${name}=${value}`);
  fs.writeFileSync(file, `${lines.filter((l, j) => l !== '' || j < lines.length - 1).join('\n')}\n`, { mode: 0o600 });
}

export function retellClient() {
  const key = envValue('RETELL_API_KEY');
  if (!key) return null;
  async function api(method, p, body) {
    const res = await fetch(`https://api.retellai.com${p}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = (data && (data.message || data.error_message || data.error)) || text || '';
      const e = new Error(`${method} ${p.split('?')[0]} -> HTTP ${res.status}: ${String(typeof msg === 'string' ? msg : JSON.stringify(msg)).slice(0, 300)}`);
      e.status = res.status;
      throw e;
    }
    return data;
  }
  // Signs a body the way Retell signs webhooks, for the --probe check of the deployed function.
  async function sign(rawBody, ms = Date.now()) {
    const crypto = await import('node:crypto');
    return `v=${ms},d=${crypto.createHmac('sha256', key).update(`${rawBody}${ms}`).digest('hex')}`;
  }
  return { api, sign };
}

export function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}
export function writeState(state) {
  fs.writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}
export const pretty = (e164) => {
  const d = String(e164 || '').replace(/\D/g, '');
  const n = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
  return n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : String(e164 || '');
};
