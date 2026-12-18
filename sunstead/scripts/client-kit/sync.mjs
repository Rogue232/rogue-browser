// Part of `npm run build`: rewrites netlify/lib/clients.generated.json from every clients/*/client.json,
// so Sunstead's own form handler never ships with an out-of-date list of kit clients.
import { writeRegistry, expectedRegistry } from './lib/registry.mjs';

const changed = await writeRegistry();
const { clients } = await expectedRegistry();
console.log(`client kit: ${clients.length} client${clients.length === 1 ? '' : 's'} in the registry (${clients.filter((c) => c.stage === 'live' && !c.sample).length} live)${changed ? ', file updated' : ''}`);
