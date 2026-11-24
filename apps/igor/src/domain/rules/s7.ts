import type { Rule } from 'leash';
import { BATTERY_RESERVE } from '../constants';
import { atTick, robotLabel } from '../describe';
import { distanceField, fieldDistance, gridOf } from '../geometry';
import type { Tick, WarehouseState } from '../types';
import { FirstOnly, type IgorTrace } from './util';

/**
 * S7: after every tick, each robot has at least as much battery as the shortest shelf-free path
 * to the nearest charger costs, plus a reserve of 2. The path ignores other robots, which is
 * optimistic about detours; the reserve is there to cover them. A robot with no way to a charger
 * fails the rule. (Checked after every tick, not only at the end: a robot that is stranded on the
 * way cannot be saved by a later charge.)
 */
export const s7: Rule<WarehouseState, Tick> = {
  id: 'S7',
  description:
    'After every tick each robot must keep enough battery to reach a charger, plus a reserve of 2.',
  check(trace: IgorTrace) {
    const grid = gridOf(trace.initial);
    const field = distanceField(grid, trace.initial.chargers);
    const found = new FirstOnly();
    trace.steps.forEach((s, i) => {
      for (const r of s.state.robots) {
        const steps = fieldDistance(grid, field, r.cell);
        const who = robotLabel(r.id);
        if (steps === Number.POSITIVE_INFINITY) {
          found.add(r.id, {
            rule: 'S7',
            step: i,
            subject: r.id,
            message: `${who} would have no way back to a charger from where it ends up. ${atTick(i)}`,
          });
        } else if (r.battery < steps + BATTERY_RESERVE) {
          found.add(r.id, {
            rule: 'S7',
            step: i,
            subject: r.id,
            message: `${who} would be left with ${r.battery}% battery, but needs ${steps + BATTERY_RESERVE}% to get back to a charger (${steps} steps plus a reserve of ${BATTERY_RESERVE}). ${atTick(i)}`,
          });
        }
      }
    });
    return found.out;
  },
};
