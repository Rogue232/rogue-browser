// ORCHESTRA.md (the map) and netlify/lib/orchestra/registry.js (what is built) must agree, both ways.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const map = fs.readFileSync(path.join(ROOT, 'ORCHESTRA.md'), 'utf8');
const { STATIONS } = require('../netlify/lib/orchestra/registry.js');

// Each station heading with the body that follows it, up to the next heading.
function sections() {
  const out = new Map();
  const re = /^### (D\d+\.\d+) · ([^\n]+)\n([\s\S]*?)(?=^### |^## |(?![\s\S]))/gm;
  let m;
  while ((m = re.exec(map))) out.set(m[1], { name: m[2].trim(), body: m[3] });
  return out;
}

test('every built station has its heading in ORCHESTRA.md, tagged [exists, naming its files', () => {
  const s = sections();
  for (const st of STATIONS) {
    const sec = s.get(st.id);
    assert.ok(sec, `${st.id} is in the registry but has no heading in ORCHESTRA.md`);
    assert.ok(sec.name.startsWith(st.name), `${st.id}: the map calls it "${sec.name}", the registry "${st.name}"`);
    const code = (sec.body.match(/^- \*\*Code:\*\*.*$/m) || [''])[0];
    assert.match(code, /\[exists/, `${st.id}: its Code line isn't tagged [exists`);
    for (const f of st.files) {
      assert.ok(fs.existsSync(path.join(ROOT, f)), `${st.id}: ${f} doesn't exist`);
      assert.ok(code.includes(f), `${st.id}: the map's Code line doesn't name ${f}`);
    }
  }
});

test('every station file the map calls [exists is in the registry', () => {
  const ids = new Set(STATIONS.map((x) => x.id));
  for (const [id, sec] of sections()) {
    const code = (sec.body.match(/^- \*\*Code:\*\*.*$/m) || [''])[0];
    // A station file is built when the first status tag after it is [exists...].
    const re = /`(netlify\/lib\/stations\/[^`]+)`/g;
    let m;
    while ((m = re.exec(code))) {
      const tag = (code.slice(m.index).match(/`\[(exists|to build|external)[^\]]*\]`/) || [])[1];
      if (tag === 'exists') assert.ok(ids.has(id), `${id}: ${m[1]} is tagged [exists but ${id} isn't in the registry`);
    }
  }
});

test('every station id the code writes to the audit log is a registered station', () => {
  const ids = new Set(STATIONS.map((x) => x.id));
  const dir = path.join(ROOT, 'netlify', 'lib', 'stations');
  for (const sub of fs.readdirSync(dir)) {
    for (const f of fs.readdirSync(path.join(dir, sub))) {
      const src = fs.readFileSync(path.join(dir, sub, f), 'utf8');
      const m = src.match(/const STATION = ([^;]+);/);
      assert.ok(m, `${sub}/${f} declares no STATION`);
      for (const id of m[1].match(/D\d+\.\d+/g) || []) assert.ok(ids.has(id), `${sub}/${f} writes ${id}, which isn't in the registry`);
    }
  }
});
