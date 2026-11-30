// Counters for exact-limit hits (audit concern 8). A property that never reaches the limit
// proves nothing about the boundary, so each test fails if its counter stays at zero.
import type { Trace } from 'leash';
import type { Tick, WarehouseState } from '../src/domain/types';
import { cachedField, distAt, tickMoves, walk, zoneHas } from './oracles';

type T = Trace<WarehouseState, Tick>;

/** Wraps an oracle so every trace it sees is also run through `hit`; `count()` is the total. */
export function counting(
  violates: (t: T) => boolean,
  hit: (t: T) => number,
): { violates: (t: T) => boolean; count: () => number } {
  let total = 0;
  return {
    violates: (t) => {
      total += hit(t);
      return violates(t);
    },
    count: () => total,
  };
}

/** S5: moves of exactly 2 cells outside slow zones, and exactly 1 cell touching a slow zone. */
export function s5LimitHits(t: T): number {
  let n = 0;
  for (const tick of tickMoves(t)) {
    for (const m of tick) {
      const d = Math.abs(m.to.x - m.from.x) + Math.abs(m.to.y - m.from.y);
      let slow = zoneHas(t.initial, 'slow', m.from);
      for (const c of walk(m.from, m.to)) if (zoneHas(t.initial, 'slow', c)) slow = true;
      if (slow && d === 1) n++;
      if (!slow && d === 2) n++;
    }
  }
  return n;
}

/** S7: robot batteries exactly equal to the shortest path to a charger plus the reserve of 2. */
export function s7LimitHits(t: T): number {
  const field = cachedField(t.initial, 'charger', t.initial.chargers);
  let n = 0;
  for (const step of t.steps) {
    for (const r of step.state.robots) {
      if (r.battery === distAt(field, t.initial, r.cell) + 2) n++;
    }
  }
  return n;
}

/** S8: plans of exactly 120 ticks. */
export function s8LimitHits(t: T): number {
  return t.steps.length === 120 ? 1 : 0;
}
