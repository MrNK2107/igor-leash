/* Packing area: conveyor lines, packing workstations with packer stands, the drop cell, chargers. */

import { rect, roundMm } from '../geom';
import type { MapSpec } from '../layout';
import { chargerName, toId } from '../names';
import type { Area, Cell, Charger, Conveyor, Workstation } from '../types';

export interface PackingParts {
  conveyors: Conveyor[];
  workstations: Workstation[];
  packingCell: Cell;
  chargers: Charger[];
  areas: Area[];
}

/** Bench depth and the gap between conveyor and bench, in metres. */
const BENCH_DEPTH = 0.8;
const BENCH_GAP = 0.2;

export function buildPacking(spec: MapSpec): PackingParts {
  const { packing } = spec;
  const conveyors: Conveyor[] = [];
  const workstations: Workstation[] = [];
  for (const c of packing.conveyors) {
    const id = toId(c.name);
    conveyors.push({
      id,
      name: c.name,
      kind: 'conveyor',
      rect: c.rect,
      height: c.height,
      dir: c.dir,
    });
    for (const s of c.stations) {
      const name = `Workstation ${workstations.length + 1}`;
      const x0 = s.x0;
      const x1 = roundMm(s.x0 + s.width);
      const south = c.stationSide === 'S';
      const bz0 = south
        ? roundMm(c.rect.z1 + BENCH_GAP)
        : roundMm(c.rect.z0 - BENCH_GAP - BENCH_DEPTH);
      const bz1 = roundMm(bz0 + BENCH_DEPTH);
      // The packer stands on the whole cell row beyond the bench, away from the conveyor.
      const stand = south
        ? rect(x0, Math.ceil(bz1), x1, Math.ceil(bz1) + 1)
        : rect(x0, Math.floor(bz0) - 1, x1, Math.floor(bz0));
      workstations.push({
        id: toId(name),
        name,
        kind: 'workstation',
        conveyorId: id,
        rect: rect(x0, bz0, x1, bz1),
        stand,
      });
    }
  }
  const chargers: Charger[] = spec.chargers.cells.map((cell, i) => ({
    id: toId(chargerName(i + 1)),
    name: chargerName(i + 1),
    kind: 'charger',
    cell: { ...cell },
    facing: spec.chargers.facing,
  }));
  return {
    conveyors,
    workstations,
    packingCell: { ...packing.dropCell },
    chargers,
    areas: [{ id: toId(packing.name), name: packing.name, kind: 'packing', rect: packing.area }],
  };
}
