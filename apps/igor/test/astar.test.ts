import { createRng } from 'leash';
import { describe, expect, it } from 'vitest';
import { createReservations, findPath, reservePath } from '../src/domain/astar';
import { gridOf } from '../src/domain/geometry';
import { planTicks } from '../src/domain/route';
import type { Cell, Tick } from '../src/domain/types';
import { cell, conflictsOf, openFloor } from './helpers';

const never = () => false;

function path(
  floor: ReturnType<typeof openFloor>,
  start: Cell,
  goal: Cell,
  extra: Partial<Parameters<typeof findPath>[0]> = {},
): Cell[] | undefined {
  return findPath({
    grid: gridOf(floor),
    res: createReservations(),
    rng: createRng(1),
    start,
    goal,
    startTime: 0,
    forbidden: never,
    mustMove: false,
    parkAtGoal: false,
    ...extra,
  });
}

describe('findPath', () => {
  it('finds a shortest path on an open floor, one cell per tick', () => {
    const p = path(openFloor(6, 4, []), cell(0, 0), cell(3, 2));
    expect(p).toHaveLength(6);
    expect(p?.[0]).toEqual(cell(0, 0));
    expect(p?.at(-1)).toEqual(cell(3, 2));
    p?.slice(1).forEach((c, i) => {
      const prev = p[i]!;
      expect(Math.abs(c.x - prev.x) + Math.abs(c.y - prev.y)).toBe(1);
    });
  });

  it('returns a one-cell path when already at the goal', () => {
    expect(path(openFloor(3, 3, []), cell(1, 1), cell(1, 1))).toEqual([cell(1, 1)]);
  });

  it('walks around shelves and fails when walled in', () => {
    const wall = [cell(2, 0), cell(2, 1), cell(2, 2)];
    const around = path(openFloor(5, 4, [], wall), cell(0, 1), cell(4, 1));
    expect(around).toBeDefined();
    expect(around?.some((c) => c.x === 2 && c.y <= 2)).toBe(false);
    expect(around).toHaveLength(9); // 2 down + 4 across + 2 back up around the wall, plus the start
    const sealed = [...wall, cell(2, 3)];
    expect(path(openFloor(5, 4, [], sealed), cell(0, 1), cell(4, 1))).toBeUndefined();
  });

  it('refuses a goal or start on a shelf or off the grid', () => {
    const f = openFloor(4, 4, [], [cell(2, 2)]);
    expect(path(f, cell(0, 0), cell(2, 2))).toBeUndefined();
    expect(path(f, cell(0, 0), cell(9, 9))).toBeUndefined();
    expect(path(f, cell(2, 2), cell(0, 0))).toBeUndefined();
  });

  it('uses a wait when a cell on the way is reserved for a moment', () => {
    const floor = openFloor(5, 1, []);
    const res = createReservations();
    const grid = gridOf(floor);
    // Another robot stands on (2,0) at times 2 and 3.
    reservePath(res, grid, [cell(2, 0), cell(2, 0)], 2, false);
    const p = findPath({
      grid,
      res,
      rng: createRng(1),
      start: cell(0, 0),
      goal: cell(4, 0),
      startTime: 0,
      forbidden: never,
      mustMove: false,
      parkAtGoal: false,
    });
    expect(p).toBeDefined();
    expect(p).toHaveLength(7); // 4 moves + 2 waits
    expect(p?.some((c, i) => i > 0 && c.x === p[i - 1]!.x && c.y === p[i - 1]!.y)).toBe(true);
    // Never on (2,0) at times 2 or 3.
    expect(p?.[2]).not.toEqual(cell(2, 0));
    expect(p?.[3]).not.toEqual(cell(2, 0));
  });

  it('does not swap with a robot reserved to come the other way', () => {
    const floor = openFloor(3, 2, []);
    const grid = gridOf(floor);
    const res = createReservations();
    // Other robot goes (1,0) -> (0,0) during tick 0.
    reservePath(res, grid, [cell(1, 0), cell(0, 0)], 0, true);
    const p = findPath({
      grid,
      res,
      rng: createRng(1),
      start: cell(0, 0),
      goal: cell(2, 0),
      startTime: 0,
      forbidden: never,
      mustMove: false,
      parkAtGoal: false,
    });
    // It may not walk (0,0)->(1,0) at tick 0 (swap) and cannot stay on (0,0) (taken at tick 1).
    expect(p).toBeDefined();
    expect(p?.[1]).not.toEqual(cell(1, 0));
    expect(p?.[1]).not.toEqual(cell(0, 0));
  });

  it('keeps clear of cells parked on for ever', () => {
    const floor = openFloor(5, 1, []);
    const res = createReservations();
    reservePath(res, gridOf(floor), [cell(2, 0)], 0, true);
    expect(
      findPath({
        grid: gridOf(floor),
        res,
        rng: createRng(1),
        start: cell(0, 0),
        goal: cell(4, 0),
        startTime: 0,
        forbidden: never,
        mustMove: false,
        parkAtGoal: false,
      }),
    ).toBeUndefined();
  });

  it('with parkAtGoal waits until nobody else will pass the goal any more', () => {
    const floor = openFloor(5, 3, []);
    const grid = gridOf(floor);
    const res = createReservations();
    reservePath(res, grid, [cell(4, 0), cell(4, 1), cell(4, 2)], 3, false); // passes (4,1) at time 4
    const p = findPath({
      grid,
      res,
      rng: createRng(1),
      start: cell(0, 1),
      goal: cell(4, 1),
      startTime: 0,
      forbidden: never,
      mustMove: false,
      parkAtGoal: true,
    });
    expect(p).toBeDefined();
    expect(p!.length - 1).toBeGreaterThan(4); // arrives after time 4, not at time 4
  });

  it('with mustMove it has to step off and back onto a goal it stands on', () => {
    const p = path(openFloor(3, 3, []), cell(1, 1), cell(1, 1), { mustMove: true });
    expect(p).toBeDefined();
    expect(p).toHaveLength(3);
    expect(p?.[1]).not.toEqual(cell(1, 1));
  });

  it('keeps out of forbidden cells but may wait on a forbidden start cell', () => {
    const floor = openFloor(5, 3, []);
    const forbidden = (c: Cell) => c.x === 2 && c.y < 2;
    const p = path(floor, cell(0, 0), cell(4, 0), { forbidden });
    expect(p).toBeDefined();
    expect(p?.some((c) => forbidden(c))).toBe(false);
    const stuck = path(openFloor(3, 1, []), cell(0, 0), cell(2, 0), {
      forbidden: (c) => c.x === 1,
    });
    expect(stuck).toBeUndefined();
    const fromInside = path(openFloor(4, 1, []), cell(0, 0), cell(3, 0), {
      forbidden: (c) => c.x === 0,
    });
    expect(fromInside).toHaveLength(4);
  });

  it('gives up beyond the horizon', () => {
    expect(path(openFloor(30, 1, []), cell(0, 0), cell(29, 0), { horizon: 10 })).toBeUndefined();
    expect(path(openFloor(30, 1, []), cell(0, 0), cell(10, 0), { horizon: 10 })).toHaveLength(11);
  });

  it('is deterministic for a seed, and the seed only breaks ties between equal paths', () => {
    const floor = openFloor(8, 8, []);
    const run = (seed: number) => path(floor, cell(0, 0), cell(7, 7), { rng: createRng(seed) });
    expect(run(5)).toEqual(run(5));
    const shapes = new Set<string>();
    for (let seed = 0; seed < 30; seed++) {
      const p = run(seed)!;
      expect(p).toHaveLength(15);
      shapes.add(JSON.stringify(p));
    }
    expect(shapes.size).toBeGreaterThan(1);
  });
});

describe('planTicks (several robots)', () => {
  it('lets two robots pass each other on an open floor without swapping or colliding', () => {
    const floor = openFloor(5, 2, [
      { id: 'robot-1', at: cell(0, 0) },
      { id: 'robot-2', at: cell(4, 0) },
    ]);
    const r = planTicks({
      state: floor,
      requests: [
        { robot: 'robot-1', legs: [{ goal: cell(4, 0), arrival: false }] },
        { robot: 'robot-2', legs: [{ goal: cell(0, 0), arrival: false }] },
      ],
      forbidden: never,
      rng: createRng(1),
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(conflictsOf(floor, r.value)).toEqual([]);
  });

  it('reports failure instead of an unsafe plan in a one-wide corridor', () => {
    const floor = openFloor(5, 1, [
      { id: 'robot-1', at: cell(0, 0) },
      { id: 'robot-2', at: cell(4, 0) },
    ]);
    const r = planTicks({
      state: floor,
      requests: [
        { robot: 'robot-1', legs: [{ goal: cell(4, 0), arrival: false }] },
        { robot: 'robot-2', legs: [{ goal: cell(0, 0), arrival: false }] },
      ],
      forbidden: never,
      rng: createRng(1),
    });
    expect(r.ok).toBe(false);
    // Robot 1 is planned first and walks onto robot 2's start; robot 2 then has no way out.
    if (!r.ok) expect(r.error.robot).toBe('robot-2');
  });

  it('treats robots without a request as walls', () => {
    const floor = openFloor(3, 1, [
      { id: 'robot-1', at: cell(0, 0) },
      { id: 'robot-2', at: cell(1, 0) },
    ]);
    const r = planTicks({
      state: floor,
      requests: [{ robot: 'robot-1', legs: [{ goal: cell(2, 0), arrival: false }] }],
      forbidden: never,
      rng: createRng(1),
    });
    expect(r.ok).toBe(false);
  });

  it('emits unit moves tagged with the goal of their leg, and waits as missing moves', () => {
    const floor = openFloor(4, 1, [
      { id: 'robot-1', at: cell(0, 0) },
      { id: 'robot-2', at: cell(1, 0) },
    ]);
    const r = planTicks({
      state: floor,
      requests: [{ robot: 'robot-2', legs: [{ goal: cell(3, 0), arrival: false }] }],
      forbidden: never,
      rng: createRng(1),
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      const ticks: Tick[] = r.value;
      expect(ticks).toHaveLength(2);
      expect(ticks[0]?.moves).toEqual([{ robot: 'robot-2', to: cell(2, 0), goal: cell(3, 0) }]);
    }
  });
});
