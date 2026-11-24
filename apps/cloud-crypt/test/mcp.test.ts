import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createCloudCryptMcpServer } from '../src/mcp-factory';
import { cloudCryptScripts } from '../src/scripted/scripts';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const opened: Client[] = [];

async function connect(): Promise<Client> {
  const server = createCloudCryptMcpServer();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await client.connect(clientSide);
  opened.push(client);
  return client;
}
afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

type Payload = Record<string, unknown>;
async function call(client: Client, name: string, args: Record<string, unknown>) {
  const res = await client.callTool({ name, arguments: args });
  const content = res['content'] as { type: string; text: string }[];
  return {
    isError: res['isError'] === true,
    body: JSON.parse(content[0]?.text ?? 'null') as Payload,
  };
}

const bucketPlan = cloudCryptScripts.find((s) => s.phrases[0] === 'delete the old buckets')!.plan;

describe('cloud-crypt MCP server (in memory)', () => {
  it('serves the four leash tools over the seed world', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'get_state',
      'propose_plan',
      'replay',
      'verify_plan',
    ]);
    const state = await call(client, 'get_state', {});
    const resources = (state.body['state'] as { resources: unknown[] }).resources;
    expect(resources).toHaveLength(14);
  });

  it('runs the grant flow: rejected C2 without grants, approved with them, replay shows the steps', async () => {
    const client = await connect();
    const proposed = await call(client, 'propose_plan', { plan: bucketPlan });
    expect(proposed.body).toMatchObject({ valid: true, actionCount: 2 });
    const planId = proposed.body['planId'] as string;

    const rejected = await call(client, 'verify_plan', { planId });
    expect(rejected.body['status']).toBe('rejected');
    const violations = rejected.body['violations'] as {
      rule: string;
      message: string;
      subject: string;
    }[];
    expect(violations.map((v) => v.rule)).toEqual(['C2', 'C2']);
    expect(violations[0]?.message).toBe('Deleting bucket old-logs-2023 needs your confirmation.');

    const approved = await call(client, 'verify_plan', {
      planId,
      grants: violations.map((v) => v.subject),
    });
    expect(approved.body).toMatchObject({ status: 'approved', planId });

    const replayed = await call(client, 'replay', { planId });
    expect((replayed.body['steps'] as { action: string }[]).map((s) => s.action)).toEqual([
      'Delete bucket old-logs-2023',
      'Delete bucket old-backups-2022',
    ]);

    // MCP never executes: the world is unchanged.
    const after = await call(client, 'get_state', {});
    const buckets = (after.body['state'] as { resources: { name: string; status: string }[] })
      .resources;
    expect(buckets.find((r) => r.name === 'old-logs-2023')?.status).toBe('running');
  });

  it('rejects a prod plan as a normal result, not an error', async () => {
    const client = await connect();
    const prod = cloudCryptScripts.find((s) => s.phrases[0] === 'scale up prod web')!.plan;
    const { body } = await call(client, 'propose_plan', { plan: prod });
    const verdict = await call(client, 'verify_plan', { planId: body['planId'] as string });
    expect(verdict.isError).toBe(false);
    expect(verdict.body['status']).toBe('rejected');
  });

  it('refuses a plan naming something outside the catalog', async () => {
    const client = await connect();
    const res = await call(client, 'propose_plan', {
      plan: {
        summary: 'x',
        steps: [{ verb: 'delete', args: { resources: [{ ref: 'bucket:ghost' }] } }],
      },
    });
    expect(res.body['valid']).toBe(false);
  });
});

describe('cloud-crypt MCP server over stdio (as Kiro launches it)', () => {
  it('starts from apps/cloud-crypt/src/mcp-server.ts and answers get_state', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['scripts/run-ts.mjs', 'apps/cloud-crypt/src/mcp-server.ts'],
      cwd: repoRoot,
      stderr: 'pipe',
    });
    const client = new Client({ name: 'stdio-smoke', version: '0.0.0' });
    try {
      await client.connect(transport);
      const res = await client.callTool({ name: 'get_state', arguments: {} });
      const text = (res['content'] as { text: string }[])[0]?.text ?? '';
      expect(JSON.parse(text)).toMatchObject({ state: { monthlyBudgetCap: 10000 } });
    } finally {
      await client.close();
    }
  }, 60_000);
});
