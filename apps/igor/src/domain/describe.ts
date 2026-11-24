import { sameCell } from './geometry';
import type { Cell, WarehouseState } from './types';

/** "robot-2" -> "Robot 2". */
export function robotLabel(id: string): string {
  const m = /^robot-(\d+)$/.exec(id);
  return m === null ? id : `Robot ${m[1]}`;
}

export function cellText(c: Cell): string {
  return `(${c.x}, ${c.y})`;
}

/** Plain-English name for a cell: a landmark if there is one, else its coordinates. */
export function describeCell(state: WarehouseState, c: Cell): string {
  if (sameCell(state.packingStation, c)) return 'the packing station';
  const charger = state.chargers.findIndex((ch) => sameCell(ch, c));
  if (charger >= 0) return `charger ${charger + 1}`;
  for (const z of state.zones) {
    if (z.cells.some((zc) => sameCell(zc, c))) return `the ${z.label} ${cellText(c)}`;
  }
  return `cell ${cellText(c)}`;
}

/** Ticks are shown to operators counting from 1 (`Violation.step` counts from 0). */
export function atTick(stepIndex: number): string {
  return `This happens at tick ${stepIndex + 1}.`;
}
