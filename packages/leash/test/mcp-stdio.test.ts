import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

describe('leash/mcp over stdio (leash-mcp task 7)', () => {
  it('spawns the toy server as a child process and lists and calls tools', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['scripts/run-ts.mjs', 'packages/leash/test/fixtures/toy-stdio-server.ts'],
      cwd: repoRoot,
      stderr: 'pipe',
    });
    const client = new Client({ name: 'stdio-smoke', version: '0.0.0' });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        'get_state',
        'propose_plan',
        'replay',
        'verify_plan',
      ]);
      const res = await client.callTool({ name: 'get_state', arguments: {} });
      const text = (res['content'] as { text: string }[])[0]?.text ?? '';
      expect(JSON.parse(text)).toMatchObject({ state: { n: 0 } });
    } finally {
      await client.close();
    }
  }, 60_000);
});
