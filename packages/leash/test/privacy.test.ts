import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { counterCatalog } from './fixtures/counter';
import {
  errReply,
  fakeAdapter,
  fakeClock,
  fakeFetch,
  fakeResponse,
  okReply,
} from './fixtures/llmFakes';
import {
  createBudgetGuard,
  createScriptedAdapter,
  httpProxyAdapter,
  memoryStore,
  planFromText,
  withBudget,
  withFallback,
} from '../src/llm/index';
import { providerAdapter } from '../src/llm/provider';

const CLIENT = 'client-SECRET-0123456789';
const KEY = 'sk-SECRET-KEY-abcdef';
const pricing = { inputUsdPerMTok: 1, outputUsdPerMTok: 1 };
const plan = { summary: 'add five', steps: [{ verb: 'add', args: { amount: 5 } }] };

describe('privacy (llm task 9): no client ids or keys in logs or replies', () => {
  const methods = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
  const spies = new Map<string, ReturnType<typeof vi.spyOn>>();

  beforeEach(() => {
    for (const m of methods)
      spies.set(
        m,
        vi.spyOn(console, m).mockImplementation(() => undefined),
      );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    spies.clear();
  });

  it('every path stays silent and never echoes the client id or the provider key', async () => {
    const outputs: unknown[] = [];
    const sent: string[] = [];
    const req = { system: 's', user: 'u', maxOutputTokens: 50 };

    // 1. planFromText over a scripted adapter, a failing adapter and a throwing adapter.
    const scripted = createScriptedAdapter([{ phrases: ['add five'], plan }]);
    outputs.push(await planFromText(scripted, 'add five', counterCatalog, { clientId: CLIENT }));
    outputs.push(await planFromText(scripted, 'nonsense', counterCatalog, { clientId: CLIENT }));
    outputs.push(
      await planFromText(fakeAdapter([errReply('unavailable')]), 'x', counterCatalog, {
        clientId: CLIENT,
      }),
    );
    outputs.push(
      await planFromText(
        { name: 'throws', complete: () => Promise.reject(new Error(`boom ${KEY}`)) },
        'x',
        counterCatalog,
        { clientId: CLIENT },
      ),
    );

    // 2. Budget guard: admitted, rate-limited and over-cap paths.
    const clock = fakeClock();
    const guard = createBudgetGuard(
      {
        model: 'm',
        dailyCapUsd: 0.001,
        totalCapUsd: 0.001,
        perIp: { perMinute: 1, perDay: 5 },
        maxInputChars: 280,
        maxOutputTokens: 100,
      },
      memoryStore(clock),
      clock,
    );
    const budgeted = withBudget(fakeAdapter([okReply('{}', 0.0001)]), guard, pricing);
    for (let i = 0; i < 3; i++) outputs.push(await budgeted.complete(req, { clientId: CLIENT }));
    outputs.push(await guard.admit(CLIENT, 1)); // over the cap

    // 3. Fallback degrading from a failing primary.
    outputs.push(
      await withFallback(fakeAdapter([errReply('rate_limited', 3)]), scripted).complete(
        { system: 's', user: 'add five', maxOutputTokens: 5 },
        { clientId: CLIENT },
      ),
    );

    // 4. HTTP proxy adapter: success, failure, bad body. Requests must not carry the client id.
    for (const res of [
      fakeResponse(200, { text: 'x', costUsd: 0, mode: 'live' }),
      fakeResponse(500, { echo: CLIENT }),
      fakeResponse(200, 'junk'),
    ]) {
      const f = fakeFetch(() => res);
      outputs.push(
        await httpProxyAdapter('https://proxy.example', f).complete(req, { clientId: CLIENT }),
      );
      sent.push(...f.calls.map((c) => c.url + c.init.body + JSON.stringify(c.init.headers)));
    }

    // 5. Provider adapter: the key may appear only in the request's Authorization header.
    for (const res of [
      fakeResponse(401, { error: KEY }),
      fakeResponse(200, { choices: [{ message: { content: '{}' } }] }),
    ]) {
      const f = fakeFetch(() => res);
      outputs.push(
        await providerAdapter(f, KEY, 'm', { pricing }).complete(req, { clientId: CLIENT }),
      );
      for (const c of f.calls) {
        const { authorization, ...others } = c.init.headers;
        expect(authorization).toBe(`Bearer ${KEY}`);
        sent.push(c.url + c.init.body + JSON.stringify(others));
      }
    }
    const down = fakeFetch(() => {
      throw new Error(`connection failed, key ${KEY}`);
    });
    outputs.push(
      await providerAdapter(down, KEY, 'm', { pricing }).complete(req, { clientId: CLIENT }),
    );

    const everything = JSON.stringify(outputs);
    expect(everything.length).toBeGreaterThan(200);
    expect(everything).not.toContain(CLIENT);
    expect(everything).not.toContain(KEY);
    expect(sent.join('\n')).not.toContain(CLIENT);
    expect(sent.join('\n')).not.toContain(KEY);
    for (const m of methods) expect(spies.get(m)).not.toHaveBeenCalled();
  });
});
