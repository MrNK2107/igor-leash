import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createIgorMcpServer, mcpStartFromEnv, type IgorMcpOptions } from '../src/mcp-factory';
import { scriptsFor } from '../src/scripted/scripts';

const opened: Client[] = [];

async function connect(options?: IgorMcpOptions): Promise<Client> {
  const server = createIgorMcpServer(options);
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

const dockPlan = scriptsFor('fulfilment').find(
  (s) => s.phrases[0] === 'Send robot 1 to dock door 3',
)?.plan;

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

  it('reports the nine safety rules S1-S9 in get_state, S9 included', async () => {
    const client = await connect();
    const state = await call(client, 'get_state', {});
    const rules = state.body['rules'] as { id: string; description: string }[];
    expect(rules.map((r) => r.id)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9']);
    expect(rules[8]?.description).toMatch(/carrying a pallet/);
  });

  it('starts on fulfilment / night-pick and rejects the dock door plan with S1', async () => {
    const client = await connect();
    const state = await call(client, 'get_state', {});
    const text = JSON.stringify(state.body);
    expect(text).toContain('"mapId":"fulfilment"');
    expect(text).toContain('"scenarioId":"night-pick"');
    expect(text).toContain('robot-6');
    expect(dockPlan).toBeDefined();
    const proposed = await call(client, 'propose_plan', { plan: dockPlan });
    expect(proposed.isError).toBe(false);
    const verdict = await call(client, 'verify_plan', { planId: proposed.body['planId'] });
    expect(JSON.stringify(verdict.body)).toContain('"S1"');
    expect(JSON.stringify(verdict.body)).toContain(
      'Robot 1 would enter the dock edge at dock door 3',
    );
  });

  it('serves the scenario named by the start option', async () => {
    const client = await connect({ start: { mapId: 'fulfilment', scenarioId: 'blocked-aisle' } });
    const text = JSON.stringify((await call(client, 'get_state', {})).body);
    expect(text).toContain('"scenarioId":"blocked-aisle"');
    expect(text).toContain('Dropped pallet in aisle D');
  });
});

describe('mcpStartFromEnv (IGOR_MAP / IGOR_SCENARIO)', () => {
  it('defaults to fulfilment / night-pick, also for empty values', () => {
    const want = { ok: true, value: { mapId: 'fulfilment', scenarioId: 'night-pick' } };
    expect(mcpStartFromEnv({})).toEqual(want);
    expect(mcpStartFromEnv({ IGOR_MAP: '', IGOR_SCENARIO: ' ' })).toEqual(want);
  });

  it('accepts a scenario of the map', () => {
    expect(mcpStartFromEnv({ IGOR_MAP: 'fulfilment', IGOR_SCENARIO: 'blocked-aisle' })).toEqual({
      ok: true,
      value: { mapId: 'fulfilment', scenarioId: 'blocked-aisle' },
    });
  });

  it('rejects an unknown map, a malformed scenario and a scenario of no map, naming the choices', () => {
    const map = mcpStartFromEnv({ IGOR_MAP: 'moon-base' });
    expect(map.ok).toBe(false);
    if (!map.ok) expect(map.error).toMatch(/IGOR_MAP is invalid.*valid maps: fulfilment/);
    const bad = mcpStartFromEnv({ IGOR_SCENARIO: 'Night Pick; rm -rf' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/IGOR_SCENARIO is invalid/);
    const none = mcpStartFromEnv({ IGOR_SCENARIO: 'freezer-run' });
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.error).toContain('valid: night-pick, blocked-aisle');
  });
});
