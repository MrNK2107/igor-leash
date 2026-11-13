import { describe, expect, it } from 'vitest';
import { fakeAdapter, fakeClock, okReply, errReply } from '../../test/fixtures/llmFakes';
import {
  createBudgetGuard,
  memoryStore,
  withBudget,
  worstCaseUsd,
  type BudgetConfig,
  type BudgetStore,
  type Pricing,
} from './budget';

const cfg: BudgetConfig = {
  model: 'tiny',
  dailyCapUsd: 0.01,
  totalCapUsd: 0.025,
  perIp: { perMinute: 3, perDay: 5 },
  maxInputChars: 280,
  maxOutputTokens: 512,
};

function setup(over: Partial<BudgetConfig> = {}) {
  const clock = fakeClock();
  const store = memoryStore(clock);
  const guard = createBudgetGuard({ ...cfg, ...over }, store, clock);
  return { clock, store, guard };
}

describe('budget guard: per-client limits', () => {
  it('limits requests per minute, with a retry hint, then recovers next minute', async () => {
    const { guard, clock } = setup();
    for (let i = 0; i < 3; i++) expect((await guard.admit('c1', 0.0001)).ok).toBe(true);
    const r = await guard.admit('c1', 0.0001);
    expect(r).toMatchObject({ ok: false, error: { kind: 'rate_limited' } });
    if (!r.ok) {
      expect(r.error.retryAfterSec).toBeGreaterThan(0);
      expect(r.error.retryAfterSec).toBeLessThanOrEqual(60);
    }
    expect((await guard.admit('c2', 0.0001)).ok).toBe(true); // other clients unaffected
    clock.advance(60_000);
    expect((await guard.admit('c1', 0.0001)).ok).toBe(true);
  });

  it('limits requests per UTC day, with a retry hint up to midnight', async () => {
    const { guard, clock } = setup();
    for (let i = 0; i < 5; i++) {
      expect((await guard.admit('c1', 0.0001)).ok).toBe(true);
      clock.advance(61_000);
    }
    const r = await guard.admit('c1', 0.0001);
    expect(r).toMatchObject({ ok: false, error: { kind: 'rate_limited' } });
    if (!r.ok) expect(r.error.retryAfterSec).toBeGreaterThan(60);
    clock.set(Date.UTC(2026, 10, 14, 0, 0, 1));
    expect((await guard.admit('c1', 0.0001)).ok).toBe(true);
  });

  it('does not count refused requests against the limits', async () => {
    const { guard, clock } = setup();
    for (let i = 0; i < 20; i++) await guard.admit('c1', 0.0001); // 3 admitted, 17 refused
    clock.advance(60_000);
    for (let i = 0; i < 2; i++) expect((await guard.admit('c1', 0.0001)).ok).toBe(true); // 5/day used
    expect(await guard.admit('c1', 0.0001)).toMatchObject({ ok: false });
  });
});

describe('budget guard: spend caps', () => {
  it('refuses with budget_exhausted when the daily cap would be exceeded', async () => {
    const { guard } = setup();
    expect((await guard.admit('a', 0.006)).ok).toBe(true);
    const r = await guard.admit('b', 0.006);
    expect(r).toMatchObject({ ok: false, error: { kind: 'budget_exhausted' } });
    if (!r.ok) expect(r.error.retryAfterSec).toBeGreaterThan(0); // tomorrow it resets
    expect((await guard.admit('b', 0.004)).ok).toBe(true); // exactly the cap is allowed
  });

  it('the daily cap resets on the next UTC day but the total cap does not', async () => {
    const { guard, clock } = setup();
    expect((await guard.admit('a', 0.01)).ok).toBe(true);
    expect(await guard.admit('b', 0.001)).toMatchObject({ ok: false });
    clock.set(Date.UTC(2026, 10, 14, 1, 0, 0));
    expect((await guard.admit('b', 0.01)).ok).toBe(true); // 0.02 total
    clock.set(Date.UTC(2026, 10, 15, 1, 0, 0));
    const r = await guard.admit('c', 0.006); // would make 0.026 > 0.025
    expect(r).toMatchObject({ ok: false, error: { kind: 'budget_exhausted' } });
    if (!r.ok) expect(r.error.retryAfterSec).toBeUndefined(); // waiting will not help
    expect((await guard.admit('c', 0.005)).ok).toBe(true);
  });

  it('a refused request leaves no reservation behind', async () => {
    const { guard, store } = setup();
    await guard.admit('a', 0.02);
    const snap = store.snapshot();
    expect(Object.values(snap).filter((v) => v !== 0 && v > 10_000)).toEqual([]);
    expect((await guard.admit('a', 0.01)).ok).toBe(true);
  });

  it('settle releases the unused part of the reservation', async () => {
    const { guard } = setup();
    const t = await guard.admit('a', 0.01);
    if (!t.ok) throw new Error('expected admit');
    expect(await guard.admit('b', 0.001)).toMatchObject({ ok: false });
    await guard.settle(t.value, 0.002);
    expect((await guard.admit('b', 0.008)).ok).toBe(true);
    expect(await guard.admit('b', 0.001)).toMatchObject({ ok: false });
  });

  it('settle records an actual cost above the reservation (it was really spent)', async () => {
    const { guard, store } = setup();
    const t = await guard.admit('a', 0.001);
    if (!t.ok) throw new Error('expected admit');
    await guard.settle(t.value, 0.003);
    expect(store.snapshot()[`day:2026-11-13:usd`]).toBe(3000);
    expect(store.snapshot()['total:usd']).toBe(3000);
  });

  it('settling twice counts once', async () => {
    const { guard, store } = setup();
    const t = await guard.admit('a', 0.005);
    if (!t.ok) throw new Error('expected admit');
    await guard.settle(t.value, 0.001);
    await guard.settle(t.value, 0);
    await guard.settle(t.value, 0.005);
    expect(store.snapshot()['total:usd']).toBe(1000);
  });

  it('settle after midnight still corrects the day the reservation was made on', async () => {
    const { guard, clock, store } = setup();
    clock.set(Date.UTC(2026, 10, 13, 23, 59, 30));
    const t = await guard.admit('a', 0.01);
    if (!t.ok) throw new Error('expected admit');
    clock.advance(60_000);
    await guard.settle(t.value, 0.001);
    const snap = store.snapshot();
    expect(snap['day:2026-11-13:usd']).toBe(1000);
    expect(snap['day:2026-11-14:usd']).toBeUndefined();
  });

  it('ignores a settle that comes too late (counters may have expired); the reservation stays', async () => {
    const { guard, clock, store } = setup();
    const t = await guard.admit('a', 0.005);
    if (!t.ok) throw new Error('expected admit');
    clock.advance(2 * 86_400_000);
    await guard.settle(t.value, 0);
    expect(store.snapshot()['total:usd']).toBe(5000);
  });

  it('an unusable actual cost is recorded as the full reservation', async () => {
    const { guard, store } = setup();
    const t = await guard.admit('a', 0.005);
    if (!t.ok) throw new Error('expected admit');
    await guard.settle(t.value, Number.NaN);
    expect(store.snapshot()['total:usd']).toBe(5000);
  });
});

describe('budget guard: failing closed', () => {
  it('refuses on bad config, empty client id, bad cost estimates', async () => {
    const bad = setup({ dailyCapUsd: Number.NaN });
    expect(await bad.guard.admit('a', 0.001)).toMatchObject({
      ok: false,
      error: { kind: 'unavailable' },
    });
    const { guard } = setup();
    expect(await guard.admit('', 0.001)).toMatchObject({ ok: false });
    expect(await guard.admit('a', -1)).toMatchObject({ ok: false });
    expect(await guard.admit('a', Number.POSITIVE_INFINITY)).toMatchObject({ ok: false });
  });

  it('refuses (and does not throw) when the store fails', async () => {
    const clock = fakeClock();
    const broken: BudgetStore = { add: () => Promise.reject(new Error('store down')) };
    const guard = createBudgetGuard(cfg, broken, clock);
    expect(await guard.admit('a', 0.001)).toMatchObject({
      ok: false,
      error: { kind: 'unavailable' },
    });
    await expect(
      guard.settle({ id: 't1', day: '2026-11-13', reservedMicro: 10 }, 0),
    ).resolves.toBeUndefined();
  });

  it('undoes a partial reservation if the store fails half way', async () => {
    const clock = fakeClock();
    const inner = memoryStore(clock);
    let calls = 0;
    const flaky: BudgetStore = {
      add: (k, by, ttl) =>
        ++calls === 3 ? Promise.reject(new Error('blip')) : inner.add(k, by, ttl),
    };
    const guard = createBudgetGuard(cfg, flaky, clock);
    expect(await guard.admit('a', 0.005)).toMatchObject({ ok: false });
    expect(Object.values(inner.snapshot()).every((v) => v === 0)).toBe(true);
  });
});

const pricing: Pricing = { inputUsdPerMTok: 1, outputUsdPerMTok: 4 };

describe('withBudget', () => {
  it('records the reported cost and blocks calls once the cap is reached', async () => {
    const clock = fakeClock();
    const store = memoryStore(clock);
    const guard = createBudgetGuard({ ...cfg, dailyCapUsd: 0.005, totalCapUsd: 1 }, store, clock);
    const inner = fakeAdapter([okReply('{}', 0.002)]);
    const a = withBudget(inner, guard, pricing);
    const req = { system: 's'.repeat(300), user: 'hello', maxOutputTokens: 512 };
    // worst case: ~102 input tokens * $1/M + 512 * $4/M = ~$0.0022
    expect(worstCaseUsd(pricing, 305, 512)).toBeCloseTo(0.00215, 5);
    expect((await a.complete(req, { clientId: 'x' })).ok).toBe(true);
    expect(store.snapshot()['day:2026-11-13:usd']).toBe(2000);
    expect((await a.complete(req, { clientId: 'x' })).ok).toBe(true);
    const blocked = await a.complete(req, { clientId: 'x' });
    expect(blocked).toMatchObject({ ok: false, error: { kind: 'budget_exhausted' } });
    expect(inner.calls).toHaveLength(2); // the third never reached the provider
    expect(a.name).toContain('fake');
  });

  it('clamps maxOutputTokens to the configured limit', async () => {
    const { guard } = setup({ maxOutputTokens: 100 });
    const inner = fakeAdapter([okReply('{}', 0)]);
    await withBudget(inner, guard, pricing).complete(
      { system: 's', user: 'u', maxOutputTokens: 5000 },
      { clientId: 'x' },
    );
    expect(inner.calls[0]!.req.maxOutputTokens).toBe(100);
  });

  it('keeps the reservation when the provider fails in a way that may have billed', async () => {
    const { guard, store } = setup();
    const inner = fakeAdapter([errReply('unavailable')]);
    await withBudget(inner, guard, pricing).complete(
      { system: 's', user: 'u', maxOutputTokens: 100 },
      { clientId: 'x' },
    );
    expect(store.snapshot()['total:usd']).toBeGreaterThan(0);
  });

  it('releases the reservation when the provider itself refused (rate limit)', async () => {
    const { guard, store } = setup();
    const inner = fakeAdapter([errReply('rate_limited', 5)]);
    const r = await withBudget(inner, guard, pricing).complete(
      { system: 's', user: 'u', maxOutputTokens: 100 },
      { clientId: 'x' },
    );
    expect(r).toMatchObject({ ok: false, error: { kind: 'rate_limited' } });
    expect(store.snapshot()['total:usd']).toBe(0);
  });

  it('turns a throwing provider into an unavailable error and keeps the reservation', async () => {
    const { guard, store } = setup();
    const inner = {
      name: 'boom',
      complete: () => {
        throw new Error('kaboom');
      },
    };
    const r = await withBudget(inner, guard, pricing).complete(
      { system: 's', user: 'u', maxOutputTokens: 100 },
      { clientId: 'x' },
    );
    expect(r).toMatchObject({ ok: false, error: { kind: 'unavailable' } });
    expect(store.snapshot()['total:usd']).toBeGreaterThan(0);
  });
});
