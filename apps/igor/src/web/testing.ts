import { vi } from 'vitest';
import type { FetchLike, FetchResponseLike } from 'leash/llm';
import type { HealthFetch } from './adapters';
import { createIgorStore, type IgorStore, type StoreDeps } from './store';

/** The scripted example phrases (fulfilment map) and what the verifier must say about each. */
export const CHIPS = {
  headline: 'Clear aisle H with two robots, keep off the racking walkway and the packing crossing',
  dock: 'Send robot 1 to dock door 3',
  lane: 'Send robot 6 along the racking walkway',
  battery: 'Send robot 5 to staging lane 6',
  packing: 'Send robot 3 to the packing station, avoid the conveyor heads',
  charge: 'Charge robot 4',
  charger2: 'Charge robot 5',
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
