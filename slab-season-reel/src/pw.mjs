// Resolve the pre-installed Playwright (CommonJS) from ESM.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
export const chromium = pw.chromium;
