// Small helpers the Fleet pods share. Nothing here throws for a network problem: a page that
// can't be read comes back as { error }, and the pod decides what that means.
const DAY = 86400000;

const UA = 'SunsteadFleetCheck/1.0 (+site check)';
const PAGE_CAP = 262144;      // 256 KB: what a check reads of a page unless it says otherwise
const WHOLE_CAP = 9000000;    // the most a "whole page" read will take

function headersOf(res) {
  const h = {};
  if (res.headers && typeof res.headers.forEach === 'function') res.headers.forEach((v, k) => { h[String(k).toLowerCase()] = v; });
  else if (res.headers) for (const [k, v] of Object.entries(res.headers)) h[String(k).toLowerCase()] = v;
  return h;
}

// GET a page, reading at most `max` bytes of it. A check costs the site it checks: every byte read
// counts against that site's hosting. So the request asks for only the first `max` bytes (a Range
// header, uncompressed so the range means what it says) and stops reading at the cap whether or not
// the server honoured it. `whole: true` reads the page to the end (up to 9 MB): only the weekly form
// test uses it, because a form can sit anywhere on its page.
// Returns { status, headers (lower-case names), text, bytes (read), total (the page's full size when
// the server says it, else null), cut (there was more than was read), ms } or { error, ms }.
async function get(fetchImpl, url, { timeout = 10000, redirect = 'follow', max = PAGE_CAP, whole = false, headers = {} } = {}) {
  const cap = whole ? WHOLE_CAP : max;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  const started = Date.now();
  try {
    const ask = whole ? {} : { Range: `bytes=0-${cap - 1}`, 'Accept-Encoding': 'identity' };
    const res = await fetchImpl(url, { method: 'GET', redirect, signal: ctl.signal, headers: { 'User-Agent': UA, ...ask, ...headers } });
    const h = headersOf(res);
    let buf = Buffer.alloc(0), all = null;   // all: the body's full size, when it was read to its end
    if (redirect !== 'manual' || res.status < 300 || res.status >= 400) {
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let n = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) { all = n; break; }
          chunks.push(Buffer.from(value)); n += value.length;
          if (n >= cap) { await reader.cancel().catch(() => {}); ctl.abort(); break; }
        }
        buf = Buffer.concat(chunks);
      } else if (typeof res.text === 'function') {
        buf = Buffer.from(await res.text().catch(() => ''));
        all = buf.length;
      }
    }
    const read = Math.min(buf.length, cap);
    const range = /\/(\d+)\s*$/.exec(h['content-range'] || '');
    const len = /^\d+$/.test(h['content-length'] || '') && !h['content-encoding'] ? Number(h['content-length']) : null;
    const total = res.status === 206 ? (range ? Number(range[1]) : null) : (all != null ? all : len);
    const cut = total != null ? total > read : true;
    return { status: res.status === 206 ? 200 : res.status, headers: h, text: buf.subarray(0, cap).toString('utf8'), bytes: read, total, cut, ms: Date.now() - started };
  } catch (e) {
    return { error: e && e.name === 'AbortError' ? `No answer in ${Math.round(timeout / 1000)} seconds` : 'Could not connect', ms: Date.now() - started };
  } finally { clearTimeout(timer); }
}

// Does this address answer, and with what headers? Nothing of the page is downloaded (a HEAD request).
// A server that refuses HEAD is asked for the first kilobyte instead.
// Returns { status, headers, ms } or { error, ms }.
async function answers(fetchImpl, url, { timeout = 8000, redirect = 'follow', headers = {} } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  const started = Date.now();
  try {
    const res = await fetchImpl(url, { method: 'HEAD', redirect, signal: ctl.signal, headers: { 'User-Agent': UA, ...headers } });
    if (res.status === 405 || res.status === 501) { clearTimeout(timer); const g = await get(fetchImpl, url, { timeout, redirect, max: 1024, headers }); return g.error ? g : { status: g.status, headers: g.headers, ms: Date.now() - started }; }
    return { status: res.status, headers: headersOf(res), ms: Date.now() - started };
  } catch (e) {
    return { error: e && e.name === 'AbortError' ? `No answer in ${Math.round(timeout / 1000)} seconds` : 'Could not connect', ms: Date.now() - started };
  } finally { clearTimeout(timer); }
}

// Runs fn over items, a few at a time, in order of arrival.
async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, worker));
  return out;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || `${one}s`)}`;
const longDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
const dollars = (c) => (c == null ? 'an amount' : `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
const inList = (names) => `in.(${names.map((n) => `"${String(n).replace(/["\\]/g, '')}"`).join(',')})`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The loudest tier in a list.
const RANK = { now: 0, today: 1, digest: 2 };
const loudest = (list) => list.slice().sort((a, b) => RANK[a] - RANK[b])[0] || 'today';

module.exports = { DAY, PAGE_CAP, WHOLE_CAP, get, answers, pool, plural, longDay, dollars, inList, sleep, loudest };
