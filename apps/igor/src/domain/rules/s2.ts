import type { Rule } from 'leash';
import { atTick, describeCell, robotLabel } from '../describe';
import { sameCell } from '../geometry';
import type { Tick, WarehouseState } from '../types';
import { FirstOnly, eachTick, type IgorTrace } from './util';

/** S2: no two robots in the same cell at the same tick. */
export const s2: Rule<WarehouseState, Tick> = {
  id: 'S2',
  description: 'No two robots may be in the same cell at the same tick.',
  check(trace: IgorTrace) {
    const found = new FirstOnly();
    eachTick(trace, (_prev, next, i, robots) => {
      for (let a = 0; a < robots.length; a++) {
        for (let b = a + 1; b < robots.length; b++) {
          const ra = robots[a];
          const rb = robots[b];
          if (ra === undefined || rb === undefined || !sameCell(ra.to, rb.to)) continue;
          found.add(`${ra.id}|${rb.id}`, {
            rule: 'S2',
            step: i,
            subject: `${ra.id},${rb.id}`,
            message: `${robotLabel(ra.id)} and ${robotLabel(rb.id)} would both be at ${describeCell(next, ra.to)}. ${atTick(i)}`,
          });
        }
      }
    });
    return found.out;
  },
};
