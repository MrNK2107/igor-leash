/*
 * Floor markings, derived from the layout: walkways and zebra crossings, hatched dock edges and
 * slow areas, stop lines at aisle mouths, staging lane outlines, traffic-lane edges, centre lines
 * and arrows, and charger bay lines.
 */

import { roundMm } from '../geom';
import type { MapSpec } from '../layout';
import { toId } from '../names';
import type { Aisle, Charger, DockDoor, Facing, Marking, Rect, StagingLane } from '../types';

export interface MarkingInputs {
  aisles: Aisle[];
  docks: DockDoor[];
  staging: StagingLane[];
  chargers: Charger[];
}

const LINE = 0.12;

/** Two lines along the long edges of a rectangle. */
function longEdges(r: Rect): [[number, number], [number, number]][] {
  const wide = r.x1 - r.x0 >= r.z1 - r.z0;
  return wide
    ? [
        [
          [r.x0, r.z0],
          [r.x1, r.z0],
        ],
        [
          [r.x0, r.z1],
          [r.x1, r.z1],
        ],
      ]
    : [
        [
          [r.x0, r.z0],
          [r.x0, r.z1],
        ],
        [
          [r.x1, r.z0],
          [r.x1, r.z1],
        ],
      ];
}

function isPickEndSouth(a: Aisle): boolean {
  return a.pickCell.y + 1 >= a.rect.z1;
}

export function buildMarkings(spec: MapSpec, parts: MarkingInputs): Marking[] {
  const out: Marking[] = [];

  for (const w of spec.walkways)
    out.push({ id: toId(w.name), kind: 'walkway', name: w.name, rect: w.rect });
  for (const r of spec.rooms) {
    if (r.entrance) {
      out.push({
        id: toId(r.entrance.name),
        kind: 'walkway',
        name: r.entrance.name,
        rect: r.entrance.rect,
      });
    }
  }
  for (const c of spec.crossings) {
    out.push({ id: toId(c.name), kind: 'crossing', name: c.name, rect: c.rect, facing: c.facing });
  }

  for (const d of parts.docks)
    out.push({ id: `${d.id}-hatch`, kind: 'hatch', rect: d.apron, color: 'red' });
  for (const s of spec.slow)
    out.push({ id: `${toId(s.name)}-hatch`, kind: 'hatch', rect: s.rect, color: 'yellow' });

  for (const a of parts.aisles) {
    const z = isPickEndSouth(a) ? a.rect.z1 : a.rect.z0;
    out.push({ id: `${a.id}-stop`, kind: 'stop', from: [a.rect.x0, z], to: [a.rect.x1, z] });
  }

  for (const lane of parts.staging) {
    longEdges(lane.rect).forEach(([from, to], i) => {
      out.push({
        id: `${lane.id}-line-${i + 1}`,
        kind: 'line',
        from,
        to,
        width: LINE,
        color: 'white',
        dashed: false,
      });
    });
  }

  for (const lane of spec.lanes) {
    const id = toId(lane.name);
    const r = lane.rect;
    const wide = r.x1 - r.x0 >= r.z1 - r.z0;
    let n = 0;
    for (const [from, to] of longEdges(r)) {
      out.push({
        id: `${id}-line-${++n}`,
        kind: 'line',
        from,
        to,
        width: LINE * 1.25,
        color: 'yellow',
        dashed: false,
      });
    }
    if (lane.centreLine) {
      const mid = wide ? roundMm((r.z0 + r.z1) / 2) : roundMm((r.x0 + r.x1) / 2);
      const from: [number, number] = wide ? [r.x0, mid] : [mid, r.z0];
      const to: [number, number] = wide ? [r.x1, mid] : [mid, r.z1];
      out.push({
        id: `${id}-centre-line`,
        kind: 'line',
        from,
        to,
        width: LINE,
        color: 'white',
        dashed: true,
      });
    }
    let k = 0;
    for (const row of lane.arrows) {
      const start = wide ? r.x0 : r.z0;
      const end = wide ? r.x1 : r.z1;
      for (let p = start + row.spacing / 2; p < end; p += row.spacing) {
        const x = wide ? roundMm(p) : roundMm(r.x0 + row.offset);
        const z = wide ? roundMm(r.z0 + row.offset) : roundMm(p);
        out.push({ id: `${id}-arrow-${++k}`, kind: 'arrow', x, z, facing: row.facing as Facing });
      }
    }
  }

  for (const c of parts.chargers) {
    const z0 = c.cell.y;
    const z1 = c.cell.y + 1;
    out.push({
      id: `${c.id}-bay-1`,
      kind: 'line',
      from: [c.cell.x, z0],
      to: [c.cell.x, z1],
      width: LINE,
      color: 'white',
      dashed: false,
    });
    out.push({
      id: `${c.id}-bay-2`,
      kind: 'line',
      from: [c.cell.x + 1, z0],
      to: [c.cell.x + 1, z1],
      width: LINE,
      color: 'white',
      dashed: false,
    });
  }

  return out;
}
