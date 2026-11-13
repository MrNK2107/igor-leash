// Test doubles for leash/llm: a fake clock, a fake adapter and a fake fetch.
import type {
  Clock,
  FetchLike,
  FetchResponseLike,
  LlmAdapter,
  LlmError,
  LlmReply,
  LlmRequest,
  Timer,
} from '../../src/llm/index';
import type { Result } from '../../src/core/index';

export interface FakeClock extends Clock {
  set(ms: number): void;
  advance(ms: number): void;
}
export const T0 = Date.UTC(2026, 10, 13, 12, 0, 0);

export function fakeClock(start: number = T0): FakeClock {
  let t = start;
  return {
    now: () => t,
    set: (ms) => {
      t = ms;
    },
    advance: (ms) => {
      t += ms;
    },
  };
}

export const okReply = (text: string, costUsd = 0.001): Result<LlmReply, LlmError> => ({
  ok: true,
  value: { text, costUsd, mode: 'live' },
});
export const errReply = (
  kind: LlmError['kind'],
  retryAfterSec?: number,
): Result<LlmReply, LlmError> => ({
  ok: false,
  error:
    retryAfterSec === undefined
      ? { kind, message: `fake ${kind}` }
      : { kind, message: `fake ${kind}`, retryAfterSec },
});

export type Scripted =
  Result<LlmReply, LlmError> | ((req: LlmRequest) => Result<LlmReply, LlmError>);

/** Replies in order (the last one repeats). Records every call. */
export function fakeAdapter(
  replies: readonly Scripted[],
  name = 'fake',
): LlmAdapter & { calls: { req: LlmRequest; clientId: string }[] } {
  const calls: { req: LlmRequest; clientId: string }[] = [];
  return {
    name,
    calls,
    complete(req, caller) {
      calls.push({ req, clientId: caller.clientId });
      const r = replies[Math.min(calls.length - 1, replies.length - 1)];
      if (r === undefined) throw new Error('fakeAdapter needs at least one reply');
      return Promise.resolve(typeof r === 'function' ? r(req) : r);
    },
  };
}

export function fakeResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n) => headers[n.toLowerCase()] ?? null },
    json: () => (body === undefined ? Promise.reject(new Error('no body')) : Promise.resolve(body)),
  };
}

export interface FetchCall {
  url: string;
  init: Parameters<FetchLike>[1];
}
export function fakeFetch(
  respond: (call: FetchCall) => FetchResponseLike | Promise<FetchResponseLike>,
): FetchLike & { calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const f: FetchLike = (url, init) => {
    const call = { url, init };
    calls.push(call);
    try {
      return Promise.resolve(respond(call));
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  };
  return Object.assign(f, { calls });
}

/** Timer that only fires when the test says so. */
export function manualTimer(): Timer & { fireAll(): void; pending(): number } {
  let next = 1;
  const jobs = new Map<number, () => void>();
  return {
    setTimeout(fn) {
      const id = next++;
      jobs.set(id, fn);
      return id;
    },
    clearTimeout(h) {
      jobs.delete(h as number);
    },
    fireAll() {
      for (const [id, fn] of [...jobs]) {
        jobs.delete(id);
        fn();
      }
    },
    pending: () => jobs.size,
  };
}
