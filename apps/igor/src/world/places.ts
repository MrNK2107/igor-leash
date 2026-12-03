/*
 * Named places the operator (and the LLM) can mention. A place is the navigable footprint of an
 * element and reuses its id; summaries carry facts, never coordinates, and depend on the map only.
 */

import { cellKey } from './geom';
import type { MapSpec } from './layout';
import { toId } from './names';
import { cellsOf } from './zones';
import type { Cell, Charger, DockDoor, NavGrid, Place, SafetyZone, StagingLane } from './types';

export interface PlaceInputs {
  packingCell: Cell;
  packingName: string;
  chargers: Charger[];
  docks: DockDoor[];
  staging: StagingLane[];
  zones: SafetyZone[];
  nav: NavGrid;
}

const ZONE_RULE = {
  'no-go': 'no-go zone: robots must never enter',
  human: 'human zone: people walk here, robots stay out',
  slow: 'slow zone: robots slow down',
} as const;

function free(cells: readonly Cell[], nav: NavGrid): Cell[] {
  const blocked = new Set(nav.blocked);
  return cells.filter(
    (c) =>
      c.x >= 0 &&
      c.y >= 0 &&
      c.x < nav.width &&
      c.y < nav.height &&
      !blocked.has(cellKey(c, nav.width)),
  );
}

export function buildPlaces(spec: MapSpec, p: PlaceInputs): Place[] {
  const places: Place[] = [
    {
      id: 'packing-station',
      name: 'Packing station',
      summary: `where pallets are dropped for packing, at the head of the conveyor lines in the ${p.packingName.toLowerCase()}`,
      cells: [{ ...p.packingCell }],
    },
  ];
  for (const c of p.chargers) {
    places.push({
      id: c.id,
      name: c.name,
      summary: `charging pad, one of ${p.chargers.length} in a row`,
      cells: [{ ...c.cell }],
    });
  }
  for (const lane of p.staging) {
    const dock = p.docks.find((d) => d.id === lane.dockId);
    places.push({
      id: lane.id,
      name: lane.name,
      summary: `outbound pallets wait here in front of ${dock ? dock.name.toLowerCase() : 'a dock door'}`,
      cells: free(cellsOf([lane.rect]), p.nav),
    });
  }
  for (const d of p.docks) {
    places.push({
      id: d.id,
      name: d.name,
      summary: `dock leveller where trailers are loaded (${ZONE_RULE['no-go']})`,
      cells: free(cellsOf([d.apron]), p.nav),
    });
  }
  // Every other zone is a place under its own name; dock edges are already the dock door places,
  // and packer stands are too small to send a robot to.
  const dockIds = new Set(p.docks.map((d) => d.id));
  const standOf = new Set(
    p.zones.filter((z) => z.name.startsWith('Packer stand')).map((z) => z.id),
  );
  for (const z of p.zones) {
    if (dockIds.has(z.derivedFrom) || standOf.has(z.id)) continue;
    places.push({
      id: toId(z.name),
      name: z.name,
      summary: `the ${z.label} (${ZONE_RULE[z.kind]})`,
      cells: free(z.cells, p.nav),
    });
  }
  for (const l of spec.landmarks) {
    places.push({
      id: toId(l.name),
      name: l.name,
      summary: l.summary,
      cells: free(cellsOf([l.rect]), p.nav),
    });
  }
  return places.filter((pl) => pl.cells.length > 0);
}
