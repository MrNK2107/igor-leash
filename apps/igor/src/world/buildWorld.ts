/*
 * The world builder: spec -> shell -> racking -> docks -> packing -> rooms -> markings -> zones ->
 * nav -> places -> people -> signage. Each seeded filler draws from its own forked stream, so the
 * seed changes decoration only (slot fill, trailers, people poses); the layout, grid, zones and
 * places come from the map spec alone (requirement 1.8).
 */

import { MAP_SPECS } from './maps/index';
import { buildNav, type Solid } from './nav';
import { buildDocks } from './parts/docks';
import { buildMarkings } from './parts/markings';
import { buildRooms } from './parts/office';
import { buildPacking } from './parts/packing';
import { placePeople } from './parts/people';
import { buildRacking } from './parts/racking';
import { buildShell, wallSolids } from './parts/shell';
import { buildSigns } from './parts/signage';
import { buildPlaces } from './places';
import { createRng } from './rng';
import { MAP_IDS, type MapId, type World } from './types';
import { deriveZones } from './zones';

export function isMapId(id: string): id is MapId {
  return (MAP_IDS as readonly string[]).includes(id);
}

export function buildWorld(mapId: MapId, seed: number): World {
  const spec = MAP_SPECS[mapId];
  if (!spec) throw new Error(`buildWorld: unknown map "${String(mapId)}"`);
  const rng = createRng(seed);

  const shell = buildShell(spec);
  const racking = buildRacking(spec, rng.fork('racking'));
  const docks = buildDocks(spec, rng.fork('docks'));
  const packing = buildPacking(spec);
  const rooms = buildRooms(spec);

  const roomDoorIds: Record<string, string> = {};
  for (const r of rooms) {
    const door = r.doors[0];
    if (door) roomDoorIds[r.name] = door.id;
  }
  const zones = deriveZones(spec, {
    docks: docks.docks,
    workstations: packing.workstations,
    roomDoorIds,
  });

  const half = (s: number) => s / 2;
  const solids: Solid[] = [
    ...shell.walls.map((w) => ({ name: w.name, rects: wallSolids(w) })),
    ...shell.columns.map((c) => ({
      name: c.name,
      rects: [
        {
          x0: c.x - half(c.size),
          z0: c.z - half(c.size),
          x1: c.x + half(c.size),
          z1: c.z + half(c.size),
        },
      ],
    })),
    ...racking.racks.map((r) => ({ name: r.name, rects: [r.rect] })),
    ...racking.stacks.map((s) => ({ name: s.name, rects: [s.rect] })),
    ...packing.conveyors.map((c) => ({ name: c.name, rects: [c.rect] })),
    ...packing.workstations.map((w) => ({ name: w.name, rects: [w.rect] })),
    ...rooms.map((r) => ({ name: r.name, rects: [r.rect] })),
  ];
  const nav = buildNav(spec.width, spec.depth, solids);

  const markings = buildMarkings(spec, {
    aisles: racking.aisles,
    docks: docks.docks,
    staging: docks.staging,
    chargers: packing.chargers,
  });
  const places = buildPlaces(spec, {
    packingCell: packing.packingCell,
    packingName: spec.packing.name,
    chargers: packing.chargers,
    docks: docks.docks,
    staging: docks.staging,
    zones,
    nav,
  });
  const areas = [...racking.areas, ...packing.areas, ...docks.areas];
  const { people, forklifts } = placePeople(spec, zones, nav, rng.fork('people'));
  const signs = buildSigns(spec, {
    aisles: racking.aisles,
    docks: docks.docks,
    chargers: packing.chargers,
    rooms,
    areas,
  });

  return {
    version: 1,
    mapId,
    seed,
    name: spec.name,
    size: { width: spec.width, depth: spec.depth },
    yard: spec.yard,
    walls: shell.walls,
    columns: shell.columns,
    trusses: shell.trusses,
    skylights: shell.skylights,
    lights: shell.lights,
    areas,
    racks: racking.racks,
    aisles: racking.aisles,
    stacks: racking.stacks,
    docks: docks.docks,
    staging: docks.staging,
    conveyors: packing.conveyors,
    workstations: packing.workstations,
    packingCell: packing.packingCell,
    chargers: packing.chargers,
    rooms,
    markings,
    signs,
    people,
    forklifts,
    zones,
    places,
    incidents: [],
    nav,
  };
}
