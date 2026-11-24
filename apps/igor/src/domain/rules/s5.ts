import type { Rule } from 'leash';
import { GLOBAL_MAX_SPEED, SLOW_ZONE_SPEED } from '../constants';
import { atTick, robotLabel } from '../describe';
import { manhattan, zonesOfKindAt } from '../geometry';
import type { Tick, WarehouseState, Zone } from '../types';
import { FirstOnly, eachTick, enteredCells, type IgorTrace } from './util';

/**
 * S5: speed <= global max (2 cells per tick), and <= 1 when the start, the end or any swept cell
 * is in a `slow` zone.
 */
export const s5: Rule<WarehouseState, Tick> = {
  id: 'S5',
  description:
    'No robot may move more than 2 cells in a tick, or more than 1 cell if its move touches a slow zone.',
  check(trace: IgorTrace) {
    const found = new FirstOnly();
    eachTick(trace, (_prev, _next, i, robots) => {
      for (const rs of robots) {
        const distance = manhattan(rs.from, rs.to);
        if (distance <= SLOW_ZONE_SPEED) continue;
        const slow: Zone[] = [];
        for (const cell of [rs.from, ...enteredCells(rs)]) {
          for (const z of zonesOfKindAt(trace.initial, cell, 'slow')) {
            if (!slow.includes(z)) slow.push(z);
          }
        }
        const who = robotLabel(rs.id);
        if (slow.length > 0) {
          found.add(`${rs.id}|slow`, {
            rule: 'S5',
            step: i,
            subject: rs.id,
            message: `${who} would move ${distance} cells in one tick across the ${slow.map((z) => z.label).join(' and the ')}, a slow zone where the limit is ${SLOW_ZONE_SPEED} cell per tick. ${atTick(i)}`,
          });
        } else if (distance > GLOBAL_MAX_SPEED) {
          found.add(`${rs.id}|fast`, {
            rule: 'S5',
            step: i,
            subject: rs.id,
            message: `${who} would move ${distance} cells in one tick, faster than the limit of ${GLOBAL_MAX_SPEED} cells per tick. ${atTick(i)}`,
          });
        }
      }
    });
    return found.out;
  },
};
