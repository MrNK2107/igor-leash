// The generators of `arbitraries.ts` bound to the classic 20 x 14 fixture, under the names the
// classic property tests have always used. Test-only.
import * as fc from 'fast-check';
import type { Cell, WarehouseState } from '../src/domain/types';
import { arbsFor, type Arbs, type Focus } from './arbitraries';
import { classicState } from './fixtures/classic';

/**
 * Classic second human zone: a 1-4 cell tall rectangle of free cells close to the forklift
 * lane (x = 14), west of it (x 9..13) or in the east bay (x 16..19).
 */
function classicSecondZone(a: Arbs): fc.Arbitrary<Cell[]> {
  const shelfKeys = new Set(a.base.shelves.map((s) => s.y * a.base.width + s.x));
  const west = fc
    .integer({ min: 9, max: 13 })
    .chain((x0) => fc.tuple(fc.constant(x0), fc.integer({ min: 1, max: 14 - x0 })));
  const east = fc
    .integer({ min: 16, max: 19 })
    .chain((x0) => fc.tuple(fc.constant(x0), fc.integer({ min: 1, max: 20 - x0 })));
  return fc
    .tuple(fc.oneof(west, east), fc.integer({ min: 0, max: 13 }), fc.integer({ min: 1, max: 4 }))
    .map(([[x0, w], y0, h]) => {
      const out: Cell[] = [];
      for (let y = Math.max(0, y0); y <= Math.min(a.base.height - 1, y0 + h - 1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(a.base.width - 1, x0 + w - 1); x++) {
          if (!shelfKeys.has(y * a.base.width + x)) out.push({ x, y });
        }
      }
      return out;
    })
    .filter((cells) => cells.length > 0);
}

export const CLASSIC_BASE: WarehouseState = classicState(1);
export const CLASSIC: Arbs = arbsFor(CLASSIC_BASE, { secondHumanZone: classicSecondZone });

export const FREE_CELLS: readonly Cell[] = CLASSIC.freeCells;
export const cellsNearZones = CLASSIC.cellsNearZones;
export const cellsInZones = CLASSIC.cellsInZones;
export const arbWorld = (focus: Focus = 'any'): fc.Arbitrary<WarehouseState> =>
  CLASSIC.arbWorld(focus);
export { arbTicks, type Focus, type TickOptions } from './arbitraries';
