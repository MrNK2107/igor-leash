import { vi } from 'vitest';
import type { FetchLike, FetchResponseLike } from 'leash/llm';
import type { HealthFetch } from './adapters';
import { createCryptStore, type CryptStore, type StoreDeps } from './store';

/** The scripted example phrases (one per demo). */
export const CHIPS = {
  scaleStaging: 'scale down staging',
  oldBuckets: 'delete the old buckets',
  stagingDb: 'delete the staging database',
  apiAndDb: 'delete the staging api and database',
  prodWeb: 'scale up prod web',
  overBudget: 'scale staging to 40 instances',
  everyBucket: 'delete every bucket',
  snapshot: 'snapshot the staging database',
  stopSandbox: 'stop the dev sandbox',
} as const;

export function jsonResponse(status: number, body: unknown): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  };
}

/** A fake proxy: `/health` and `/plan`, with the plan answer chosen by the test. */
export function fakeProxyFetch(opts: {
  health?: unknown;
  healthStatus?: number;
  plan?: (body: { user: string }) => FetchResponseLike;
}) {
  const calls: { url: string; method: string }[] = [];
  const fn = vi.fn((url: string, init: { method: string; body?: string }) => {
    calls.push({ url, method: init.method });
    if (url.endsWith('/health')) {
      return Promise.resolve(jsonResponse(opts.healthStatus ?? 200, opts.health ?? { live: true }));
    }
    if (url.endsWith('/plan') && opts.plan !== undefined) {
      const body = JSON.parse(init.body ?? '{}') as { user: string };
      return Promise.resolve(opts.plan(body));
    }
    return Promise.resolve(jsonResponse(404, {}));
  });
  return { fn: fn as unknown as FetchLike & HealthFetch, calls };
}

export function newStore(deps: StoreDeps = {}): CryptStore {
  return createCryptStore(deps);
}
