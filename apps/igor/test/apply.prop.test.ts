import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { apply } from '../src/domain/apply';
import type { WarehouseState } from '../src/domain/types';
import { arbTicks, arbWorld } from './classicArbitraries';

const DEFAULT_SEED = 20261124;

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const arbCase = arbWorld('any').chain((state) =>
  fc.tuple(fc.constant(state), arbTicks(state, { min: 1, max: 5 })),
);

describe('apply (properties)', () => {
  it('is pure: the input state and tick are never modified', () => {
    fc.assert(
      fc.property(arbCase, ([state, ticks]) => {
        const stateCopy = structuredClone(state);
        const ticksCopy = structuredClone(ticks);
        let current: WarehouseState = state;
        for (const t of ticks) current = apply(current, t);
        expect(state).toEqual(stateCopy);
        expect(ticks).toEqual(ticksCopy);
      }),
      { numRuns: 200, seed: DEFAULT_SEED },
    );
  });

  it('works on deeply frozen input (so it cannot write to it)', () => {
    fc.assert(
      fc.property(arbCase, ([state, ticks]) => {
        let current: WarehouseState = deepFreeze(structuredClone(state));
        for (const t of deepFreeze(structuredClone(ticks))) current = apply(current, t);
        expect(current.tick).toBe(ticks.length);
      }),
      { numRuns: 100, seed: DEFAULT_SEED },
    );
  });

  it('is deterministic: the same state and ticks give the same result', () => {
    fc.assert(
      fc.property(arbCase, ([state, ticks]) => {
        const run = () => ticks.reduce((s, t) => apply(s, t), state);
        expect(run()).toEqual(run());
      }),
      { numRuns: 200, seed: DEFAULT_SEED },
    );
  });

  it('keeps batteries within 0..100 and conserves pallets', () => {
    fc.assert(
      fc.property(arbCase, ([state, ticks]) => {
        const total = (s: WarehouseState) =>
          s.aisles.reduce((n, a) => n + a.pallets, 0) +
          s.robots.filter((r) => r.carrying).length +
          s.delivered;
        // Robots that start carrying are already counted by `total`.
        let current = state;
        for (const t of ticks) {
          current = apply(current, t);
          for (const r of current.robots) {
            expect(r.battery).toBeGreaterThanOrEqual(0);
            expect(r.battery).toBeLessThanOrEqual(100);
          }
          expect(total(current)).toBe(total(state));
        }
      }),
      { numRuns: 200, seed: DEFAULT_SEED },
    );
  });
});

describe('apply (sanity)', () => {
  it('generators produce moving robots (not vacuous)', () => {
    let moved = 0;
    let total = 0;
    fc.assert(
      fc.property(arbCase, ([state, ticks]) => {
        const end = ticks.reduce((s, t) => apply(s, t), state);
        total++;
        if (end.robots.some((r, i) => r.cell.x !== state.robots[i]!.cell.x)) moved++;
      }),
      { numRuns: 50, seed: DEFAULT_SEED },
    );
    expect(moved).toBeGreaterThan(total / 2);
  });
});
