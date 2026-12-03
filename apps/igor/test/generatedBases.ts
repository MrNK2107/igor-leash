// Base states for the "generated maps" property suites: every map x scenario, projected with
// `toWarehouseState` from `buildWorld(map, 1)`. Test-only.
import * as fc from 'fast-check';
import { toWarehouseState } from '../src/domain/fromWorld';
import type { Cell, WarehouseState, ZoneKind } from '../src/domain/types';
import { MAP_IDS, buildWorld, scenariosFor } from '../src/world';
import { arbsFor, type Arbs, type Focus } from './arbitraries';

export const GENERATED_BASES: readonly WarehouseState[] = MAP_IDS.flatMap((mapId) => {
  const world = buildWorld(mapId, 1);
  return scenariosFor(mapId).map((sc) => toWarehouseState(world, sc, 1));
});

export const baseName = (s: WarehouseState): string => `${s.mapId}/${s.scenarioId}`;

const byName = new Map(GENERATED_BASES.map((b) => [baseName(b), b]));

/**
 * Generated maps allow 1 to 6 robots (requirement 4.4), so the generated suites draw the fleet
 * size too: `robot-1` .. `robot-k` with k uniform in 1..(robots of the scenario).
 */
const genArbs = (base: WarehouseState): Arbs =>
  arbsFor(base, { robotCount: fc.integer({ min: 1, max: base.robots.length }) });

/** The generators of the base a generated state came from (same map and scenario). */
export function arbsOf(s: WarehouseState): Arbs {
  const base = byName.get(baseName(s));
  if (base === undefined) throw new Error(`no generated base for ${baseName(s)}`);
  return genArbs(base);
}

/** Random states over every generated base (map x scenario), with the given focus. */
export function arbGenerated(focus: Focus = 'any'): fc.Arbitrary<WarehouseState> {
  return fc.constantFrom(...GENERATED_BASES).chain((b) => genArbs(b).arbWorld(focus));
}

const nearCache = new Map<string, Cell[]>();
/**
 * Free cells within `radius` of the zones of this kind, on the base `s` came from. Memoised,
 * so use it only for states whose zones and shelves are the base's (not `walled` or
 * `two-human` worlds).
 */
export function nearZonesOfBase(s: WarehouseState, kind: ZoneKind, radius: number): Cell[] {
  const key = `${baseName(s)}|${kind}|${radius}`;
  let hit = nearCache.get(key);
  if (hit === undefined) {
    hit = arbsOf(s).cellsNearZones(kind, radius);
    nearCache.set(key, hit);
  }
  return hit;
}

/** Cells inside the zones of this kind in `s` itself (includes zones added by the generator). */
export function zoneCellsOf(s: WarehouseState, kind: ZoneKind): Cell[] {
  return s.zones.filter((z) => z.kind === kind).flatMap((z) => z.cells);
}
