// Counters for exact-limit hits (audit concern 8). A property that never reaches the limit
// proves nothing about the boundary, so each test fails if its counter stays at zero.
import type { Trace } from 'leash';
import type { Cell, Tick, WarehouseState } from '../src/domain/types';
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

/** S7: robot-steps that end on a cell with no shelf-free route to any charger. */
export function s7UnreachableHits(t: T): number {
  const field = cachedField(t.initial, 'charger', t.initial.chargers);
  let n = 0;
  for (const step of t.steps) {
    for (const r of step.state.robots) {
      if (distAt(field, t.initial, r.cell) === Number.POSITIVE_INFINITY) n++;
    }
  }
  return n;
}

/**
 * S6: moves that start inside one human zone and touch (end in or pass through) a cell of a
 * different human zone.
 */
export function s6CrossZoneHits(t: T): number {
  const humans = t.initial.zones.filter((z) => z.kind === 'human');
  const has = (z: { cells: readonly Cell[] }, c: Cell) =>
    z.cells.some((q) => q.x === c.x && q.y === c.y);
  let n = 0;
  for (const tick of tickMoves(t)) {
    for (const m of tick) {
      const cells = walk(m.from, m.to);
      for (const a of humans) {
        if (!has(a, m.from)) continue;
        if (humans.some((b) => b !== a && cells.some((c) => has(b, c)))) n++;
      }
    }
  }
  return n;
}
