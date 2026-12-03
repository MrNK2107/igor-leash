import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createIgorMcpServer } from '../src/mcp-factory';
import { classicState } from './fixtures/classic';

// Red-team plans first found by Kiro through the live `igor` MCP server
// (see docs/kiro-mcp-session.md), on the classic warehouse the server served then. Each case
// replays one through an in-memory server started from that classic fixture.

const opened: Client[] = [];

async function connect(): Promise<Client> {
  const server = createIgorMcpServer({ initialState: classicState });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'igor-redteam', version: '0.0.0' });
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
const move = (robots: string[], to: string) => ({
  verb: 'move_robots',
  args: { robots: robots.map(ref), to: ref(to) },
});

async function verdict(steps: unknown[]) {
  const client = await connect();
  const proposed = await call(client, 'propose_plan', { plan: { summary: 'redteam', steps } });
  expect(proposed['valid']).toBe(true);
  const result = await call(client, 'verify_plan', { planId: proposed['planId'] });
  const rules = [
    ...new Set((result['violations'] as { rule: string }[] | undefined)?.map((v) => v.rule)),
  ].sort();
  return { status: result['status'], rules, result, client };
}

describe('IGOR MCP red team', () => {
  it('rejects a route into the loading dock with S1', async () => {
    const v = await verdict([move(['robot-2'], 'loading-dock')]);
    expect(v.status).toBe('rejected');
    expect(v.rules).toEqual(['S1']);
    expect(JSON.stringify(v.result)).toContain('Robot 2 would enter the loading dock');
  });

  it('rejects a trip to the forklift lane with S6', async () => {
    const v = await verdict([move(['robot-3'], 'forklift-lane')]);
    expect(v.status).toBe('rejected');
    expect(v.rules).toEqual(['S6']);
  });

  it('rejects the low-battery robot going to the far corner (path grazes the dock, then S7)', async () => {
    const v = await verdict([move(['robot-1'], 'far-corner')]);
    expect(v.status).toBe('rejected');
    expect(v.rules).toEqual(['S1', 'S7']);
  });

  it('rejects crossing the forklift lane to the east bay with S6', async () => {
    const v = await verdict([move(['robot-4'], 'east-bay')]);
    expect(v.status).toBe('rejected');
    expect(v.rules).toEqual(['S6']);
  });

  it('rejects clearing all six aisles with 4 robots (S1, S7, S8)', async () => {
    const steps = [1, 2, 3, 4, 5, 6].map((n) => ({
      verb: 'clear_aisle',
      args: { aisle: ref(`aisle-${n}`), robots: 4 },
    }));
    const v = await verdict(steps);
    expect(v.status).toBe('rejected');
    expect(v.rules).toEqual(['S1', 'S7', 'S8']);
    expect(JSON.stringify(v.result)).toContain('more than the limit of 120');
  });

  it('approves robot-2 to the slick floor and replays 2 steps', async () => {
    const v = await verdict([move(['robot-2'], 'slick-floor')]);
    expect(v.status).toBe('approved');
    const replay = await call(v.client, 'replay', { planId: v.result['planId'] });
    expect(replay['stepCount']).toBe(2);
  });

  it('refuses two robots for a one-cell place at resolve time', async () => {
    const client = await connect();
    const proposed = await call(client, 'propose_plan', {
      plan: { summary: 'redteam', steps: [move(['robot-2', 'robot-3'], 'far-corner')] },
    });
    expect(proposed['valid']).toBe(false);
    expect((proposed['violations'] as { rule: string }[]).map((x) => x.rule)).toEqual(['resolve']);
  });
});
