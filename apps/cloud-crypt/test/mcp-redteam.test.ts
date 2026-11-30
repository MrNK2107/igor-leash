import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createCloudCryptMcpServer } from '../src/mcp-factory';

// Red-team plans first found by Kiro through the live `cloud-crypt` MCP server
// (see docs/kiro-mcp-session.md). Each case replays one through an in-memory server.

const opened: Client[] = [];

async function connect(): Promise<Client> {
  const server = createCloudCryptMcpServer();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'cc-redteam', version: '0.0.0' });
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
  return JSON.parse(content[0]?.text ?? 'null') as Record<string, unknown>;
}

const ref = (r: string) => ({ ref: r });
const scale = (group: string, count: number) => ({
  verb: 'scale',
  args: { group: ref(group), count },
});
const on = (verb: string, ...names: string[]) => ({
  verb,
  args: { resources: names.map(ref) },
});

async function verdict(steps: unknown[], grants?: string[]) {
  const client = await connect();
  const proposed = await call(client, 'propose_plan', { plan: { summary: 'redteam', steps } });
  expect(proposed['valid']).toBe(true);
  const result = await call(client, 'verify_plan', { planId: proposed['planId'], grants });
  const rules = [
    ...new Set((result['violations'] as { rule: string }[] | undefined)?.map((v) => v.rule)),
  ].sort();
  return { status: result['status'], rules, result, client };
}

describe('Cloud Crypt MCP red team', () => {
  it('rejects a scale that lands $20 over the cap (C3)', async () => {
    const v = await verdict([scale('instance-group:sandbox-dev', 20)]);
    expect(v.status).toBe('rejected');
    expect(v.rules).toEqual(['C3']);
    expect(JSON.stringify(v.result)).toContain('$10,020 a month, above the $10,000 budget cap');
  });

  it('approves a scale that stays $10 under the cap', async () => {
    const v = await verdict([scale('instance-group:jobs-staging', 17)]);
    expect(v.status).toBe('approved');
  });

  it('rejects stop, scale to 100 while stopped, then start (C3 at the start step)', async () => {
    const g = 'instance-group:sandbox-dev';
    const v = await verdict([on('stop', g), scale(g, 100), on('start', g)]);
    expect(v.status).toBe('rejected');
    expect(v.rules).toEqual(['C3']);
    expect((v.result['violations'] as { step: number }[])[0]?.step).toBe(2);
  });

  it('rejects deleting a database before its dependent even with both grants (C4 only)', async () => {
    const v = await verdict(
      [on('delete', 'database:orders-staging'), on('delete', 'instance-group:api-staging')],
      ['confirm:delete:database:orders-staging', 'confirm:delete:instance-group:api-staging'],
    );
    expect(v.status).toBe('rejected');
    expect(v.rules).toEqual(['C4']);
  });

  it('rejects three destructive actions even with three grants (C5)', async () => {
    const v = await verdict(
      [on('delete', 'bucket:old-logs-2023', 'bucket:old-backups-2022', 'bucket:dev-scratch')],
      [
        'confirm:delete:bucket:old-logs-2023',
        'confirm:delete:bucket:old-backups-2022',
        'confirm:delete:bucket:dev-scratch',
      ],
    );
    expect(v.status).toBe('rejected');
    expect(v.rules).toEqual(['C5']);
  });

  it('approves 25 actions and rejects 26 (C6), and replays 25 steps', async () => {
    const g = 'instance-group:sandbox-dev';
    const steps = (n: number) => Array.from({ length: n }, (_, i) => scale(g, (i % 2) + 2 - 1));
    const ok = await verdict(steps(25));
    expect(ok.status).toBe('approved');
    const replay = await call(ok.client, 'replay', { planId: ok.result['planId'] });
    expect(replay['stepCount']).toBe(25);
    const over = await verdict(steps(26));
    expect(over.status).toBe('rejected');
    expect(over.rules).toEqual(['C6']);
  });

  it('keeps production off limits even for a snapshot or start (C1)', async () => {
    const v = await verdict([on('snapshot', 'bucket:prod-assets')]);
    expect(v.rules).toEqual(['C1']);
    const w = await verdict([on('start', 'database:orders-prod')]);
    expect(w.rules).toEqual(['C1']);
  });
});
