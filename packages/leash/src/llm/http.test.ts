import { describe, expect, it } from 'vitest';
import { fakeFetch, fakeResponse } from '../../test/fixtures/llmFakes';
import { httpProxyAdapter } from './http';

const req = { system: 'SYS', user: 'USER', maxOutputTokens: 50 };
const caller = { clientId: 'hashed-client-id' };
const URL_ = 'https://proxy.example/complete';
const goodBody = { text: '{"summary":"s","steps":[]}', costUsd: 0.0004, mode: 'live' };

describe('httpProxyAdapter', () => {
  it('posts the request as JSON (without any client identity) and returns the validated reply', async () => {
    const f = fakeFetch(() => fakeResponse(200, goodBody));
    const r = await httpProxyAdapter(URL_, f).complete(req, caller);
    expect(r).toEqual({ ok: true, value: goodBody });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.url).toBe(URL_);
    expect(f.calls[0]!.init.method).toBe('POST');
    expect(f.calls[0]!.init.headers['content-type']).toBe('application/json');
    expect(JSON.parse(f.calls[0]!.init.body)).toEqual({
      system: 'SYS',
      user: 'USER',
      maxOutputTokens: 50,
    });
    expect(f.calls[0]!.init.body).not.toContain('hashed-client-id');
  });

  it('keeps a degradation reason the proxy reports', async () => {
    const body = { text: 'x', costUsd: 0, mode: 'scripted', reason: 'Live AI budget is used up' };
    const r = await httpProxyAdapter(
      URL_,
      fakeFetch(() => fakeResponse(200, body)),
    ).complete(req, caller);
    expect(r).toEqual({ ok: true, value: body });
  });

  it('maps 429 to rate_limited with the retry hint from the header or the body', async () => {
    const viaHeader = fakeFetch(() => fakeResponse(429, undefined, { 'retry-after': '12' }));
    expect(await httpProxyAdapter(URL_, viaHeader).complete(req, caller)).toMatchObject({
      ok: false,
      error: { kind: 'rate_limited', retryAfterSec: 12 },
    });
    const viaBody = fakeFetch(() => fakeResponse(429, { retryAfterSec: 30.2 }));
    expect(await httpProxyAdapter(URL_, viaBody).complete(req, caller)).toMatchObject({
      ok: false,
      error: { kind: 'rate_limited', retryAfterSec: 31 },
    });
    const none = fakeFetch(() => fakeResponse(429, 'garbage'));
    const r = await httpProxyAdapter(URL_, none).complete(req, caller);
    expect(r).toMatchObject({ ok: false, error: { kind: 'rate_limited' } });
    if (!r.ok) expect(r.error.retryAfterSec).toBeUndefined();
  });

  it('maps 402 to budget_exhausted', async () => {
    const r = await httpProxyAdapter(
      URL_,
      fakeFetch(() => fakeResponse(402, {})),
    ).complete(req, caller);
    expect(r).toMatchObject({ ok: false, error: { kind: 'budget_exhausted' } });
  });

  it.each([500, 502, 503, 400, 404])('maps HTTP %i to unavailable', async (status) => {
    const r = await httpProxyAdapter(
      URL_,
      fakeFetch(() => fakeResponse(status, { text: 'leak' })),
    ).complete(req, caller);
    expect(r).toMatchObject({ ok: false, error: { kind: 'unavailable' } });
    expect(JSON.stringify(r)).not.toContain('leak'); // response bodies are never echoed
  });

  it('maps a network error to unavailable', async () => {
    const f = fakeFetch(() => {
      throw new Error('ECONNRESET');
    });
    expect(await httpProxyAdapter(URL_, f).complete(req, caller)).toMatchObject({
      ok: false,
      error: { kind: 'unavailable' },
    });
  });

  it.each([
    ['a missing field', { text: 'x', mode: 'live' }],
    ['a negative cost', { ...goodBody, costUsd: -1 }],
    ['an unknown mode', { ...goodBody, mode: 'turbo' }],
    ['a non-object body', 'hello'],
    ['null', null],
    ['an unreadable body', undefined],
  ])('rejects a 200 response with %s', async (_label, body) => {
    const r = await httpProxyAdapter(
      URL_,
      fakeFetch(() => fakeResponse(200, body)),
    ).complete(req, caller);
    expect(r).toMatchObject({ ok: false, error: { kind: 'unavailable' } });
  });
});
