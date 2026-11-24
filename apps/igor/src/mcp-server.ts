// Entry point for Kiro's mcp.json: node scripts/run-ts.mjs apps/igor/src/mcp-server.ts
// Speaks MCP over stdin/stdout, so nothing in this process may write to stdout.
import { serveStdio } from 'leash/mcp';
import { createIgorMcpServer } from './mcp-factory';

await serveStdio(createIgorMcpServer());
