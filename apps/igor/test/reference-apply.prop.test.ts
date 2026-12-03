import { createRng } from 'leash';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { apply } from '../src/domain/apply';
import { compile } from '../src/domain/compile';
import type { Tick, WarehouseState } from '../src/domain/types';
import { classicState as initialWorld } from './fixtures/classic';
import { classicScripts as igorScripts } from './fixtures/classicScripts';
import { FREE_CELLS, arbTicks, arbWorld } from './classicArbitraries';
import { arbGenerated, arbsOf } from './generatedBases';
import { refRun } from './reference-apply';

const SEED = 20261201;

/** Compares the domain's `apply` with the reference, tick by tick. Returns event counts. */
function compareRun(world: WarehouseState, ticks: readonly Tick[]) {
  const ref = refRun(world, ticks);
  const counts = { ticks: 0, moves: 0, pickups: 0, deliveries: 0, charges: 0 };
  let cur = world;
  ticks.forEach((t, i) => {
    const prev = cur;
    cur = apply(prev, t);
    const r = ref[i]!;
    expect(cur.robots.map((x) => [x.id, x.cell.x, x.cell.y, x.battery, x.carrying])).toEqual(
      r.robots.map((x) => [x.id, x.x, x.y, x.battery, x.carrying]),
    );
    expect(cur.aisles.map((a) => a.pallets)).toEqual(r.pallets);
    expect(cur.delivered).toBe(r.delivered);
    counts.ticks++;
    cur.robots.forEach((x, k) => {
      const p = prev.robots[k]!;
      if (x.cell.x !== p.cell.x || x.cell.y !== p.cell.y) counts.moves++;
      if (!p.carrying && x.carrying) counts.pickups++;
      if (p.carrying && !x.carrying) counts.deliveries++;
      if (x.battery > p.battery) counts.charges++;
    });
  });
  return counts;
}

const aisleEnds = (s: WarehouseState) => [...s.aisles.map((a) => a.end), s.packingStation];
const base = initialWorld(1);
const arbFocused = arbWorld('any').chain((state) =>
  fc.tuple(
    fc.constant(state),
    arbTicks(state, { min: 1, max: 8, focus: [...aisleEnds(base), ...base.chargers] }),
  ),
);
const arbPlain = arbWorld('any').chain((state) =>
  fc.tuple(fc.constant(state), arbTicks(state, { min: 1, max: 6 })),
);

// A loaded robot placed near the packing station, then sent there.
const nearStation = FREE_CELLS.filter(
  (c) => Math.abs(c.x - base.packingStation.x) + Math.abs(c.y - base.packingStation.y) <= 4,
);
const arbDelivery = fc.tuple(arbWorld('any'), fc.constantFrom(...nearStation)).map(([w, c]) => {
  const world: WarehouseState = {
    ...w,
    robots: w.robots.map((r, i) => (i === 0 ? { ...r, cell: c, carrying: true } : r)),
  };
  const to = base.packingStation;
  const ticks: Tick[] = [{ moves: [{ robot: 'robot-1', to, goal: to }] }];
  return [world, ticks] as const;
});

describe('reference simulator agrees with apply (rule-audit concern 9)', () => {
  it('random worlds and plans: positions, batteries, carrying, pallets, delivered', () => {
    const total = { cases: 0, ticks: 0, moves: 0, pickups: 0, deliveries: 0, charges: 0 };
    for (const arb of [arbPlain, arbFocused, arbDelivery]) {
      fc.assert(
        fc.property(arb, ([world, ticks]) => {
          const c = compareRun(world, ticks);
          total.cases++;
          total.ticks += c.ticks;
          total.moves += c.moves;
          total.pickups += c.pickups;
          total.deliveries += c.deliveries;
          total.charges += c.charges;
        }),
        { numRuns: 300, seed: SEED },
      );
    }
    expect(total.cases).toBe(900);
    expect(total.moves).toBeGreaterThan(100);
    expect(total.pickups).toBeGreaterThan(0);
    expect(total.deliveries).toBeGreaterThan(0);
    expect(total.charges).toBeGreaterThan(0);
  });

  it('every scripted demo plan, compiled from the seed world', () => {
    let compiled = 0;
    let moves = 0;
    let charges = 0;
    for (const script of igorScripts) {
      const world = initialWorld(1);
      const r = compile(script.plan, world, { rng: createRng(1), grants: new Set() });
      if (!r.ok) continue;
      compiled++;
      const c = compareRun(world, r.value);
      moves += c.moves;
      charges += c.charges;
    }
    expect(compiled).toBeGreaterThanOrEqual(6);
    expect(moves).toBeGreaterThan(0);
    expect(charges).toBeGreaterThan(0);
  });
});

// The same cross-check on every generated map x scenario: up to 6 robots, ticks aimed at the
// aisle pick cells, the packing cell and the chargers of the state's own map.
const genFocused = arbGenerated('region').chain((state) =>
  fc.tuple(
    fc.constant(state),
    arbTicks(state, { min: 1, max: 8, focus: [...aisleEnds(state), ...state.chargers] }),
  ),
);
const genPlain = arbGenerated('any').chain((state) =>
  fc.tuple(fc.constant(state), arbTicks(state, { min: 1, max: 6 })),
);
const genDelivery = arbGenerated('any').chain((w) => {
  const st = w.packingStation;
  const near = arbsOf(w).freeCells.filter(
    (c) => Math.abs(c.x - st.x) + Math.abs(c.y - st.y) <= 4 && (c.x !== st.x || c.y !== st.y),
  );
  return fc.constantFrom(...near).map((c) => {
    const world: WarehouseState = {
      ...w,
      robots: w.robots
        .filter((r, i) => i === 0 || r.cell.x !== c.x || r.cell.y !== c.y)
        .map((r, i) => (i === 0 ? { ...r, cell: c, carrying: true } : r)),
    };
    const ticks: Tick[] = [{ moves: [{ robot: 'robot-1', to: st, goal: st }] }];
    return [world, ticks] as const;
  });
});

// 70 x 50 maps are slower than the 20 x 14 fixture; CI's 5 s default per test is too short.
describe('generated maps', { timeout: 60_000 }, () => {
  it('reference simulator agrees with apply: positions, batteries, carrying, pallets, delivered', () => {
    const total = { cases: 0, ticks: 0, moves: 0, pickups: 0, deliveries: 0, charges: 0 };
    for (const arb of [genPlain, genFocused, genDelivery]) {
      fc.assert(
        fc.property(arb, ([world, ticks]) => {
          const c = compareRun(world, ticks);
          total.cases++;
          total.ticks += c.ticks;
          total.moves += c.moves;
          total.pickups += c.pickups;
          total.deliveries += c.deliveries;
          total.charges += c.charges;
        }),
        { numRuns: 300, seed: SEED },
      );
    }
    expect(total.cases).toBe(900);
    expect(total.moves).toBeGreaterThan(100);
    expect(total.pickups).toBeGreaterThan(0);
    expect(total.deliveries).toBeGreaterThan(0);
    expect(total.charges).toBeGreaterThan(0);
  });
});
