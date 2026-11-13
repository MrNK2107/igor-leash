import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fakeClock, T0 } from '../../test/fixtures/llmFakes';
import { createBudgetGuard, memoryStore, toMicro, type BudgetConfig, type Ticket } from './budget';

const cfg: BudgetConfig = {
  model: 'tiny',
  dailyCapUsd: 0.01,
  totalCapUsd: 0.03,
  perIp: { perMinute: 3, perDay: 6 },
  maxInputChars: 280,
  maxOutputTokens: 512,
};
const DAILY = 10_000; // micro-dollars
const TOTAL = 30_000;
const MS_DAY = 86_400_000;

type Op =
  | { t: 'admit'; client: number; worstMicro: number; adv: number }
  | { t: 'settle'; pick: number; frac: number };

const arbOps = (maxFrac: number): fc.Arbitrary<Op[]> =>
  fc.array(
    fc.oneof(
      {
        weight: 3,
        arbitrary: fc.record({
          t: fc.constant('admit' as const),
          client: fc.nat(1),
          worstMicro: fc.integer({ min: 500, max: 6000 }),
          adv: fc.constantFrom(0, 0, 0, 1000, 20_000, 61_000, 3_600_000, MS_DAY),
        }),
      },
      {
        weight: 1,
        arbitrary: fc.record({
          t: fc.constant('settle' as const),
          pick: fc.nat(100),
          frac: fc.double({ min: 0, max: maxFrac, noNaN: true }),
        }),
      },
    ),
    { minLength: 1, maxLength: 60 },
  );

/** What a naive observer would have recorded, kept without looking at the guard's internals. */
interface Entry {
  ticket: Ticket;
  client: string;
  day: number;
  minute: number;
  reserved: number;
  actual?: number;
}

const tally = { admitted: 0, rateLimited: 0, budget: 0, settled: 0 };

async function run(ops: readonly Op[], capsMustHold: boolean): Promise<void> {
  const clock = fakeClock();
  const store = memoryStore(clock);
  const guard = createBudgetGuard(cfg, store, clock);
  const entries: Entry[] = [];

  const spent = (e: Entry) => e.actual ?? e.reserved;
  const sumWhere = (f: (e: Entry) => boolean) =>
    entries.filter(f).reduce((s, e) => s + spent(e), 0);

  for (const op of ops) {
    if (op.t === 'admit') {
      clock.advance(op.adv);
      const client = `c${op.client}`;
      const now = clock.now();
      const day = Math.floor(now / MS_DAY);
      const minute = Math.floor(now / 60_000);
      const same = entries.filter((e) => e.client === client);
      const wouldBeOk =
        same.filter((e) => e.minute === minute).length < cfg.perIp.perMinute &&
        same.filter((e) => e.day === day).length < cfg.perIp.perDay &&
        sumWhere((e) => e.day === day) + op.worstMicro <= DAILY &&
        sumWhere(() => true) + op.worstMicro <= TOTAL;

      const r = await guard.admit(client, op.worstMicro / 1e6);
      // Exactness: never admits beyond a limit, and never refuses when there is room.
      expect(r.ok, `admit ${JSON.stringify(op)} at ${now}`).toBe(wouldBeOk);
      if (r.ok) {
        tally.admitted++;
        entries.push({ ticket: r.value, client, day, minute, reserved: op.worstMicro });
      } else if (r.error.kind === 'rate_limited') {
        tally.rateLimited++;
        expect(r.error.retryAfterSec).toBeGreaterThan(0);
      } else {
        expect(r.error.kind).toBe('budget_exhausted');
        tally.budget++;
      }
    } else {
      // Tickets are settled within a day or so; older ones are ignored by design (budget.test.ts).
      const today = Math.floor(clock.now() / MS_DAY);
      const settleable = entries.filter((x) => x.day >= today - 1);
      const e = settleable[op.pick % Math.max(settleable.length, 1)];
      if (e !== undefined) {
        const actual = Math.floor(e.reserved * op.frac);
        await guard.settle(e.ticket, actual / 1e6);
        tally.settled++;
        if (e.actual === undefined) e.actual = actual; // the first settle wins
      }
    }

    // Recorded state matches what really happened, so settle never lowers spend below actual.
    const snap = store.snapshot();
    const days = new Set(entries.map((e) => e.day));
    const today = Math.floor(clock.now() / MS_DAY);
    for (const d of days) {
      if (d < today - 2) continue; // that day's counter has expired by design (TTL 3 days)
      const key = `day:${new Date(d * MS_DAY).toISOString().slice(0, 10)}:usd`;
      const expected = sumWhere((e) => e.day === d);
      expect(snap[key] ?? 0, key).toBe(expected);
      if (capsMustHold) expect(expected).toBeLessThanOrEqual(DAILY);
    }
    expect(snap['total:usd'] ?? 0).toBe(sumWhere(() => true));
    if (capsMustHold) expect(sumWhere(() => true)).toBeLessThanOrEqual(TOTAL);
    // Per-client counts stay within the limits.
    for (const [key, n] of Object.entries(snap)) {
      if (/^ip:.*:min:/.test(key)) expect(n).toBeLessThanOrEqual(cfg.perIp.perMinute);
      if (/^ip:.*:day:/.test(key)) expect(n).toBeLessThanOrEqual(cfg.perIp.perDay);
    }
  }
  expect(new Set(entries.map((e) => e.ticket.id)).size).toBe(entries.length);
}

describe('budget guard properties', () => {
  it('never admits beyond daily, total or per-client limits, for any request sequence', async () => {
    await fc.assert(
      fc.asyncProperty(arbOps(1), (ops) => run(ops, true)),
      { numRuns: 400, seed: 20261113 },
    );
  });

  it('settle keeps recorded spend equal to real spend, even when actual cost exceeds the reservation', async () => {
    await fc.assert(
      fc.asyncProperty(arbOps(3), (ops) => run(ops, false)),
      { numRuns: 400, seed: 20261114 },
    );
  });

  it('the generators exercised every outcome (non-vacuity)', () => {
    expect(tally.admitted).toBeGreaterThan(200);
    expect(tally.rateLimited).toBeGreaterThan(50);
    expect(tally.budget).toBeGreaterThan(50);
    expect(tally.settled).toBeGreaterThan(100);
  });

  it('toMicro is exact for whole micro-dollar amounts', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 50_000_000 }), (m) => {
        expect(toMicro(m / 1e6)).toBe(m);
      }),
      { numRuns: 1000 },
    );
  });

  it('the fake clock starts where the tests expect it', () => {
    expect(fakeClock().now()).toBe(T0);
  });
});
