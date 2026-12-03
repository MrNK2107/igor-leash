import * as THREE from 'three';
import type { Rect, SafetyZone, ZoneKind } from '../../../world';
import { addTo, Batch } from '../instances';
import { addOutline, addRectQuad, type PartContext } from './common';

export const ZONE_COLOUR: Readonly<Record<ZoneKind, string>> = {
  'no-go': '#ff4d4d',
  human: '#4d9fff',
  slow: '#ffcc33',
};

const Y_ZONE = 0.011;
const Y_EDGE = 0.013;

/** Floor rectangles of a zone: its rects, or one 1 x 1 m square per cell when it has none. */
export function zoneRects(z: SafetyZone): Rect[] {
  if (z.rects.length > 0) return z.rects;
  return z.cells.map((c) => ({ x0: c.x, z0: c.y, x1: c.x + 1, z1: c.y + 1 }));
}

/**
 * Safety zones as floor paint (layer "Safety zones"): a translucent tint per kind, diagonal
 * hatching for no-go and slow, and a solid edge line in the zone colour. Derived only from
 * `world.zones`, so what Leash checks is what is drawn.
 */
export function buildZones(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'zones';
  const tint = new Batch();
  const nogo = new Batch();
  const slow = new Batch();
  const edges = new Batch();
  for (const z of world.zones) {
    const colour = ZONE_COLOUR[z.kind];
    for (const r of zoneRects(z)) {
      addRectQuad(tint, r, Y_ZONE, colour);
      if (z.kind === 'no-go') addRectQuad(nogo, r, Y_ZONE, undefined);
      if (z.kind === 'slow') addRectQuad(slow, r, Y_ZONE, undefined);
      addOutline(edges, r, 0.09, Y_EDGE, colour);
    }
  }
  addTo(
    g,
    tint.build('zone-tint', geo.quad, mats.zoneFill, { renderOrder: 3 }),
    nogo.build('zone-hatch-nogo', geo.quad, mats.nogoHatch, { renderOrder: 4 }),
    slow.build('zone-hatch-slow', geo.quad, mats.slowHatch, { renderOrder: 4 }),
    edges.build('zone-edges', geo.quad, mats.zoneEdge, { renderOrder: 5 }),
  );
  return g;
}

/** Navigation grid layer: blocked planning cells and 1 m grid lines (off by default). */
export function buildNavGrid(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'nav-grid';
  const blocked = new Batch();
  const w = world.nav.width;
  for (const key of world.nav.blocked) {
    const x = key % w;
    const y = Math.floor(key / w);
    blocked.add(x + 0.5, 0.02, y + 0.5, 0.9, 1, 0.9);
  }
  const pts: number[] = [];
  for (let x = 0; x <= w; x++) pts.push(x, 0.022, 0, x, 0.022, world.nav.height);
  for (let y = 0; y <= world.nav.height; y++) pts.push(0, 0.022, y, w, 0.022, y);
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  ctx.owned.push(lg);
  const lines = new THREE.LineSegments(lg, mats.navLine);
  lines.name = 'nav-lines';
  addTo(g, blocked.build('nav-blocked', geo.quad, mats.navBlocked, { renderOrder: 6 }), lines);
  return g;
}
