// Entry point for Kiro's mcp.json: node scripts/run-ts.mjs apps/igor/src/mcp-server.ts
// Speaks MCP over stdin/stdout, so nothing in this process may write to stdout.
// Env: IGOR_MAP (default fulfilment) and IGOR_SCENARIO (default night-pick), checked with zod.
import { serveStdio } from 'leash/mcp';
import { createIgorMcpServer, mcpStartFromEnv } from './mcp-factory';

const start = mcpStartFromEnv(process.env);
if (!start.ok) {
  process.stderr.write(`igor mcp: ${start.error}\n`);
  process.exit(1);
}
await serveStdio(createIgorMcpServer({ start: start.value }));
