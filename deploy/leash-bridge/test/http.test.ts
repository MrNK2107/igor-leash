import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpServer, listenLocal, MAX_BODY_BYTES } from '../src/http';
import { Secret } from '../src/secret';
import { gateAnswers, harness, TEST_KEY } from './fakes';

const base = { map: 'fulfilment', scenario: 'night-pick', seed: 1 };
const CLEAR =
  'Clear aisle H with two robots, keep off the racking walkway and the packing crossing';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function serve() {
  const h = harness();
  gateAnswers(h, 'approved');
  const logs: string[] = [];
  const key = new Secret(TEST_KEY);
  const server = createHttpServer({ bridge: h.bridge, key, log: (l) => logs.push(key.scrub(l)) });
  const port = await listenLocal(server, 0);
  close = () => new Promise((resolve) => server.close(() => resolve()));
  expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
  const url = `http://127.0.0.1:${port}`;
  const responses: string[] = [];
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${url}${path}`, init);
    const text = await res.text();
    responses.push(text);
    return { res, text, json: JSON.parse(text) as Record<string, unknown> };
  };
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    call(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { h, logs, call, post, responses };
}

describe('HTTP API on 127.0.0.1', () => {
  it('serves /health, /state and a full approved plan without ever leaking the key', async () => {
    const s = await serve();
    expect((await s.call('/health')).json['ok']).toBe(true);
    const plan = await s.post('/plan', { ...base, phrase: CLEAR });
    expect(plan.res.status).toBe(200);
    expect(plan.json['status']).toBe('approved');
    const rejected = await s.post('/plan', { ...base, phrase: 'Send robot 1 to dock door 3' });
    expect(rejected.json['status']).toBe('refused'); // busy: the first plan is still pending
    expect((await s.post('/estop', { reason: 'test stop' })).res.status).toBe(200);
    expect((await s.post('/reset', { target: 'fleet', reason: 'aisle clear' })).res.status).toBe(
      202,
    );
    expect((await s.call('/state')).json['busy']).toBe(true);
    const everything = [...s.responses, ...s.logs, ...s.h.logs].join('\n');
    expect(everything).not.toContain(TEST_KEY);
    // The published messages carry signatures and MACs, never the key.
    expect(JSON.stringify(s.h.ros.published)).not.toContain(TEST_KEY);
  });

  it('rejects bodies over 32 KB with 413 and non-JSON with 400/415', async () => {
    const s = await serve();
    const big = await s.post(
      '/plan',
      JSON.stringify({ ...base, phrase: 'x'.repeat(MAX_BODY_BYTES) }),
    );
    expect(big.res.status).toBe(413);
    expect((await s.post('/plan', '{not json')).res.status).toBe(400);
    const plain = await s.call('/plan', { method: 'POST', body: 'hello' });
    expect(plain.res.status).toBe(415);
  });

  it('POST /reset without a reason is a 400', async () => {
    const s = await serve();
    const r = await s.post('/reset', { target: 'fleet' });
    expect(r.res.status).toBe(400);
    expect(String(r.json['reason'])).toMatch(/reason/);
  });

  it('allows only the local console origins (CORS)', async () => {
    const s = await serve();
    const ok = await s.call('/health', { headers: { origin: 'http://localhost:5173' } });
    expect(ok.res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    const bad = await s.call('/health', { headers: { origin: 'https://evil.example' } });
    expect(bad.res.status).toBe(403);
    expect(bad.res.headers.get('access-control-allow-origin')).toBeNull();
    expect((await s.call('/nope')).res.status).toBe(404);
  });
});
