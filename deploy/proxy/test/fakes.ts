import type { Clock, FetchLike, FetchResponseLike } from 'leash/llm';
import type { StorageLike } from '../src/budgetDO';

export interface FakeClock extends Clock {
  advance(ms: number): void;
}

export function fakeClock(startMs = Date.parse('2026-12-01T12:00:00Z')): FakeClock {
  let t = startMs;
  return {
    now: () => t,
    advance(ms) {
      t += ms;
    },
  };
}

/** Map-backed Durable Object storage. Every call yields, so concurrent callers really interleave. */
export function fakeStorage(): StorageLike & {
  data: Map<string, unknown>;
  alarm: number | null;
} {
  const data = new Map<string, unknown>();
  const tick = (): Promise<void> => Promise.resolve();
  const self = {
    data,
    alarm: null as number | null,
    async get<T>(key: string): Promise<T | undefined> {
      await tick();
      await tick();
      return data.get(key) as T | undefined;
    },
    async put<T>(key: string, value: T): Promise<void> {
      await tick();
      await tick();
      data.set(key, structuredClone(value));
    },
    async delete(keys: string[]): Promise<number> {
      await tick();
      let n = 0;
      for (const k of keys) if (data.delete(k)) n++;
      return n;
    },
    async list<T>(options?: { startAfter?: string; limit?: number }): Promise<Map<string, T>> {
      await tick();
      const out = new Map<string, T>();
      for (const key of [...data.keys()].sort()) {
        if (options?.startAfter !== undefined && key <= options.startAfter) continue;
        if (options?.limit !== undefined && out.size >= options.limit) break;
        out.set(key, data.get(key) as T);
      }
      return out;
    },
    async getAlarm(): Promise<number | null> {
      await tick();
      return self.alarm;
    },
    async setAlarm(t: number): Promise<void> {
      await tick();
      self.alarm = t;
    },
  };
  return self;
}

export interface ProviderCall {
  url: string;
  headers: Record<string, string>;
  body: { model: string; max_tokens: number; messages: { role: string; content: string }[] };
}

export interface FakeProvider extends FetchLike {
  calls: ProviderCall[];
}

const res = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): FetchResponseLike => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (n) => headers[n.toLowerCase()] ?? null },
  json: () => Promise.resolve(body),
});

/** A provider that answers every call with `reply` text and fixed token usage (or an error status). */
export function fakeProvider(
  opts: { text?: string; status?: number; promptTokens?: number; completionTokens?: number } = {},
): FakeProvider {
  const calls: ProviderCall[] = [];
  const f = ((url, init) => {
    calls.push({
      url,
      headers: init.headers,
      body: JSON.parse(init.body) as ProviderCall['body'],
    });
    if (opts.status !== undefined && opts.status !== 200)
      return Promise.resolve(res(opts.status, {}));
    return Promise.resolve(
      res(200, {
        choices: [{ message: { content: opts.text ?? '{"summary":"ok","steps":[]}' } }],
        usage: {
          prompt_tokens: opts.promptTokens ?? 100,
          completion_tokens: opts.completionTokens ?? 20,
        },
      }),
    );
  }) as FakeProvider;
  f.calls = calls;
  return f;
}
