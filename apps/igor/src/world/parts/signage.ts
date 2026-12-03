/* Signs: aisle headers, dock numbers, pedestrian and forklift warnings, area and room names. */

import { rectCentre, roundMm } from '../geom';
import type { MapSpec } from '../layout';
import { toId } from '../names';
import type { Aisle, Area, Charger, DockDoor, Facing, Room, Sign } from '../types';

export interface SignInputs {
  aisles: Aisle[];
  docks: DockDoor[];
  chargers: Charger[];
  rooms: Room[];
  areas: Area[];
}

const OPPOSITE: Record<Facing, Facing> = { N: 'S', S: 'N', E: 'W', W: 'E' };

function sign(
  name: string,
  x: number,
  z: number,
  y: number,
  facing: Facing,
  text: string,
  style: Sign['style'],
): Sign {
  return {
    id: `sign-${toId(name)}`,
    name: `${name} sign`,
    kind: 'sign',
    x: roundMm(x),
    z: roundMm(z),
    y,
    facing,
    text,
    style,
  };
}

export function buildSigns(spec: MapSpec, p: SignInputs): Sign[] {
  const signs: Sign[] = [];
  for (const a of p.aisles) {
    const south = a.pickCell.y + 1 >= a.rect.z1;
    const [cx] = rectCentre(a.rect);
    const top = Math.max(...spec.racking.flatMap((b) => b.levels)) + 1.6;
    signs.push(
      sign(
        a.name,
        cx,
        south ? a.rect.z1 : a.rect.z0,
        roundMm(top),
        south ? 'S' : 'N',
        a.name.replace('Aisle ', ''),
        'aisle',
      ),
    );
  }
  for (const d of p.docks) {
    const [cx, cz] = rectCentre(d.doorRect);
    const inward = OPPOSITE[d.facing];
    const off = 0.4;
    const x = inward === 'W' ? cx - off : inward === 'E' ? cx + off : cx;
    const z = inward === 'N' ? cz - off : inward === 'S' ? cz + off : cz;
    const height = spec.docks.find((b) => b.side === d.facing)?.doorHeight ?? 3;
    signs.push(sign(d.name, x, z, roundMm(height + 0.6), inward, String(d.number), 'dock'));
  }
  for (const w of spec.walkways) {
    const wide = w.rect.x1 - w.rect.x0 >= w.rect.z1 - w.rect.z0;
    const x = wide ? w.rect.x0 + 0.5 : (w.rect.x0 + w.rect.x1) / 2;
    const z = wide ? (w.rect.z0 + w.rect.z1) / 2 : w.rect.z1 - 0.5;
    signs.push(sign(w.name, x, z, 2.2, wide ? 'E' : 'S', 'Pedestrians only', 'warning'));
  }
  for (const c of spec.crossings) {
    const [x, z] = rectCentre(c.rect);
    signs.push(sign(c.name, x, z, 2.2, c.facing, 'Look out for robots', 'warning'));
  }
  for (const b of spec.bulk) {
    signs.push(
      sign(
        b.name,
        b.rect.x0 + 1,
        b.rect.z0 + 0.3,
        2.6,
        'N',
        'Forklift area: keep clear',
        'warning',
      ),
    );
  }
  const firstCharger = p.chargers[0];
  if (firstCharger) {
    signs.push(
      sign(
        'Charging',
        firstCharger.cell.x + 0.5,
        firstCharger.cell.y + 0.2,
        2.4,
        OPPOSITE[firstCharger.facing],
        'Robot charging',
        'info',
      ),
    );
  }
  for (const a of p.areas.filter((area) => area.kind === 'packing')) {
    const [x, z] = rectCentre(a.rect);
    signs.push(sign(a.name, x, z, 5.5, 'W', a.name, 'info'));
  }
  for (const r of p.rooms) {
    const door = r.doors[0];
    const [cx] = rectCentre(r.rect);
    const x =
      door && (door.side === 'N' || door.side === 'S')
        ? r.rect.x0 + door.along + door.width / 2
        : cx;
    const z = door?.side === 'S' ? r.rect.z1 : r.rect.z0;
    signs.push(sign(r.name, x, z, 2.6, door?.side ?? 'N', r.name, 'info'));
  }
  return signs;
}
