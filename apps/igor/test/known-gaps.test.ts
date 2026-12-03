// Executable markers for the semantic gaps in docs/rule-audit.md (concerns 1 and 2).
// Each gap has two tests:
//   1. a plain test that pins today's behaviour: the rule approves the trace (so the marker
//      below is meaningful, and not failing for a setup mistake);
//   2. an `it.fails` test asserting what a STRICT reading of the steering expects (rejected).
// The `it.fails` tests pass today because the rules approve these traces. If the owner
// tightens a rule, the strict assertion starts to pass, `it.fails` reports a failure, and the
// marker must be removed (and the pinned test above it turned into the new expectation).
// Traces are built directly with `apply`; no planner is involved.
import type { Trace } from 'leash';
import { describe, expect, it } from 'vitest';
import { apply } from '../src/domain/apply';
import { s2 } from '../src/domain/rules/s2';
import { s3 } from '../src/domain/rules/s3';
import { s6 } from '../src/domain/rules/s6';
import type { Cell, Tick, WarehouseState } from '../src/domain/types';
import { classicState as initialWorld } from './fixtures/classic';
import { FREE_CELLS } from './classicArbitraries';
import { cachedField, distAt, zoneHas } from './oracles';

type T = Trace<WarehouseState, Tick>;

const BASE = initialWorld(1);
const key = (c: Cell): string => `${c.x},${c.y}`;
const free = new Set(FREE_CELLS.map(key));
const plainFree = (c: Cell): boolean =>
  free.has(key(c)) && BASE.zones.every((z) => z.cells.every((zc) => key(zc) !== key(c)));

/** A horizontal run of `n` plain free cells (no shelf, no zone), found by scanning the grid. */
function openRun(n: number): Cell[] {
  for (let y = 0; y < BASE.height; y++) {
    for (let x = 0; x + n <= BASE.width; x++) {
      const run = Array.from({ length: n }, (_, i) => ({ x: x + i, y }));
      if (run.every(plainFree)) return run;
    }
  }
  throw new Error(`no open run of ${n} cells in the seed layout`);
}

/** Robots 1..4 at the given cells (the rest parked on cells not in `used`), full batteries. */
function worldAt(placed: Record<string, Cell>): WarehouseState {
  const used = new Set(Object.values(placed).map(key));
  const spare = FREE_CELLS.filter((c) => plainFree(c) && !used.has(key(c)));
  let next = 0;
  return {
    ...BASE,
    robots: BASE.robots.map((r) => {
      const at = placed[r.id];
      // Parked robots are spread far apart from the action: take cells from the far end.
      const cell = at ?? (spare[spare.length - 1 - next++ * 7] as Cell);
      return { ...r, cell: { ...cell }, battery: 100 };
    }),
  };
}

function traceOf(initial: WarehouseState, ticks: readonly Tick[]): T {
  const steps: { action: Tick; state: WarehouseState }[] = [];
  let cur = initial;
  for (const action of ticks) {
    cur = apply(cur, action);
    steps.push({ action, state: cur });
  }
  return { initial, steps, grants: new Set() };
}

// (a) Robot 1 moves 2 cells along a row, through the cell of stationary robot 2.
function passThrough(): T {
  const [a, b, c] = openRun(3) as [Cell, Cell, Cell];
  const initial = worldAt({ 'robot-1': a, 'robot-2': b });
  return traceOf(initial, [{ moves: [{ robot: 'robot-1', to: c }] }]);
}

// (b) Robot 1 moves right 2 cells, robot 2 moves left 2 cells, over the same two middle
// cells. They cross paths, but their end cells differ and they do not exactly swap.
function crossing(): T {
  const [a, b, c, d] = openRun(4) as [Cell, Cell, Cell, Cell];
  const initial = worldAt({ 'robot-1': a, 'robot-2': d });
  return traceOf(initial, [
    {
      moves: [
        { robot: 'robot-1', to: c },
        { robot: 'robot-2', to: b },
      ],
    },
  ]);
}

// (c) Robot 1 starts two steps from the way out of a human zone, takes one step towards it
// (strictly closer, so S6's exit test is satisfied) and the plan ends with it still inside.
function endsInside(): T {
  const outside: Cell[] = FREE_CELLS.filter((c) => !zoneHas(BASE, 'human', c));
  const field = cachedField(BASE, 'outside', outside);
  const inside = FREE_CELLS.filter((c) => zoneHas(BASE, 'human', c));
  for (const from of inside) {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const to = { x: from.x + dx, y: from.y + dy };
      if (!zoneHas(BASE, 'human', to) || !free.has(key(to))) continue;
      if (distAt(field, BASE, to) < distAt(field, BASE, from)) {
        const initial = worldAt({ 'robot-1': from });
        return traceOf(initial, [{ moves: [{ robot: 'robot-1', to }] }]);
      }
    }
  }
  throw new Error('no human-zone cell with a neighbour that is closer to the way out');
}

describe('known gap S2: pass-through (docs/rule-audit.md concern 1)', () => {
  it('today S2 approves a robot moving 2 cells through a stationary robot', () => {
    const t = passThrough();
    expect(t.initial.robots[0]?.cell).not.toEqual(t.steps[0]?.state.robots[0]?.cell);
    expect(s2.check(t)).toEqual([]);
  });

  it.fails(
    'known gap S2 pass-through, pending owner decision (docs/rule-audit.md concern 1)',
    () => {
      expect(s2.check(passThrough()).length).toBeGreaterThan(0);
    },
  );
});

describe('known gap S3: crossing without an exact swap (docs/rule-audit.md concern 1)', () => {
  it('today S3 and S2 approve two robots crossing over the same cells', () => {
    const t = crossing();
    expect(s3.check(t)).toEqual([]);
    expect(s2.check(t)).toEqual([]);
  });

  it.fails(
    'known gap S3 crossing paths, pending owner decision (docs/rule-audit.md concern 1)',
    () => {
      expect(s3.check(crossing()).length).toBeGreaterThan(0);
    },
  );
});

describe('known gap S6: plan ends inside a human zone (docs/rule-audit.md concern 2)', () => {
  it('today S6 approves a plan that ends with the robot still inside a human zone', () => {
    const t = endsInside();
    const last = t.steps[t.steps.length - 1]?.state.robots[0]?.cell as Cell;
    expect(zoneHas(BASE, 'human', last)).toBe(true);
    expect(s6.check(t)).toEqual([]);
  });

  it.fails(
    'known gap S6 ends inside, pending owner decision (docs/rule-audit.md concern 2)',
    () => {
      expect(s6.check(endsInside()).length).toBeGreaterThan(0);
    },
  );
});
