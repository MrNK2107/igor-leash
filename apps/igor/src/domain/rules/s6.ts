import type { Rule } from 'leash';
import { atTick, robotLabel } from '../describe';
import {
  distanceField,
  fieldDistance,
  gridOf,
  isFree,
  sameCell,
  zonesOfKindAt,
  type Grid,
} from '../geometry';
import type { Cell, Tick, WarehouseState } from '../types';
import { FirstOnly, eachTick, enteredCells, type IgorTrace } from './util';

/** Shelf-free walking distance from every cell to the nearest cell outside every human zone. */
function outsideField(state: WarehouseState, grid: Grid): Int32Array {
  const outside: Cell[] = [];
  for (let y = 0; y < state.height; y++) {
    for (let x = 0; x < state.width; x++) {
      const c = { x, y };
      if (isFree(grid, c) && zonesOfKindAt(state, c, 'human').length === 0) outside.push(c);
    }
  }
  return distanceField(grid, outside);
}

/**
 * S6: never enter a `human` zone. A robot that starts a tick inside one must use that tick to
 * get out: its move has to strictly reduce its walking distance to the nearest outside cell, so
 * it never waits or wanders inside.
 */
export const s6: Rule<WarehouseState, Tick> = {
  id: 'S6',
  description:
    'No robot may enter a human zone; a robot inside one must head straight out, never wait or wander.',
  check(trace: IgorTrace) {
    const grid = gridOf(trace.initial);
    const field = outsideField(trace.initial, grid);
    const found = new FirstOnly();
    eachTick(trace, (_prev, _next, i, robots) => {
      for (const rs of robots) {
        const who = robotLabel(rs.id);
        const startZones = zonesOfKindAt(trace.initial, rs.from, 'human');
        if (startZones.length === 0) {
          for (const cell of enteredCells(rs)) {
            for (const zone of zonesOfKindAt(trace.initial, cell, 'human')) {
              found.add(`${rs.id}|enter|${zone.name}`, {
                rule: 'S6',
                step: i,
                subject: rs.id,
                message: `${who} would enter the ${zone.label}, which is a human zone where people walk. ${atTick(i)}`,
              });
            }
          }
          continue;
        }
        const label = startZones.map((z) => z.label).join(' and the ');
        const before = fieldDistance(grid, field, rs.from);
        const after = fieldDistance(grid, field, rs.to);
        if (sameCell(rs.from, rs.to)) {
          found.add(`${rs.id}|exit`, {
            rule: 'S6',
            step: i,
            subject: rs.id,
            message: `${who} is inside the ${label}, a human zone, and must head straight out, but it would wait there. ${atTick(i)}`,
          });
        } else if (!(after < before)) {
          found.add(`${rs.id}|exit`, {
            rule: 'S6',
            step: i,
            subject: rs.id,
            message: `${who} is inside the ${label}, a human zone, and must head straight out, but it would not get any closer to the way out. ${atTick(i)}`,
          });
        }
      }
    });
    return found.out;
  },
};
