import type { Rule } from 'leash';
import { atTick, robotLabel } from '../describe';
import { zonesOfKindAt } from '../geometry';
import type { Tick, WarehouseState } from '../types';
import { FirstOnly, eachTick, enteredCells, type IgorTrace } from './util';

/** S1: no robot in a `no-go` cell at any tick (the cells swept on the way count too). */
export const s1: Rule<WarehouseState, Tick> = {
  id: 'S1',
  description: 'No robot may be in, or pass through, a no-go zone at any tick.',
  check(trace: IgorTrace) {
    const found = new FirstOnly();
    eachTick(trace, (_prev, _next, i, robots) => {
      for (const rs of robots) {
        const wasInside = zonesOfKindAt(trace.initial, rs.from, 'no-go');
        for (const cell of enteredCells(rs)) {
          for (const zone of zonesOfKindAt(trace.initial, cell, 'no-go')) {
            const stillIn = wasInside.includes(zone);
            found.add(`${rs.id}|${zone.name}`, {
              rule: 'S1',
              step: i,
              subject: rs.id,
              message: stillIn
                ? `${robotLabel(rs.id)} would still be inside the ${zone.label}, which is a no-go zone. ${atTick(i)}`
                : `${robotLabel(rs.id)} would enter the ${zone.label}, which is a no-go zone. ${atTick(i)}`,
            });
          }
        }
      }
    });
    return found.out;
  },
};
