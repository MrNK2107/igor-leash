// Budget counters on Durable Object storage. One global instance (`idFromName('global')`)
// holds every counter, so the spend caps are atomic across all Worker isolates.
// Nothing here logs: keys are opaque (hashed client ids) and values are plain numbers.
import type { BudgetStore, Clock } from 'leash/llm';
import { z } from 'zod';

/**
 * The subset of the Durable Object storage API used here. The real `DurableObjectStorage`
 * satisfies it; tests use a Map-backed fake.
 */
export interface StorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(keys: string[]): Promise<number>;
  list<T>(options?: { startAfter?: string; limit?: number }): Promise<Map<string, T>>;
  getAlarm(): Promise<number | null>;
  setAlarm(scheduledTime: number): Promise<void>;
}

/** Stored per key: current value and the absolute expiry time in ms (0 = never expires). */
const entrySchema = z.object({ v: z.number().finite(), exp: z.number().finite().min(0) });
type Entry = z.infer<typeof entrySchema>;

const SWEEP_INTERVAL_MS = 10 * 60_000;
const SWEEP_PAGE = 128;

function isLive(e: Entry | undefined, now: number): e is Entry {
  return e !== undefined && (e.exp === 0 || e.exp > now);
}

function readEntry(raw: unknown): Entry | undefined {
  const parsed = entrySchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export interface StorageBudgetStore extends BudgetStore {
  /** Deletes expired keys. Runs from the Durable Object alarm. Returns true if any key can still expire. */
  sweep(): Promise<boolean>;
}

/**
 * `BudgetStore` over Durable Object storage. Every `add` runs through one in-memory queue,
 * so the read-modify-write of two concurrent calls can never interleave, whatever the
 * storage implementation does between awaits. A new key gets its expiry when it is created;
 * later adds do not extend it (same rule as `memoryStore`).
 */
export function createStorageBudgetStore(storage: StorageLike, clock: Clock): StorageBudgetStore {
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = tail.then(job);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const ensureSweepScheduled = async (): Promise<void> => {
    if ((await storage.getAlarm()) === null) {
      await storage.setAlarm(clock.now() + SWEEP_INTERVAL_MS);
    }
  };

  return {
    add(key, by, ttlSec) {
      return enqueue(async () => {
        const now = clock.now();
        const current = readEntry(await storage.get<unknown>(key));
        const live = isLive(current, now) ? current : undefined;
        if (by === 0) return live?.v ?? 0; // a read never writes
        const value = (live?.v ?? 0) + by;
        if (live !== undefined && value === 0) {
          // Rolled back to nothing (a refused request's per-IP counters): the key is
          // indistinguishable from an absent one, so drop it instead of keeping a row.
          await storage.delete([key]);
          return 0;
        }
        const entry: Entry = {
          v: value,
          exp: live !== undefined ? live.exp : ttlSec > 0 ? now + ttlSec * 1000 : 0,
        };
        await storage.put(key, entry);
        if (live === undefined && entry.exp !== 0) await ensureSweepScheduled();
        return entry.v;
      });
    },

    async sweep() {
      // One queue job per page, so adds interleave between pages instead of waiting for a full scan.
      let startAfter: string | undefined;
      let canStillExpire = false;
      for (;;) {
        const after = startAfter;
        const page = await enqueue(async () => {
          const now = clock.now();
          const listed = await storage.list<unknown>(
            after === undefined ? { limit: SWEEP_PAGE } : { limit: SWEEP_PAGE, startAfter: after },
          );
          const expired: string[] = [];
          let expiring = false;
          let last: string | undefined;
          for (const [key, raw] of listed) {
            last = key;
            const entry = readEntry(raw);
            if (entry !== undefined && isLive(entry, now)) {
              expiring ||= entry.exp !== 0;
              continue;
            }
            // Re-read right before deleting: the listing may be older than the last add.
            const fresh = readEntry(await storage.get<unknown>(key));
            if (fresh === undefined || !isLive(fresh, clock.now())) expired.push(key);
            else expiring ||= fresh.exp !== 0;
          }
          if (expired.length > 0) await storage.delete(expired);
          return { size: listed.size, last, expiring };
        });
        canStillExpire ||= page.expiring;
        if (page.size < SWEEP_PAGE || page.last === undefined) break;
        startAfter = page.last;
      }
      return canStillExpire;
    },
  };
}

const addRequestSchema = z.object({
  key: z.string().min(1).max(256),
  by: z.number().finite(),
  ttlSec: z.number().finite().min(0),
});

/** Request body limit for the Durable Object's own endpoint (it is only reachable via the binding). */
const MAX_BODY_CHARS = 2048;

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/**
 * The Durable Object class. A plain class (no `extends DurableObject`), so it also loads in
 * Node tests. `POST /add` with `{key, by, ttlSec}` answers `{value}`.
 */
export class BudgetDO {
  private readonly store: StorageBudgetStore;
  private readonly storage: StorageLike;
  private readonly clock: Clock;

  constructor(
    state: { storage: StorageLike },
    _env?: unknown,
    clock: Clock = { now: () => Date.now() },
  ) {
    this.storage = state.storage;
    this.clock = clock;
    this.store = createStorageBudgetStore(state.storage, clock);
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/add') {
      return json(404, { error: 'not found' });
    }
    let parsed;
    try {
      const text = await request.text();
      if (text.length > MAX_BODY_CHARS) return json(413, { error: 'too large' });
      parsed = addRequestSchema.safeParse(JSON.parse(text));
    } catch {
      return json(400, { error: 'bad request' });
    }
    if (!parsed.success) return json(400, { error: 'bad request' });
    const { key, by, ttlSec } = parsed.data;
    return json(200, { value: await this.store.add(key, by, ttlSec) });
  }

  /** Housekeeping: drop expired keys and, if more can expire, come back later. */
  async alarm(): Promise<void> {
    if (await this.store.sweep()) await this.storage.setAlarm(this.clock.now() + SWEEP_INTERVAL_MS);
  }
}

/** The part of a Durable Object stub this module needs. */
export interface Fetcher {
  fetch(
    url: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ): Promise<Response>;
}

const addReplySchema = z.object({ value: z.number().finite() });

/**
 * `BudgetStore` that talks to the Durable Object. Failures throw, which `createBudgetGuard`
 * turns into "not admitted" (fail closed).
 */
export function durableBudgetStore(stub: Fetcher): BudgetStore {
  return {
    async add(key, by, ttlSec) {
      const res = await stub.fetch('https://budget.internal/add', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key, by, ttlSec }),
      });
      if (!res.ok) throw new Error(`budget store answered HTTP ${res.status}`);
      return addReplySchema.parse(await res.json()).value;
    },
  };
}
