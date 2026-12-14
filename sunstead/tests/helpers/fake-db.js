// A small in-memory stand-in for the Supabase REST calls the server code makes (sb.db). It supports
// the PostgREST filters this codebase uses: eq, neq, lt, lte, gt, gte, is.null, not.is.null, in, like, ilike, or,
// plus order and limit. Unique keys are declared per table (or named by on_conflict in the path), and a
// clash throws a 409 like PostgREST.
const crypto = require('node:crypto');

function makeFakeDb({ unique = {}, defaults = {} } = {}) {
  const tables = {};
  const calls = [];
  const rows = (t) => (tables[t] = tables[t] || []);

  function parse(path) {
    const [table, qs = ''] = path.split('?');
    const filters = [];
    let order = null, limit = null, conflict = null;
    for (const part of qs.split('&').filter(Boolean)) {
      const i = part.indexOf('=');
      const key = decodeURIComponent(part.slice(0, i));
      const val = decodeURIComponent(part.slice(i + 1));
      if (key === 'select') continue;
      if (key === 'on_conflict') { conflict = val.split(','); continue; }
      if (key === 'order') { order = val; continue; }
      if (key === 'limit') { limit = Number(val); continue; }
      filters.push([key, val]);
    }
    return { table, filters, order, limit, conflict };
  }
  function test(row, [key, val]) {
    // or=(kind.like.pod.*,kind.like.incident.*): any one of the listed conditions.
    if (key === 'or') {
      return val.replace(/^\(|\)$/g, '').split(',').some((cond) => { const i = cond.indexOf('.'); return test(row, [cond.slice(0, i), cond.slice(i + 1)]); });
    }
    const v = row[key];
    if (val === 'is.null') return v == null;
    if (val === 'not.is.null') return v != null;
    const dot = val.indexOf('.');
    const op = val.slice(0, dot), arg = val.slice(dot + 1);
    const cmp = (a, b) => (typeof a === 'number' ? a - Number(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
    if (op === 'eq') return String(v) === arg;
    if (op === 'neq') return String(v) !== arg;
    if (op === 'lt') return v != null && cmp(v, arg) < 0;
    if (op === 'lte') return v != null && cmp(v, arg) <= 0;
    if (op === 'gt') return v != null && cmp(v, arg) > 0;
    if (op === 'gte') return v != null && cmp(v, arg) >= 0;
    if (op === 'in') return arg.replace(/^\(|\)$/g, '').split(',').includes(String(v));
    if (op === 'like') {
      const re = new RegExp('^' + arg.split('*').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
      return re.test(String(v == null ? '' : v));
    }
    if (op === 'ilike') {
      if (!arg.includes('*')) return String(v || '').toLowerCase() === arg.toLowerCase();
      const re = new RegExp('^' + arg.split('*').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
      return re.test(String(v || ''));
    }
    throw new Error(`fake-db: unsupported filter ${key}=${val}`);
  }
  function select(table, filters) { return rows(table).filter((r) => filters.every((f) => test(r, f))); }

  async function db(method, path, { body, prefer } = {}) {
    calls.push({ method, path, body });
    const { table, filters, order, limit, conflict } = parse(path);
    const wantRows = !!(prefer && prefer.includes('return=representation'));
    if (method === 'GET') {
      let out = select(table, filters).map((r) => ({ ...r }));
      if (order) {
        const [col, dir] = order.split('.');
        out.sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
      }
      if (limit != null) out = out.slice(0, limit);
      return out;
    }
    if (method === 'POST') {
      const list = Array.isArray(body) ? body : [body];
      const made = [];
      items: for (const item of list) {
        const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...(defaults[table] || {}), ...item };
        // A path's on_conflict=<cols> is a unique key too, as it is in PostgREST.
        for (const cols of (unique[table] || []).concat(conflict ? [conflict] : [])) {
          const clash = rows(table).find((r) => cols.every((c) => String(r[c]) === String(row[c])));
          if (clash) {
            if (prefer && prefer.includes('resolution=merge-duplicates')) { Object.assign(clash, item); made.push(clash); continue items; }
            if (prefer && prefer.includes('resolution=ignore-duplicates')) continue items;
            const err = new Error('duplicate key value violates unique constraint'); err.status = 409; throw err;
          }
        }
        if (!made.includes(row)) { rows(table).push(row); made.push(row); }
      }
      return wantRows ? made.map((r) => ({ ...r })) : null;
    }
    if (method === 'PATCH') {
      const hit = select(table, filters);
      hit.forEach((r) => Object.assign(r, body));
      return wantRows ? hit.map((r) => ({ ...r })) : null;
    }
    if (method === 'DELETE') {
      const hit = new Set(select(table, filters));
      tables[table] = rows(table).filter((r) => !hit.has(r));
      return null;
    }
    throw new Error(`fake-db: unsupported method ${method}`);
  }
  return { db, tables, calls, rows, reset() { for (const k of Object.keys(tables)) delete tables[k]; calls.length = 0; } };
}

module.exports = { makeFakeDb };
