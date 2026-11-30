import type { BudgetStore } from 'leash/llm';
import { describe, expect, it } from 'vitest';
import type { FakeClock } from './fakes';
import { fakeClock } from './fakes';

/**
 * The behaviour every `BudgetStore` must have, whatever sits underneath. Run against the
 * skeleton's in-memory store and against the Durable Object store.
 */
export function runBudgetStoreContract(
  name: string,
  make: (clock: FakeClock) => BudgetStore,
): void {
  describe(`BudgetStore contract: ${name}`, () => {
    it('adds and returns the new total, starting from zero', async () => {
      const s = make(fakeClock());
      expect(await s.add('a', 2, 0)).toBe(2);
      expect(await s.add('a', 3, 0)).toBe(5);
      expect(await s.add('a', -4, 0)).toBe(1);
    });

    it('keeps keys independent', async () => {
      const s = make(fakeClock());
      await s.add('a', 5, 0);
      expect(await s.add('b', 1, 0)).toBe(1);
      expect(await s.add('a', 0, 0)).toBe(5);
    });

    it('add of zero reads the current value', async () => {
      const s = make(fakeClock());
      expect(await s.add('a', 0, 60)).toBe(0);
      await s.add('a', 7, 60);
      expect(await s.add('a', 0, 60)).toBe(7);
    });

    it('expires a key after its ttl and starts again from zero', async () => {
      const clock = fakeClock();
      const s = make(clock);
      await s.add('a', 5, 60);
      clock.advance(59_000);
      expect(await s.add('a', 1, 60)).toBe(6);
      clock.advance(2_000);
      expect(await s.add('a', 1, 60)).toBe(1);
    });

    it('does not extend the ttl on later adds', async () => {
      const clock = fakeClock();
      const s = make(clock);
      await s.add('a', 1, 60);
      clock.advance(40_000);
      await s.add('a', 1, 60);
      clock.advance(25_000); // 65 s after creation
      expect(await s.add('a', 1, 60)).toBe(1);
    });

    it('never expires a key with ttl 0', async () => {
      const clock = fakeClock();
      const s = make(clock);
      await s.add('a', 5, 0);
      clock.advance(400 * 86_400_000);
      expect(await s.add('a', 1, 0)).toBe(6);
    });

    it('is atomic: concurrent adds are all counted and each sees a distinct total', async () => {
      const s = make(fakeClock());
      const results = await Promise.all(Array.from({ length: 50 }, () => s.add('n', 1, 0)));
      expect([...results].sort((x, y) => x - y)).toEqual(
        Array.from({ length: 50 }, (_, i) => i + 1),
      );
      expect(await s.add('n', 0, 0)).toBe(50);
    });

    it('is atomic across keys and mixed amounts', async () => {
      const s = make(fakeClock());
      await Promise.all([
        ...Array.from({ length: 20 }, () => s.add('x', 3, 0)),
        ...Array.from({ length: 20 }, () => s.add('y', -2, 0)),
        ...Array.from({ length: 20 }, () => s.add('x', -1, 0)),
      ]);
      expect(await s.add('x', 0, 0)).toBe(40);
      expect(await s.add('y', 0, 0)).toBe(-40);
    });
  });
}
