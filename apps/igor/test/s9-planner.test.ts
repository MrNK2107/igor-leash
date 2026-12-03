import { createRng, verify } from 'leash';
import { describe, expect, it } from 'vitest';
import { createReservations, findPath } from '../src/domain/astar';
import { igorDomain } from '../src/domain/domain';
import { gridOf } from '../src/domain/geometry';
import type { Cell } from '../src/domain/types';
import { classicState } from './fixtures/classic';
import { cell, openFloor } from './helpers';

/** Index of the first move that goes straight back the way the previous move came, or -1. */
function firstReversal(behind: Cell | undefined, p: readonly Cell[]): number {
  let last = behind === undefined ? undefined : { dx: p[0]!.x - behind.x, dy: p[0]!.y - behind.y };
  for (let i = 1; i < p.length; i++) {
    const dx = p[i]!.x - p[i - 1]!.x;
    const dy = p[i]!.y - p[i - 1]!.y;
    if (dx === 0 && dy === 0) continue;
    if (last !== undefined && dx === -last.dx && dy === -last.dy) return i;
    last = { dx, dy };
  }
  return -1;
}

function search(
  floor: ReturnType<typeof openFloor>,
  start: Cell,
  goal: Cell,
  loaded?: { behind?: Cell },
): Cell[] | undefined {
  return findPath({
    grid: gridOf(floor),
    res: createReservations(),
    rng: createRng(1),
    start,
    goal,
    startTime: 0,
    forbidden: () => false,
    mustMove: false,
    parkAtGoal: false,
    ...(loaded === undefined ? {} : { loaded }),
  });
}

describe('planner and S9 (loaded legs never reverse)', () => {
  it('a loaded robot in a one-cell-wide corridor cannot turn back', () => {
    const corridor = openFloor(5, 1, []);
    expect(search(corridor, cell(2, 0), cell(0, 0))).toBeDefined();
    expect(search(corridor, cell(2, 0), cell(0, 0), { behind: cell(1, 0) })).toBeUndefined();
  });

  it('on an open floor a loaded robot goes round instead of reversing', () => {
    const floor = openFloor(4, 4, []);
    const p = search(floor, cell(1, 1), cell(0, 1), { behind: cell(0, 1) });
    expect(p).toBeDefined();
    expect(p?.at(-1)).toEqual(cell(0, 1));
    expect(firstReversal(cell(0, 1), p!)).toBe(-1);
    expect(p!.length - 1).toBeGreaterThan(1);
  });

  it('clearing any classic aisle never needs a loaded reversal', () => {
    for (let n = 1; n <= 6; n++) {
      for (const robots of [1, 2, 4]) {
        const plan = {
          summary: `clear aisle ${n}`,
          steps: [{ verb: 'clear_aisle', args: { aisle: { ref: `aisle-${n}` }, robots } }],
        };
        const v = verify(igorDomain, classicState(1), plan, { grants: new Set(), seed: 1 });
        const rules = v.status === 'rejected' ? v.violations.map((x) => x.rule) : [];
        expect(rules, `aisle ${n}, ${robots} robots`).not.toContain('S9');
        expect(rules, `aisle ${n}, ${robots} robots`).not.toContain('resolve');
      }
    }
  });
});
