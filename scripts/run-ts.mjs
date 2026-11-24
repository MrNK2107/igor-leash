// Usage: node scripts/run-ts.mjs <file.ts>
// Imports a TypeScript entry file (for example apps/igor/src/mcp-server.ts) and keeps the
// process alive for it. Used by Kiro's mcp.json entries and by the stdio smoke test.
import { resolve } from 'node:path';
import { createTsLoader, repoRoot } from './lib/load-ts.mjs';

const target = process.argv[2];
if (target === undefined) {
  process.stderr.write('usage: node scripts/run-ts.mjs <file.ts>\n');
  process.exit(2);
}

const loader = await createTsLoader();
try {
  await loader.load(resolve(repoRoot, target));
} catch (e) {
  process.stderr.write(`run-ts: could not start ${target}: ${e instanceof Error ? e.stack : e}\n`);
  await loader.close();
  process.exit(1);
}
