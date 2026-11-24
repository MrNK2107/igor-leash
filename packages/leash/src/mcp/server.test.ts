import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { makeCounterDomain, UNLUCKY_GRANT } from '../../test/fixtures/counter';
import { createMcpServer } from './server';

const opened: Client[] = [];

async function connect(n = 0, seed = 1): Promise<Client> {
  const server = createMcpServer(makeCounterDomain(), {
    name: 'toy',
    initialState: () => ({ n }),
    seed,
  });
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

/** Calls a tool and returns the parsed JSON text content plus the isError flag. */
async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; body: Payload; structured: unknown }> {
  const res = await client.callTool({ name, arguments: args });
  const content = res['content'] as { type: string; text: string }[];
  expect(content[0]?.type).toBe('text');
  return {
    isError: res['isError'] === true,
    body: JSON.parse(content[0]?.text ?? 'null') as Payload,
    structured: res['structuredContent'],
  };
}

const add = (amount: number) => ({
  summary: `add ${amount}`,
  steps: [{ verb: 'add', args: { amount } }],
});

describe('createMcpServer over the in-memory transport', () => {
  it('lists exactly four tools, none of which executes anything', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'get_state',
      'propose_plan',
      'replay',
      'verify_plan',
    ]);
    expect(tools.some((t) => /exec|run|apply|commit/i.test(t.name))).toBe(false);
    for (const t of tools) {
      expect(t.description?.length ?? 0).toBeGreaterThan(20);
      expect(t.inputSchema.type).toBe('object');
    }
  });

  it('calls each tool and mirrors JSON text in structuredContent', async () => {
    const client = await connect(2);
    const state = await call(client, 'get_state', {});
    expect(state.isError).toBe(false);
    expect(state.body['state']).toEqual({ n: 2 });
    expect(state.structured).toEqual(state.body);

    const proposed = await call(client, 'propose_plan', { plan: add(5) });
    expect(proposed.body).toMatchObject({ valid: true, actionCount: 1 });
    const planId = proposed.body['planId'] as string;

    const verdict = await call(client, 'verify_plan', { planId });
    expect(verdict.body).toMatchObject({ status: 'approved', planId });

    const replayed = await call(client, 'replay', { planId });
    expect(replayed.body['steps']).toEqual([
      { index: 0, action: 'change the counter by 5', state: { n: 7 } },
    ]);

    // Nothing executed: the world is unchanged.
    expect((await call(client, 'get_state', {})).body['state']).toEqual({ n: 2 });
  });

  it('returns rejections as normal results with rule ids', async () => {
    const client = await connect(48);
    const { body } = await call(client, 'propose_plan', { plan: add(5) });
    const verdict = await call(client, 'verify_plan', { planId: body['planId'] as string });
    expect(verdict.isError).toBe(false);
    expect(verdict.body['status']).toBe('rejected');
    expect(verdict.body['violations']).toEqual([
      { rule: 'L1', message: 'Counter would reach 53, above the limit of 50.', step: 0 },
    ]);
  });

  it('is deterministic: equal seed, state and calls give equal outputs', async () => {
    const run = async () => {
      const client = await connect(10, 99);
      const out: unknown[] = [];
      out.push((await call(client, 'get_state', {})).body);
      const p = await call(client, 'propose_plan', { plan: add(3) });
      out.push(p.body);
      const id = p.body['planId'] as string;
      out.push((await call(client, 'verify_plan', { planId: id })).body);
      out.push((await call(client, 'verify_plan', { planId: id, grants: [UNLUCKY_GRANT] })).body);
      out.push((await call(client, 'replay', { planId: id })).body);
      return out;
    };
    expect(await run()).toEqual(await run());
  });

  it('does not expose any way to call an unknown tool', async () => {
    const client = await connect();
    const res = await client
      .callTool({ name: 'execute_plan', arguments: { planId: 'abcdef012345' } })
      .catch((e: unknown) => ({ isError: true, thrown: String(e) }));
    expect(res.isError).toBe(true);
  });
});

describe('malformed input (req 7)', () => {
  it.each([
    ['propose_plan', {}],
    ['propose_plan', { plan: 'add 3' }],
    ['verify_plan', { planId: 'not-a-plan-id' }],
    ['verify_plan', { planId: 'abcdef012345', grants: 'yes' }],
    ['replay', { planId: 5 }],
  ])('%s with %j yields an error result and the server stays usable', async (name, args) => {
    const client = await connect();
    const res = await client.callTool({ name, arguments: args });
    expect(res['isError']).toBe(true);
    const text = (res['content'] as { text: string }[])[0]?.text ?? '';
    expect(text.length).toBeGreaterThan(10);
    // Still alive afterwards.
    expect((await call(client, 'get_state', {})).isError).toBe(false);
  });
});

describe('unknown argument keys', () => {
  it('are dropped by the SDK before any handler runs, so they cannot smuggle anything in', async () => {
    const client = await connect(10);
    const { body } = await call(client, 'propose_plan', { plan: add(3) });
    const res = await call(client, 'verify_plan', {
      planId: body['planId'] as string,
      approve: true,
      skipRules: ['L2'],
    });
    expect(res.body['status']).toBe('rejected');
  });
});

describe('grants are per call (req 11)', () => {
  it('a second verify_plan without grants is rejected again', async () => {
    const client = await connect(10);
    const { body } = await call(client, 'propose_plan', { plan: add(3) });
    const planId = body['planId'] as string;
    const granted = await call(client, 'verify_plan', { planId, grants: [UNLUCKY_GRANT] });
    expect(granted.body['status']).toBe('approved');
    const second = await call(client, 'verify_plan', { planId });
    expect(second.body['status']).toBe('rejected');
    expect((second.body['violations'] as { rule: string }[])[0]?.rule).toBe('L2');
    // And the earlier approval no longer allows a replay.
    const replayed = await call(client, 'replay', { planId });
    expect(replayed.isError).toBe(true);
    expect(replayed.body).toMatchObject({ error: { kind: 'not_approved' } });
  });
});
