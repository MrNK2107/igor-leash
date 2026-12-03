import type { Rule } from 'leash';
import { atTick, cellText, robotLabel } from '../describe';
import { cellKey, gridOf, inGrid, isShelf } from '../geometry';
import type { Tick, WarehouseState } from '../types';
import { FirstOnly, eachTick, enteredCells, type IgorTrace } from './util';

/** S4: no shelf cells, no leaving the grid (the cells swept on the way count too). */
export const s4: Rule<WarehouseState, Tick> = {
  id: 'S4',
  description: 'No robot may enter or pass through a shelf, or leave the warehouse floor.',
  check(trace: IgorTrace) {
    const grid = gridOf(trace.initial);
    const found = new FirstOnly();
    eachTick(trace, (_prev, _next, i, robots) => {
      for (const rs of robots) {
        for (const cell of enteredCells(rs)) {
          if (!inGrid(grid, cell)) {
            found.add(`${rs.id}|off`, {
              rule: 'S4',
              step: i,
              subject: rs.id,
              message: `${robotLabel(rs.id)} would leave the warehouse floor at ${cellText(cell)}. ${atTick(i)}`,
            });
          } else if (isShelf(grid, cell)) {
            const obstacle =
              trace.initial.obstacleLabels?.[String(cellKey(grid, cell))] ?? 'a shelf';
            found.add(`${rs.id}|shelf`, {
              rule: 'S4',
              step: i,
              subject: rs.id,
              message: `${robotLabel(rs.id)} would run into ${obstacle} at ${cellText(cell)}. ${atTick(i)}`,
            });
          }
        }
      }
    });
    return found.out;
  },
};
