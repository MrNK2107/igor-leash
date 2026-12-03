import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rect, World } from '../../../world';
import { Batch, type UnitGeometries } from '../instances';
import type { Materials } from '../materials';

/** What every part builder gets: the World, shared materials and unit geometries. */
export interface PartContext {
  world: World;
  mats: Materials;
  geo: UnitGeometries;
  /** Loads outside the racking (staging lanes, bulk store, forks, incidents): one mesh each. */
  loads: LoadBatches;
  /** Geometries created by builders, disposed with the scene. */
  owned: THREE.BufferGeometry[];
}

export interface LoadBatches {
  pallets: Batch;
  wrapped: Batch;
  cartons: Batch;
}

export const newLoads = (): LoadBatches => ({
  pallets: new Batch(),
  wrapped: new Batch(),
  cartons: new Batch(),
});

/** Stretch-wrapped goods: white film, kraft, grey, blue film, green, black film. */
export const WRAP_TINTS = [
  '#e9ecef',
  '#c49a64',
  '#9aa3ad',
  '#7da2c9',
  '#8fb08a',
  '#4a4e55',
  '#d8c27a',
];
export const CARTON_TINTS = ['#b8875a', '#a67a4f', '#c9a070', '#9c7246', '#d1ad80'];

/**
 * A pallet as one geometry (1 x 0.144 x 1 at scale 1, sized per instance): a top deck on three
 * runner blocks, so racks read as pallets rather than boxes.
 */
export function palletGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // 48 triangles: thousands of pallets stay inside the triangle budget
  parts.push(new THREE.BoxGeometry(1, 0.03, 1).translate(0, 0.129, 0));
  for (const x of [-0.42, 0, 0.42]) {
    parts.push(new THREE.BoxGeometry(0.14, 0.114, 1).translate(x, 0.057, 0));
  }
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return g;
}

/**
 * One pallet with its load, standing at (x, y, z). `alongX` is the pallet's long side direction.
 * `fill` 0..1 sets the load height up to `maxHeight`; `kind` picks wrapped goods or cartons.
 */
export function addPalletLoad(
  b: LoadBatches,
  x: number,
  y: number,
  z: number,
  lenAlong: number,
  depth: number,
  alongX: boolean,
  fill: number,
  tint: number,
  kind: 'pallet' | 'boxes',
  maxHeight: number,
): void {
  const sx = alongX ? lenAlong : depth;
  const sz = alongX ? depth : lenAlong;
  b.pallets.add(x, y, z, sx, 1, sz);
  const top = y + 0.144;
  const h = Math.max(0.25, Math.min(maxHeight, 0.3 + fill * (maxHeight - 0.3)));
  if (kind === 'pallet') {
    b.wrapped.add(
      x,
      top + h / 2,
      z,
      sx * 0.96,
      h,
      sz * 0.96,
      0,
      WRAP_TINTS[tint % WRAP_TINTS.length],
    );
    return;
  }
  // cartons: 2 x 2 columns, one or two layers
  const layers = h > 0.7 ? 2 : 1;
  const ch = Math.min(0.55, h / layers);
  for (let l = 0; l < layers; l++) {
    for (let i = 0; i < 4; i++) {
      if (l === 1 && i === (tint + 1) % 4) continue;
      const ox = (i % 2 === 0 ? -0.25 : 0.25) * sx;
      const oz = (i < 2 ? -0.25 : 0.25) * sz;
      b.cartons.add(
        x + ox,
        top + ch * l + ch / 2,
        z + oz,
        sx * 0.47,
        ch * 0.97,
        sz * 0.47,
        0,
        CARTON_TINTS[(tint + i + l) % CARTON_TINTS.length],
      );
    }
  }
}

/** A flat floor quad covering a rect at height y. */
export function addRectQuad(b: Batch, r: Rect, y: number, colour?: THREE.ColorRepresentation) {
  b.add((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2, r.x1 - r.x0, 1, r.z1 - r.z0, 0, colour);
}

/** A flat strip of paint from (x0, z0) to (x1, z1) of a given width. */
export function addStrip(
  b: Batch,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  width: number,
  y: number,
  colour?: THREE.ColorRepresentation,
) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 1e-6) return;
  b.add((x0 + x1) / 2, y, (z0 + z1) / 2, len, 1, width, Math.atan2(-(z1 - z0), x1 - x0), colour);
}

/** Four strips around a rect (inside its edge). */
export function addOutline(
  b: Batch,
  r: Rect,
  width: number,
  y: number,
  colour?: THREE.ColorRepresentation,
) {
  const h = width / 2;
  addStrip(b, r.x0, r.z0 + h, r.x1, r.z0 + h, width, y, colour);
  addStrip(b, r.x0, r.z1 - h, r.x1, r.z1 - h, width, y, colour);
  addStrip(b, r.x0 + h, r.z0 + width, r.x0 + h, r.z1 - width, width, y, colour);
  addStrip(b, r.x1 - h, r.z0 + width, r.x1 - h, r.z1 - width, width, y, colour);
}
