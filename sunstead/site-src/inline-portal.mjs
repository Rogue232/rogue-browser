// The portal pages ship as single files: every <script data-src="/portal/..."> block in portal/*.html
// carries a copy of that source file, so a page needs no extra requests (shell.js skips loading a file
// that is already inlined: window.SS_INLINED). Edit the source files, then run `npm run build`: this
// copies each source file back into every page that inlines it. The Supabase library block is left alone.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const dir = path.join(ROOT, 'portal');
for (const page of readdirSync(dir).filter((f) => f.endsWith('.html'))) {
  const file = path.join(dir, page);
  const src = readFileSync(file, 'utf8');
  let n = 0;
  const out = src.replace(/<script data-src="(\/portal\/[^"]+)">([\s\S]*?)<\/script>/g, (all, ref) => {
    const p = path.join(ROOT, ref);
    if (!existsSync(p)) throw new Error(`${page}: ${ref} is inlined but the source file is missing`);
    n++;
    const body = readFileSync(p, 'utf8').replace(/<\/script/gi, '<\\/script');
    return `<script data-src="${ref}">\n${body}\n</script>`;
  });
  if (out !== src) writeFileSync(file, out);
  console.log(`inlined ${n} source files into portal/${page}${out === src ? ' (no change)' : ''}`);
}

// portal.css is inlined as the first <style> block of every portal page (the one that starts with the
// stylesheet's own header comment). Copy the source file back into it.
const css = readFileSync(path.join(dir, 'portal.css'), 'utf8');
for (const page of readdirSync(dir).filter((f) => f.endsWith('.html'))) {
  const file = path.join(dir, page);
  const src = readFileSync(file, 'utf8');
  const marker = '/* Sunstead client portal';
  const at = src.indexOf('<style>\n' + marker);
  if (at === -1) throw new Error(`portal/${page}: the inlined portal.css block was not found`);
  const end = src.indexOf('</style>', at);
  const out = src.slice(0, at) + '<style>\n' + css + src.slice(end);
  if (out !== src) writeFileSync(file, out);
  console.log(`portal.css ${out === src ? 'already current' : 'inlined'} in portal/${page}`);
}
