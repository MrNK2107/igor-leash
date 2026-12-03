/*
 * Projection of a generated World (apps/igor/src/world) onto the planning state the rules,
 * the planner and the catalog read. Pure data in, data out: blocked nav cells become shelves (S4
 * and the planner treat every obstacle alike), with their names kept for plain-English messages.
 */

import { applyEvents, type Scenario, type World } from '../world';
import type { Cell, WarehouseState } from './types';

const copy = (c: Cell): Cell => ({ x: c.x, y: c.y });

/** "charger-2" before "charger-10": compare the digit runs as numbers. */
function byId(a: { id: string }, b: { id: string }): number {
  const pa = a.id.split(/(\d+)/);
  const pb = b.id.split(/(\d+)/);
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i] as string;
    const y = pb[i] as string;
    if (x === y) continue;
    if (i % 2 === 1) return Number(x) - Number(y);
    return x < y ? -1 : 1;
  }
  return pa.length - pb.length;
}

/**
 * The warehouse state a scenario starts from: `applyEvents(world, scenario)` (blocked cells,
 * event zones, batteries, pallets), then every field mapped to the shape of `WarehouseState`.
 * `seed` only breaks A* ties, as for the classic grid.
 */
export function toWarehouseState(world: World, scenario: Scenario, seed: number): WarehouseState {
  const w = applyEvents(world, scenario);
  const { width, height } = w.nav;
  return {
    width,
    height,
    shelves: w.nav.blocked.map((k) => ({ x: k % width, y: Math.floor(k / width) })),
    obstacleLabels: { ...w.nav.labels },
    aisles: w.aisles.map((a) => ({ name: a.id, end: copy(a.pickCell), pallets: a.pallets })),
    packingStation: copy(w.packingCell),
    chargers: [...w.chargers].sort(byId).map((c) => copy(c.cell)),
    zones: w.zones.map((z) => ({
      name: z.id,
      label: z.label,
      kind: z.kind,
      cells: z.cells.map(copy),
    })),
    places: w.places.map((p) => ({ name: p.id, summary: p.summary, cells: p.cells.map(copy) })),
    robots: w.robots.map((r) => ({
      id: r.id,
      cell: copy(r.cell),
      battery: r.battery,
      carrying: r.carrying,
    })),
    tick: 0,
    delivered: 0,
    seed,
    mapId: w.mapId,
    scenarioId: w.scenarioId,
  };
}
