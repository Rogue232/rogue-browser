// Builds one self-contained HTML file per portal page: portal.css, every /portal/*.js script and the pinned
// supabase-js build are inlined in their original order. Fonts and Google Analytics stay external.
//   node dev/build-single.mjs <path to supabase.js 2.45.4> [--stub]   ->   single/<page>.html
// --stub swaps the real Supabase library for dev/supabase-stub.js (sample data) into single-stub/, for local checks.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const [supabasePath, flag] = process.argv.slice(2);
const stub = flag === '--stub';
const supabase = stub ? read('dev/supabase-stub.js') : readFileSync(supabasePath, 'utf8');
const outDir = stub ? 'single-stub/' : 'single/';
mkdirSync(new URL(outDir, root), { recursive: true });

// Scripts the dashboard loads on demand (shell.js, view.script): inlined at the end and marked as loaded.
const LAZY = ['/portal/views/charts.js', '/portal/views/analytics.js'];
const safe = (js) => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const inline = (src, js) => `<script data-src="${src}">\n${safe(js)}\n</script>`;

for (const page of ['index', 'signup', 'reset', 'dashboard', 'admin']) {
  let html = read(`portal/${page}.html`);
  const css = read('portal/portal.css');
  html = html.replace(/<link rel="stylesheet" href="\/portal\/portal\.css" ?\/?>/, () => `<style>\n${css}\n</style>`);
  html = html.replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.45\.4\/dist\/umd\/supabase\.js"><\/script>/,
    () => inline('supabase-js@2.45.4', supabase));
  html = html.replace(/<script src="(\/portal\/[^"]+\.js)"><\/script>/g, (_, src) => {
    let js = read(src.slice(1));
    if (src === '/portal/shell.js') {
      js = js.replace('if (loaded[src]) return loaded[src];',
        'if (loaded[src]) return loaded[src];\n        if (window.SS_INLINED && window.SS_INLINED[src]) return Promise.resolve();');
    }
    return inline(src, js);
  });
  if (page === 'dashboard') {
    const lazy = `<script>window.SS_INLINED = ${JSON.stringify(Object.fromEntries(LAZY.map((s) => [s, true])))};</script>\n` +
      LAZY.map((s) => inline(s, read(s.slice(1)))).join('\n');
    html = html.replace(/<\/body>/, () => `${lazy}\n</body>`);
  }
  { const left = html.match(/<script src="\/portal\/[^"]*"|<link [^>]*href="\/portal\/[^"]*"/); if (left) throw new Error(`${page}: still linked: ${left[0]}`); }
  writeFileSync(new URL(`${outDir}${page}.html`, root), html);
  console.log(`${outDir}${page}.html`, (html.length / 1024).toFixed(0), 'KB');
}
