/* People and forklifts: seeded poses inside the human zone each one is assigned to. */

import { cellKey, roundMm } from '../geom';
import type { MapSpec } from '../layout';
import { toId } from '../names';
import type { Rng } from '../rng';
import type { Forklift, NavGrid, Person, Rect, SafetyZone } from '../types';

export interface PeopleParts {
  people: Person[];
  forklifts: Forklift[];
}

/** Keep figures this far from a zone edge, in metres. */
const MARGIN = 0.35;

function zoneNamed(zones: readonly SafetyZone[], name: string): SafetyZone {
  const z = zones.find((zone) => zone.name === name && zone.kind === 'human');
  if (!z) throw new Error(`people: no human zone named "${name}"`);
  return z;
}

function freeAt(nav: NavGrid, x: number, z: number): boolean {
  const cx = Math.floor(x);
  const cy = Math.floor(z);
  return !nav.blocked.includes(cellKey({ x: cx, y: cy }, nav.width));
}

function pose(
  zone: SafetyZone,
  nav: NavGrid,
  taken: [number, number][],
  rng: Rng,
): { x: number; z: number; heading: number } {
  const r: Rect = zone.rects[0] ?? { x0: 0, z0: 0, x1: 1, z1: 1 };
  const along = r.x1 - r.x0 >= r.z1 - r.z0 ? Math.PI / 2 : 0;
  for (let attempt = 0; attempt < 40; attempt++) {
    const x = roundMm(rng.range(r.x0 + MARGIN, r.x1 - MARGIN));
    const z = roundMm(rng.range(r.z0 + MARGIN, r.z1 - MARGIN));
    if (!freeAt(nav, x, z)) continue;
    if (taken.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 1.2)) continue;
    // People mostly walk along a walkway, in either direction, with a little sway.
    const heading = roundMm(
      (along + (rng.chance(0.5) ? 0 : Math.PI) + rng.range(-0.3, 0.3) + 2 * Math.PI) %
        (2 * Math.PI),
    );
    return { x, z, heading };
  }
  // Fall back to the centre of the zone's first free cell; validation checks it is inside.
  const c =
    zone.cells.find((cell) => !nav.blocked.includes(cellKey(cell, nav.width))) ?? zone.cells[0];
  return { x: (c?.x ?? 0) + 0.5, z: (c?.y ?? 0) + 0.5, heading: along };
}

export function placePeople(
  spec: MapSpec,
  zones: readonly SafetyZone[],
  nav: NavGrid,
  rng: Rng,
): PeopleParts {
  const taken: [number, number][] = [];
  const people: Person[] = spec.people.people.map((p) => {
    const zone = zoneNamed(zones, p.zone);
    const at = pose(zone, nav, taken, rng.fork(`person:${p.name}`));
    taken.push([at.x, at.z]);
    return { id: toId(p.name), name: p.name, kind: 'person', ...at, zoneId: zone.id, role: p.role };
  });
  const forklifts: Forklift[] = spec.people.forklifts.map((f) => {
    const zone = zoneNamed(zones, f.zone);
    const at = pose(zone, nav, taken, rng.fork(`forklift:${f.name}`));
    taken.push([at.x, at.z]);
    return { id: toId(f.name), name: f.name, kind: 'forklift', ...at, zoneId: zone.id };
  });
  return { people, forklifts };
}
