import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createIgorMcpServer } from '../src/mcp-factory';
import { igorScripts } from '../src/scripted/scripts';

const opened: Client[] = [];

async function connect(): Promise<Client> {
  const server = createIgorMcpServer();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'igor-test', version: '0.0.0' });
  await client.connect(clientSide);
  opened.push(client);
  return client;
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const res = await client.callTool({ name, arguments: args });
  const content = res['content'] as { text: string }[];
  return {
    isError: res['isError'] === true,
    body: JSON.parse(content[0]?.text ?? 'null') as Record<string, unknown>,
  };
}

describe('IGOR MCP server', () => {
  it('lists exactly the four Leash tools', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'get_state',
      'propose_plan',
      'replay',
      'verify_plan',
    ]);
  });

  it('serves the IGOR state and rejects the demo peak with S1', async () => {
    const client = await connect();
    const state = await call(client, 'get_state', {});
    expect(JSON.stringify(state.body)).toContain('robot-2');
    const peak = igorScripts[1]?.plan;
    const proposed = await call(client, 'propose_plan', { plan: peak });
    expect(proposed.isError).toBe(false);
    const verdict = await call(client, 'verify_plan', { planId: proposed.body['planId'] });
    expect(JSON.stringify(verdict.body)).toContain('"S1"');
    expect(JSON.stringify(verdict.body)).toContain('Robot 2 would enter the loading dock');
  });
});
