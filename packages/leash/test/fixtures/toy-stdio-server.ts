// Test fixture: the toy counter domain served over stdio (started by scripts/run-ts.mjs).
import { createMcpServer, serveStdio } from '../../src/mcp/index';
import { makeCounterDomain } from './counter';

await serveStdio(
  createMcpServer(makeCounterDomain(), { name: 'toy', initialState: () => ({ n: 0 }), seed: 1 }),
);
