// clients/<slug>/changes.md: the dated log of everything done to a client's site. Append-only:
// a new line goes on the end and no line is ever rewritten.
import fs from 'node:fs';
import path from 'node:path';
import { CLIENTS } from './core.mjs';

const HEAD = (slug) => `# Changes: ${slug}

One line per change, newest last. Add a line, never edit one.
Add one with: npm run client:log ${slug} "what changed" "who asked"

| Date | What | Who asked | Deploy link |
| --- | --- | --- | --- |
`;
const cell = (s) => String(s || '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

export function logChange(slug, { what, who, link, date = new Date() }) {
  const file = path.join(CLIENTS, slug, 'changes.md');
  if (!fs.existsSync(path.dirname(file))) throw new Error(`clients/${slug}/ does not exist`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, HEAD(slug));
  const day = date.toISOString().slice(0, 10);
  const row = `| ${day} | ${cell(what)} | ${cell(who) || 'not recorded'} | ${cell(link) || 'none'} |\n`;
  fs.appendFileSync(file, row);
  return row.trim();
}
