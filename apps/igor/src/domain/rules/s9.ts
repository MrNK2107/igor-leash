import type { Rule } from 'leash';
import { LOADED_MAX_SPEED } from '../constants';
import { describeCell, robotLabel } from '../describe';
import { manhattan, sameCell, sweptCells } from '../geometry';
import type { Cell, Tick, WarehouseState } from '../types';
import { FirstOnly, eachTick, type IgorTrace } from './util';

/** Unit step of a move's first or last cell of travel (moves are swept x first, then y). */
interface Heading {
  dx: number;
  dy: number;
}

function headingBetween(a: Cell, b: Cell): Heading {
  return { dx: Math.sign(b.x - a.x), dy: Math.sign(b.y - a.y) };
}

/** Direction the robot sets off in, and the direction it is facing when it stops. */
function moveHeadings(from: Cell, to: Cell): { entry: Heading; exit: Heading } {
  const path = [from, ...sweptCells(from, to)];
  const n = path.length;
  return {
    entry: headingBetween(path[0] as Cell, path[1] as Cell),
    exit: headingBetween(path[n - 2] as Cell, path[n - 1] as Cell),
  };
}

const opposite = (a: Heading, b: Heading): boolean => a.dx === -b.dx && a.dy === -b.dy;

/**
 * S9: load-aware motion (igor-amr design 17 Q1). A move is loaded when the robot is carrying at
 * the start of its tick. A loaded move covers at most 1 cell, and it may not set off opposite to
 * the direction the robot's previous loaded move ended in (a 180-degree turn in place under a
 * raised load). 90-degree corners are allowed. Waiting keeps the heading (the robot still faces
 * where it last went). The pickup move itself is unloaded (the pallet is raised on arrival), so
 * the robot may turn any way before its first loaded move: the executor turns first, then lifts.
 * Likewise it lowers on arrival at the packing station before it turns. The first loaded move of
 * a plan has no known heading.
 */
export const s9: Rule<WarehouseState, Tick> = {
  id: 'S9',
  description:
    'A robot carrying a pallet may move at most 1 cell per tick and may not reverse direction between consecutive moves.',
  check(trace: IgorTrace) {
    const found = new FirstOnly();
    const lastExit = new Map<string, Heading>();
    eachTick(trace, (prev, _next, i, robots) => {
      for (const rs of robots) {
        if (sameCell(rs.from, rs.to)) continue;
        const loaded = prev.robots.find((r) => r.id === rs.id)?.carrying === true;
        const { entry, exit } = moveHeadings(rs.from, rs.to);
        if (!loaded) {
          lastExit.delete(rs.id);
          continue;
        }
        const before = lastExit.get(rs.id);
        lastExit.set(rs.id, exit);
        const who = robotLabel(rs.id);
        const distance = manhattan(rs.from, rs.to);
        if (distance > LOADED_MAX_SPEED) {
          found.add(`${rs.id}|speed`, {
            rule: 'S9',
            step: i,
            subject: rs.id,
            message: `${who} is carrying a pallet and would move ${distance} cells in one tick at tick ${i + 1}; loaded robots move at most ${LOADED_MAX_SPEED} cell per tick.`,
          });
        }
        if (before !== undefined && opposite(before, entry)) {
          found.add(`${rs.id}|reverse`, {
            rule: 'S9',
            step: i,
            subject: rs.id,
            message: `${who} is carrying a pallet and would turn around on the spot at ${describeCell(prev, rs.from)} at tick ${i + 1}; loaded robots may turn 90° at a corner but never reverse.`,
          });
        }
      }
    });
    return found.out;
  },
};
