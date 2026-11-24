// Entry point for Kiro's mcp.json: node scripts/run-ts.mjs apps/cloud-crypt/src/mcp-server.ts
import { serveStdio } from 'leash/mcp';
import { createCloudCryptMcpServer } from './mcp-factory';

await serveStdio(createCloudCryptMcpServer());
