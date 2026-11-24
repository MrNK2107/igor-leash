import { createRng } from 'leash';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { apply } from '../src/domain/apply';
import { planTicks, type RobotRequest } from '../src/domain/route';
import type { Cell, WarehouseState } from '../src/domain/types';
import { FREE_CELLS, arbWorld } from './arbitraries';
import { conflictsOf } from './helpers';

const SEED = 20261124;
const never = () => false;

const arbCase = fc.tuple(
  arbWorld('any'),
  fc.array(fc.option(fc.integer({ min: 0, max: FREE_CELLS.length - 1 }), { freq: 2, nil: null }), {
    minLength: 4,
    maxLength: 4,
  }),
  fc.nat({ max: 10_000 }),
);

function requestsFor(state: WarehouseState, goals: readonly (number | null)[]): RobotRequest[] {
  const out: RobotRequest[] = [];
  state.robots.forEach((r, i) => {
    const g = goals[i];
    if (g === null || g === undefined) return;
    out.push({ robot: r.id, legs: [{ goal: FREE_CELLS[g] as Cell, arrival: false }] });
  });
  return out;
}

describe('planner (properties, spec task 4)', () => {
  it('plans have no vertex or swap conflicts, unit steps on free cells, and reach their goals', () => {
    let planned = 0;
    let failed = 0;
    fc.assert(
      fc.property(arbCase, ([state, goals, seed]) => {
        const requests = requestsFor(state, goals);
        const r = planTicks({ state, requests, forbidden: never, rng: createRng(seed) });
        if (!r.ok) {
          failed++;
          return;
        }
        planned++;
        expect(conflictsOf(state, r.value)).toEqual([]);

        let current = state;
        for (const tick of r.value) {
          for (const m of tick.moves) {
            const from = current.robots.find((x) => x.id === m.robot)!.cell;
            expect(Math.abs(from.x - m.to.x) + Math.abs(from.y - m.to.y)).toBe(1);
            expect(FREE_CELLS.some((c) => c.x === m.to.x && c.y === m.to.y)).toBe(true);
          }
          current = apply(current, tick);
        }
        for (const req of requests) {
          const goal = req.legs[0]!.goal;
          const robot = current.robots.find((x) => x.id === req.robot)!;
          expect(robot.cell).toEqual(goal);
        }
        // Robots that were not asked to move never moved.
        for (const robot of state.robots) {
          if (requests.some((q) => q.robot === robot.id)) continue;
          expect(current.robots.find((x) => x.id === robot.id)!.cell).toEqual(robot.cell);
        }
      }),
      { numRuns: 200, seed: SEED },
    );
    // Non-vacuity: most random requests are plannable, and some are not.
    expect(planned).toBeGreaterThan(100);
    expect(failed).toBeGreaterThan(0);
  });

  it('is deterministic: the same seed gives the same ticks', () => {
    fc.assert(
      fc.property(arbCase, ([state, goals, seed]) => {
        const requests = requestsFor(state, goals);
        const run = () => planTicks({ state, requests, forbidden: never, rng: createRng(seed) });
        expect(run()).toEqual(run());
      }),
      { numRuns: 100, seed: SEED },
    );
  });

  it('never enters forbidden cells when it succeeds', () => {
    const forbidden = (c: Cell) => c.x >= 4 && c.x <= 5 && c.y >= 9;
    fc.assert(
      fc.property(arbCase, ([state, goals, seed]) => {
        const requests = requestsFor(state, goals);
        const r = planTicks({ state, requests, forbidden, rng: createRng(seed) });
        if (!r.ok) return;
        for (const tick of r.value) {
          for (const m of tick.moves) expect(forbidden(m.to)).toBe(false);
        }
      }),
      { numRuns: 100, seed: SEED },
    );
  });
});
