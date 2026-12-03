/*
 * Safety zones derived from layout elements, never painted at random (requirement 1.9):
 *   no-go  the strip inside every dock door (dock edge, over the leveller)
 *   human  every pedestrian walkway and crossing, room entrances, packer stands, the bulk store
 *          where the forklift works
 *   slow   areas the map declares next to an element (conveyor heads, fast doors, blind corners)
 * Each zone records the id of the element it came from.
 */

import { rectCells } from './geom';
import type { MapSpec } from './layout';
import { toId } from './names';
import type { Cell, DockDoor, Id, Rect, SafetyZone, Workstation, ZoneKind } from './types';

export function cellsOf(rects: readonly Rect[]): Cell[] {
  const seen = new Map<string, Cell>();
  for (const r of rects) for (const c of rectCells(r)) seen.set(`${c.x},${c.y}`, c);
  return [...seen.values()].sort((a, b) => a.y - b.y || a.x - b.x);
}

export function makeZone(
  kind: ZoneKind,
  name: string,
  label: string,
  rects: Rect[],
  derivedFrom: Id,
  reason: string,
): SafetyZone {
  return {
    id: `zone-${toId(name)}`,
    name,
    kind,
    label,
    cells: cellsOf(rects),
    rects,
    derivedFrom,
    reason,
  };
}

export interface ZoneInputs {
  docks: DockDoor[];
  workstations: Workstation[];
  /** Room door ids by room name, for entrance zones. */
  roomDoorIds: Record<string, Id>;
}

const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

export function deriveZones(spec: MapSpec, parts: ZoneInputs): SafetyZone[] {
  const zones: SafetyZone[] = [];
  for (const d of parts.docks) {
    zones.push(
      makeZone(
        'no-go',
        `Dock edge ${d.number}`,
        `dock edge at ${lower(d.name)}`,
        [d.apron],
        d.id,
        'Dock edge over the leveller: a robot could drop off the dock.',
      ),
    );
  }
  for (const w of spec.walkways) {
    zones.push(
      makeZone('human', w.name, lower(w.name), [w.rect], toId(w.name), 'Pedestrian walkway.'),
    );
  }
  for (const c of spec.crossings) {
    zones.push(
      makeZone('human', c.name, lower(c.name), [c.rect], toId(c.name), 'Pedestrian crossing.'),
    );
  }
  for (const r of spec.rooms) {
    if (!r.entrance) continue;
    const doorId = parts.roomDoorIds[r.name];
    if (doorId === undefined) throw new Error(`zones: room ${r.name} has an entrance but no door`);
    zones.push(
      makeZone(
        'human',
        r.entrance.name,
        lower(r.entrance.name),
        [r.entrance.rect],
        doorId,
        'People step out of this door.',
      ),
    );
  }
  for (const b of spec.bulk) {
    zones.push(
      makeZone(
        'human',
        b.name,
        `${lower(b.name)}, where the forklift works`,
        [b.rect],
        toId(b.name),
        'Forklift and people work here.',
      ),
    );
  }
  parts.workstations.forEach((w, i) => {
    zones.push(
      makeZone(
        'human',
        `Packer stand ${i + 1}`,
        `packer stand at ${lower(w.name)}`,
        [w.stand],
        w.id,
        'A packer stands here.',
      ),
    );
  });
  for (const s of spec.slow) {
    zones.push(makeZone('slow', s.name, s.label, [s.rect], toId(s.from), s.reason));
  }
  return zones;
}
