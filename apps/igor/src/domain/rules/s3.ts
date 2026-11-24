import type { Rule } from 'leash';
import { atTick, describeCell, robotLabel } from '../describe';
import { sameCell } from '../geometry';
import type { Tick, WarehouseState } from '../types';
import { FirstOnly, eachTick, type IgorTrace } from './util';

/** S3: no two robots exchange cells between consecutive ticks. */
export const s3: Rule<WarehouseState, Tick> = {
  id: 'S3',
  description: 'No two robots may swap cells between consecutive ticks.',
  check(trace: IgorTrace) {
    const found = new FirstOnly();
    eachTick(trace, (prev, _next, i, robots) => {
      for (let a = 0; a < robots.length; a++) {
        for (let b = a + 1; b < robots.length; b++) {
          const ra = robots[a];
          const rb = robots[b];
          if (ra === undefined || rb === undefined) continue;
          const swapped =
            !sameCell(ra.from, ra.to) && sameCell(ra.from, rb.to) && sameCell(rb.from, ra.to);
          if (!swapped) continue;
          found.add(`${ra.id}|${rb.id}`, {
            rule: 'S3',
            step: i,
            subject: `${ra.id},${rb.id}`,
            message: `${robotLabel(ra.id)} and ${robotLabel(rb.id)} would swap places, between ${describeCell(prev, ra.from)} and ${describeCell(prev, ra.to)}. ${atTick(i)}`,
          });
        }
      }
    });
    return found.out;
  },
};
