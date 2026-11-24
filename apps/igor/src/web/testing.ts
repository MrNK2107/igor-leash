import { vi } from 'vitest';
import type { FetchLike, FetchResponseLike } from 'leash/llm';
import type { HealthFetch } from './adapters';
import { createIgorStore, type IgorStore, type StoreDeps } from './store';

/** The scripted example phrases and what the verifier must say about each. */
export const CHIPS = {
  headline: 'send two robots to clear aisle 4, keep everyone out of the loading dock',
  dock: 'send robot 2 through the loading dock to the charger',
  lane: 'send robot 3 across the forklift lane',
  battery: 'send robot 1 to the far corner on low battery',
  packing: 'send robot 2 to the packing station, avoid the loading dock',
  charge: 'charge robot 1',
  charger2: 'send robot 4 to charger 2, stay out of the forklift lane',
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

export function newStore(deps: StoreDeps = {}): IgorStore {
  return createIgorStore(deps);
}
