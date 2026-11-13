import { describe, expect, it } from 'vitest';
import { fakeFetch, fakeResponse } from '../../test/fixtures/llmFakes';
import { providerAdapter } from './provider';

const pricing = { inputUsdPerMTok: 0.15, outputUsdPerMTok: 0.6 };
const req = { system: 'SYS', user: 'USER', maxOutputTokens: 64 };
const caller = { clientId: 'hashed-client-id' };
const KEY = 'sk-test-KEY-123';
const completion = (
  content: string,
  usage?: { prompt_tokens: number; completion_tokens: number },
) => ({
  choices: [{ message: { content } }],
  ...(usage === undefined ? {} : { usage }),
});

describe('providerAdapter', () => {
  it('makes one chat-completions call and costs it from the reported token usage', async () => {
    const f = fakeFetch(() =>
      fakeResponse(
        200,
        completion('{"summary":"s","steps":[]}', { prompt_tokens: 1000, completion_tokens: 200 }),
      ),
    );
    const r = await providerAdapter(f, KEY, 'mini', { pricing }).complete(req, caller);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.text).toBe('{"summary":"s","steps":[]}');
      expect(r.value.mode).toBe('live');
      expect(r.value.costUsd).toBeCloseTo((1000 * 0.15 + 200 * 0.6) / 1e6, 10);
    }
    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init.headers['authorization']).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body) as Record<string, unknown>;
    expect(body).toMatchObject({ model: 'mini', max_tokens: 64, temperature: 0 });
    expect(body['messages']).toEqual([
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'USER' },
    ]);
    expect(init.body).not.toContain(KEY);
    expect(init.body).not.toContain('hashed-client-id');
  });

  it('has a configurable base URL', async () => {
    const f = fakeFetch(() =>
      fakeResponse(200, completion('{}', { prompt_tokens: 1, completion_tokens: 1 })),
    );
    await providerAdapter(f, KEY, 'm', { pricing, baseUrl: 'https://llm.example/v2/' }).complete(
      req,
      caller,
    );
    expect(f.calls[0]!.url).toBe('https://llm.example/v2/chat/completions');
  });

  it('charges the worst case for the request when the provider reports no usage', async () => {
    const f = fakeFetch(() => fakeResponse(200, completion('{}')));
    const r = await providerAdapter(f, KEY, 'm', { pricing }).complete(req, caller);
    expect(r.ok && r.value.costUsd).toBeCloseTo((Math.ceil(7 / 3) * 0.15 + 64 * 0.6) / 1e6, 10);
  });

  it('maps statuses like the proxy adapter and never leaks the key', async () => {
    for (const [status, kind] of [
      [429, 'rate_limited'],
      [402, 'budget_exhausted'],
      [401, 'unavailable'],
      [500, 'unavailable'],
    ] as const) {
      const f = fakeFetch(() => fakeResponse(status, { error: { message: `bad key ${KEY}` } }));
      const r = await providerAdapter(f, KEY, 'm', { pricing }).complete(req, caller);
      expect(r).toMatchObject({ ok: false, error: { kind } });
      expect(JSON.stringify(r)).not.toContain(KEY);
    }
  });

  it('reports network failures and unreadable answers', async () => {
    const down = fakeFetch(() => {
      throw new Error(`connect failed for ${KEY}`);
    });
    const r1 = await providerAdapter(down, KEY, 'm', { pricing }).complete(req, caller);
    expect(r1).toMatchObject({ ok: false, error: { kind: 'unavailable' } });
    expect(JSON.stringify(r1)).not.toContain(KEY);
    const odd = fakeFetch(() => fakeResponse(200, { choices: [] }));
    expect(await providerAdapter(odd, KEY, 'm', { pricing }).complete(req, caller)).toMatchObject({
      ok: false,
      error: { kind: 'bad_output' },
    });
  });
});
