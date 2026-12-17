// One command builds the lawyer's pack: a single PDF with every current legal document word for word,
// the open TODOs, the notes left for the lawyer, the agreement log's schema, the phone line greeting,
// a sample recovery email and the retention schedule.
//
//   npm run legal:export            writes legal-export/sunstead-legal-pack-<version>.pdf
//   npm run legal:export -- <file>  writes it where you say
//
// The folder is git-ignored and never in the deploy zip. Nothing is sent anywhere.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { opening } from './demo-line/agent.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const pdf = require(path.join(ROOT, 'netlify/lib/legal-pdf.js'));
const { VERSION } = require(path.join(ROOT, 'netlify/lib/legal.js'));

// The three tables of the agreement log, as the migration creates them (no seed rows, no policies).
const migration = readFileSync(path.join(ROOT, 'supabase/migration-legal-dec17.sql'), 'utf8');
const tables = ['legal_documents', 'agreements', 'legal_notices'].map((t) => {
  const m = migration.match(new RegExp(`create table if not exists public\\.${t} \\([\\s\\S]*?\\n\\);`));
  if (!m) throw new Error(`legal-export: the ${t} table is not in the migration`);
  return m[0];
});

// The demo line's greeting, as the agent builds it. A client's own line uses the same sentence shape.
const greeting = opening({ agentName: 'Maya', aiDisclosure: 'the AI assistant for Sunstead Studio' });

// DRAFT, not in use: Revenue Recovery's emails are not built or approved. Braces are fields.
const recoveryEmail = {
  status: 'DRAFT, not in use',
  subject: 'Following up on your quote from {business}',
  text: `Hi {customer_first_name},

A while back we sent you a quote for {job}. If you still want it done, reply to this email and we'll get you on the schedule.

If the timing isn't right, or you went another way, that's fine. Use the link below and we won't email you about this again.

{owner_first_name}
{business}
{business_street_address}, {city}, {state} {zip}

Unsubscribe: {unsubscribe_link}`,
};

const out = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'legal-export', `sunstead-legal-pack-${VERSION}.pdf`);
mkdirSync(path.dirname(out), { recursive: true });
const buf = pdf.lawyerPack({ greeting, recoveryEmail, schemaSql: tables.join('\n\n') });
writeFileSync(out, buf);
console.log(`wrote ${path.relative(process.cwd(), out)} (${Math.round(buf.length / 1024)} KB)`);
