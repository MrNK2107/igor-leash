import type { LlmAdapter, Timer } from 'leash/llm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIgorScriptedAdapter } from './adapters';
import { runCommand } from './pipeline';
import { loadWorld } from './startWorld';
import { CHIPS } from './testing';

const initialWorld = (seed: number) =>
  loadWorld({ mapId: 'fulfilment', scenarioId: 'night-pick', seed }).state;

const timer: Timer = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

function countingScripted() {
  const inner = createIgorScriptedAdapter();
  const calls = { n: 0 };
  const adapter: LlmAdapter = {
    name: inner.name,
    complete(req, caller) {
      calls.n++;
      return inner.complete(req, caller);
    },
  };
  return { adapter, calls };
}

const hangs: LlmAdapter = { name: 'hang', complete: () => new Promise(() => undefined) };
const throws: LlmAdapter = {
  name: 'throws',
  complete: () => Promise.reject(new Error('socket closed')),
};

describe('live fallback reasons', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const TIMEOUT = 'Live AI did not answer in time, so demo mode answered instead.';
  const UNREACHABLE = 'Live AI could not be reached, so demo mode answered instead.';

  it('names the timeout when scripted can answer', async () => {
    const { adapter } = countingScripted();
    const p = runCommand(
      { scripted: adapter, live: hangs, timer },
      initialWorld(1),
      CHIPS.charge,
      true,
    );
    await vi.advanceTimersByTimeAsync(6000);
    const out = await p;
    expect(out.kind).not.toBe('no-plan');
    expect(out.meta).toEqual({ mode: 'scripted', reason: TIMEOUT });
  });

  it('names the timeout, and asks scripted once, when scripted cannot answer either', async () => {
    const { adapter, calls } = countingScripted();
    const p = runCommand(
      { scripted: adapter, live: hangs, timer },
      initialWorld(1),
      'do something the demo does not know',
      true,
    );
    await vi.advanceTimersByTimeAsync(6000);
    const out = await p;
    expect(out.kind).toBe('no-plan');
    expect(out.meta).toEqual({ mode: 'scripted', reason: TIMEOUT });
    // planFromText makes one repair try through the fallback adapter, so at most 2 calls,
    // and no extra direct call afterwards.
    expect(calls.n).toBeLessThanOrEqual(2);
  });

  it('names the failure when the live adapter throws', async () => {
    const { adapter, calls } = countingScripted();
    const out = await runCommand(
      { scripted: adapter, live: throws, timer },
      initialWorld(1),
      'do something the demo does not know',
      true,
    );
    expect(out.kind).toBe('no-plan');
    expect(out.meta).toEqual({ mode: 'scripted', reason: UNREACHABLE });
    expect(calls.n).toBeLessThanOrEqual(2);
  });

  it('names the failure when the live adapter throws and scripted answers', async () => {
    const { adapter } = countingScripted();
    const out = await runCommand(
      { scripted: adapter, live: throws, timer },
      initialWorld(1),
      CHIPS.charge,
      true,
    );
    expect(out.kind).not.toBe('no-plan');
    expect(out.meta).toEqual({ mode: 'scripted', reason: UNREACHABLE });
  });
});
