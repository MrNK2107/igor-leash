/* global process */
// Starts the leash-bridge (npm run start -w deploy/leash-bridge). The IGOR world and domain use
// extensionless TypeScript imports, so the source runs through the repo's Vite SSR loader
// (scripts/lib/load-ts.mjs), the same way the MCP server and the exporter run.
import { createTsLoader } from '../../../scripts/lib/load-ts.mjs';

const loader = await createTsLoader();
let code;
try {
  const { main } = await loader.load('/deploy/leash-bridge/src/main.ts');
  code = await main(process.env);
} finally {
  await loader.close();
}
process.exit(code ?? 1);
