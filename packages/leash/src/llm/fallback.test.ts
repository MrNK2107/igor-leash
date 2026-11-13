import { describe, expect, it } from 'vitest';
import { counterCatalog } from '../../test/fixtures/counter';
import { errReply, fakeAdapter, manualTimer, okReply } from '../../test/fixtures/llmFakes';
import { withFallback } from './fallback';
import { planFromText } from './planFromText';
import { createScriptedAdapter } from './scripted';
import type { LlmAdapter, LlmError } from './types';

const plan = { summary: 'add five', steps: [{ verb: 'add', args: { amount: 5 } }] };
const scripted = createScriptedAdapter([{ phrases: ['add five'], plan }]);
const req = { system: 's', user: 'add five', maxOutputTokens: 100 };
const caller = { clientId: 'c' };

describe('withFallback', () => {
  it('passes a successful live reply through untouched', async () => {
    const live = fakeAdapter([okReply('{"live":true}', 0.002)]);
    const r = await withFallback(live, scripted).complete(req, caller);
    expect(r).toEqual({ ok: true, value: { text: '{"live":true}', costUsd: 0.002, mode: 'live' } });
  });

  it.each<LlmError['kind']>(['rate_limited', 'budget_exhausted', 'unavailable', 'bad_output'])(
    'answers from the scripted adapter, with a reason, on %s',
    async (kind) => {
      const r = await withFallback(fakeAdapter([errReply(kind, 10)]), scripted).complete(
        req,
        caller,
      );
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.value.mode).toBe('scripted');
        expect(r.value.text).toBe(JSON.stringify(plan));
        expect(r.value.reason).toMatch(/Live AI/);
        expect(r.value.reason).toMatch(/demo mode/i);
      }
    },
  );

  it('the four degradation reasons are distinct', async () => {
    const kinds: LlmError['kind'][] = [
      'rate_limited',
      'budget_exhausted',
      'unavailable',
      'bad_output',
    ];
    const reasons = await Promise.all(
      kinds.map(async (k) => {
        const r = await withFallback(fakeAdapter([errReply(k)]), scripted).complete(req, caller);
        return r.ok ? r.value.reason : undefined;
      }),
    );
    expect(new Set(reasons).size).toBe(4);
  });

  it('degrades on a timeout from the injected timer', async () => {
    const timer = manualTimer();
    const hang: LlmAdapter = { name: 'hang', complete: () => new Promise(() => undefined) };
    const pending = withFallback(hang, scripted, { timer, timeoutMs: 6000 }).complete(req, caller);
    expect(timer.pending()).toBe(1);
    timer.fireAll();
    const r = await pending;
    expect(r.ok && r.value.mode).toBe('scripted');
    expect(r.ok && r.value.reason).toMatch(/unavailable/);
  });

  it('cancels the timer when the primary answers in time', async () => {
    const timer = manualTimer();
    const r = await withFallback(fakeAdapter([okReply('{}')]), scripted, { timer }).complete(
      req,
      caller,
    );
    expect(r.ok && r.value.mode).toBe('live');
    expect(timer.pending()).toBe(0);
  });

  it('degrades when the primary throws, synchronously or not', async () => {
    const sync: LlmAdapter = {
      name: 'sync',
      complete: () => {
        throw new Error('boom');
      },
    };
    const async_: LlmAdapter = { name: 'async', complete: () => Promise.reject(new Error('boom')) };
    for (const primary of [sync, async_]) {
      const r = await withFallback(primary, scripted).complete(req, caller);
      expect(r.ok && r.value.mode).toBe('scripted');
    }
  });

  it('returns the scripted error when even the scripted adapter has no answer', async () => {
    const r = await withFallback(fakeAdapter([errReply('unavailable')]), scripted).complete(
      { ...req, user: 'something else' },
      caller,
    );
    expect(r).toMatchObject({ ok: false, error: { kind: 'bad_output' } });
  });

  it('scripted-covered text never produces an error, whatever the primary does', async () => {
    const primaries: LlmAdapter[] = [
      fakeAdapter([errReply('rate_limited', 5)]),
      fakeAdapter([errReply('budget_exhausted')]),
      fakeAdapter([errReply('unavailable')]),
      fakeAdapter([errReply('bad_output')]),
      { name: 'throws', complete: () => Promise.reject(new Error('x')) },
    ];
    for (const primary of primaries) {
      const out = await planFromText(
        withFallback(primary, createScriptedAdapter([{ phrases: ['add five'], plan }])),
        'add five',
        counterCatalog,
      );
      expect(out).toEqual({ ok: true, value: plan });
    }
  });
});
