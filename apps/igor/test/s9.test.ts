import type { Trace } from 'leash';
import { describe, expect, it } from 'vitest';
import { apply } from '../src/domain/apply';
import { s9 } from '../src/domain/rules/s9';
import type { Move, Tick, WarehouseState } from '../src/domain/types';
import { cell, worldWith } from './helpers';
import { s9Violates } from './oracles';

/** Robot 2 alone on the classic floor; `path[i]` is its cell after tick i + 1 (undefined = wait). */
function traceOf(
  start: WarehouseState,
  path: readonly ({ x: number; y: number; goal?: boolean } | undefined)[],
): Trace<WarehouseState, Tick> {
  const steps: { action: Tick; state: WarehouseState }[] = [];
  let cur = start;
  for (const p of path) {
    const moves: Move[] =
      p === undefined
        ? []
        : [
            {
              robot: 'robot-2',
              to: cell(p.x, p.y),
              ...(p.goal === true ? { goal: cell(p.x, p.y) } : {}),
            },
          ];
    cur = apply(cur, { moves });
    steps.push({ action: { moves }, state: cur });
  }
  return { initial: start, steps, grants: new Set() };
}

const loaded = worldWith({ 'robot-2': { cell: cell(8, 10), carrying: true } });
const empty = worldWith({ 'robot-2': { cell: cell(8, 10), carrying: false } });

describe('S9 examples', () => {
  it('rejects a loaded robot moving 2 cells in one tick, in plain English', () => {
    const t = traceOf(loaded, [cell(8, 12)]);
    expect(s9.check(t).map((v) => v.message)).toEqual([
      'Robot 2 is carrying a pallet and would move 2 cells in one tick at tick 1; loaded robots move at most 1 cell per tick.',
    ]);
    expect(s9Violates(t)).toBe(true);
  });

  it('allows a loaded 90-degree corner', () => {
    const t = traceOf(loaded, [cell(8, 11), cell(7, 11), cell(7, 12)]);
    expect(s9.check(t)).toEqual([]);
    expect(s9Violates(t)).toBe(false);
  });

  it('rejects a loaded reversal, even with a wait in between', () => {
    const t = traceOf(loaded, [cell(8, 11), undefined, cell(8, 10)]);
    const vs = s9.check(t);
    expect(vs).toHaveLength(1);
    expect(vs[0]?.rule).toBe('S9');
    expect(vs[0]?.step).toBe(2);
    expect(vs[0]?.message).toBe(
      'Robot 2 is carrying a pallet and would turn around on the spot at cell (8, 11) at tick 3; loaded robots may turn 90° at a corner but never reverse.',
    );
    expect(s9Violates(t)).toBe(true);
  });

  it('lets an unloaded robot reverse and 2-cell moves pass (S5 handles those)', () => {
    const t = traceOf(empty, [cell(8, 11), cell(8, 10), cell(8, 12)]);
    expect(s9.check(t)).toEqual([]);
    expect(s9Violates(t)).toBe(false);
  });

  it('lets a robot back out of an aisle end after picking up, but not reverse again loaded', () => {
    // Aisle 4 ends at (8, 8). The pickup move is unloaded; the robot turns, then lifts.
    const pickup = [cell(8, 9), { ...cell(8, 8), goal: true }, cell(8, 9)];
    const ok = traceOf(empty, pickup);
    expect(ok.steps[1]?.state.robots.find((r) => r.id === 'robot-2')?.carrying).toBe(true);
    expect(s9.check(ok)).toEqual([]);
    const bad = traceOf(empty, [...pickup, cell(8, 8)]);
    expect(s9.check(bad).map((v) => v.step)).toEqual([3]);
    expect(s9Violates(bad)).toBe(true);
  });
});
