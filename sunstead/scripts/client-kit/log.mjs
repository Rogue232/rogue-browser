// npm run client:log <slug> "what changed" "who asked" [deploy link]
// Adds one dated line to clients/<slug>/changes.md.
import fs from 'node:fs';
import path from 'node:path';
import { CLIENTS } from './lib/core.mjs';
import { logChange } from './lib/changes.mjs';

const [, , slug, what, who, link] = process.argv;
if (!slug || !what || !who) { console.log('Usage: npm run client:log <slug> "what changed" "who asked" [deploy link]\nExample: npm run client:log smith-heating "New Saturday hours" "Dana Smith, by text"'); process.exit(1); }
if (!fs.existsSync(path.join(CLIENTS, slug))) { console.log(`There is no clients/${slug}/ folder.`); process.exit(1); }
console.log(`Logged in clients/${slug}/changes.md:\n${logChange(slug, { what, who, link })}`);
