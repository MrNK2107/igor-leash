import * as THREE from 'three';
import type { Facing, Wall } from '../../../world';
import { VIEW } from '../camera';
import { addTo, Batch } from '../instances';
import type { PartContext } from './common';

/** The yard and the ground around the building are 1.2 m below the floor: dock height. */
export const GROUND_Y = -1.2;
/** Walls facing the default camera are drawn cut down to this height (a section view). */
export const CUT_HEIGHT = 1.2;

const OUTWARD: Readonly<Record<Facing, [number, number]>> = {
  N: [0, -1],
  S: [0, 1],
  E: [1, 0],
  W: [-1, 0],
};

/** True for walls between the default camera and the floor: they are cut so the floor shows. */
export function isCutWall(side: Facing): boolean {
  const [ox, oz] = OUTWARD[side];
  return ox * Math.sin(VIEW.azimuth) + oz * Math.cos(VIEW.azimuth) > 0.2;
}

/**
 * Solid pieces of a wall: the wall is split at every opening edge; in each strip the vertical
 * intervals covered by openings are cut out. Returns [along0, along1, y0, y1] boxes.
 */
export function wallPieces(wall: Wall, height: number): [number, number, number, number][] {
  const length =
    wall.side === 'N' || wall.side === 'S'
      ? wall.rect.x1 - wall.rect.x0
      : wall.rect.z1 - wall.rect.z0;
  const cuts = new Set<number>([0, length]);
  for (const o of wall.openings) {
    cuts.add(Math.max(0, o.along));
    cuts.add(Math.min(length, o.along + o.width));
  }
  const xs = [...cuts].sort((a, b) => a - b);
  const out: [number, number, number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i] as number;
    const b = xs[i + 1] as number;
    if (b - a < 1e-6) continue;
    const mid = (a + b) / 2;
    const holes = wall.openings
      .filter((o) => o.along <= mid && mid <= o.along + o.width)
      .map((o) => [o.sill, o.sill + o.height] as [number, number])
      .sort((p, q) => p[0] - q[0]);
    let y = 0;
    for (const [h0, h1] of holes) {
      if (h0 > y) out.push([a, b, y, Math.min(h0, height)]);
      y = Math.max(y, h1);
      if (y >= height) break;
    }
    if (y < height) out.push([a, b, y, height]);
  }
  return out.filter((p) => p[3] - p[2] > 1e-6);
}

export function buildShell(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'shell';
  const W = world.size.width;
  const D = world.size.depth;

  // Floor slab: a box from the yard level up to the floor, concrete top, darker cut edges.
  // Three draw calls, not six: sides east and west, the top, then north and south. Box faces come
  // in the order +x -x +y -y +z -z (6 indices each); the underside is never seen and is dropped.
  const slabGeo = new THREE.BoxGeometry(1, 1, 1);
  slabGeo.clearGroups();
  slabGeo.addGroup(0, 12, 0);
  slabGeo.addGroup(12, 6, 1);
  slabGeo.addGroup(24, 12, 0);
  ctx.owned.push(slabGeo);
  const slab = new THREE.Mesh(slabGeo, [mats.slabEdge, mats.floor]);
  slab.name = 'floor';
  slab.scale.set(W, -GROUND_Y, D);
  slab.position.set(W / 2, GROUND_Y / 2, D / 2);
  slab.receiveShadow = true;
  g.add(slab);

  // Ground to the horizon and the yard asphalt (one quad each).
  const ground = new THREE.Mesh(geo.quad, mats.ground);
  ground.name = 'ground';
  ground.scale.set(600, 1, 600);
  ground.position.set(W / 2, GROUND_Y - 0.02, D / 2);
  ground.receiveShadow = true;
  const yard = new THREE.Mesh(geo.quad, mats.yard);
  yard.name = 'yard';
  const y = world.yard;
  yard.scale.set(y.x1 - y.x0 + 8, 1, y.z1 - y.z0 + 16);
  yard.position.set((y.x0 + y.x1) / 2 + 4, GROUND_Y, (y.z0 + y.z1) / 2);
  yard.receiveShadow = true;
  g.add(ground, yard);

  // Walls: insulated panels; walls facing the camera are cut to a section.
  const walls = new Batch();
  const glass = new Batch();
  for (const wall of world.walls) {
    const cut = isCutWall(wall.side);
    const height = cut ? CUT_HEIGHT : wall.height;
    const alongX = wall.side === 'N' || wall.side === 'S';
    const t = alongX ? wall.rect.z1 - wall.rect.z0 : wall.rect.x1 - wall.rect.x0;
    const c = alongX ? (wall.rect.z0 + wall.rect.z1) / 2 : (wall.rect.x0 + wall.rect.x1) / 2;
    const start = alongX ? wall.rect.x0 : wall.rect.z0;
    for (const [a, b, y0, y1] of wallPieces(wall, height)) {
      const mid = start + (a + b) / 2;
      const len = b - a;
      if (alongX) walls.add(mid, (y0 + y1) / 2, c, len, y1 - y0, t);
      else walls.add(c, (y0 + y1) / 2, mid, t, y1 - y0, len);
    }
    if (!cut) {
      for (const o of wall.openings) {
        if (o.kind !== 'window') continue;
        const mid = start + o.along + o.width / 2;
        const yc = o.sill + o.height / 2;
        if (alongX) glass.add(mid, yc, c, o.width, o.height, t * 0.4);
        else glass.add(c, yc, mid, t * 0.4, o.height, o.width);
      }
    }
  }
  addTo(
    g,
    walls.build('walls', geo.box, mats.wall, { castShadow: true, receiveShadow: true }),
    glass.build('windows', geo.box, mats.glass),
  );

  // Columns with yellow base guards.
  const cols = new Batch();
  const guards = new Batch();
  for (const c of world.columns) {
    cols.add(c.x, c.height / 2, c.z, c.size, c.height, c.size);
    guards.add(c.x, 0.5, c.z, c.size + 0.24, 1, c.size + 0.24);
  }
  addTo(
    g,
    cols.build('columns', geo.box, mats.column, { castShadow: true, receiveShadow: true }),
    guards.build('column-guards', geo.box, mats.guard),
  );

  // Roof trusses (Pratt: chords, verticals every 3 m, diagonals) and purlins between them.
  const steel = new Batch();
  const depth = 1.1;
  for (const t of world.trusses) {
    const len = t.x1 - t.x0;
    steel.add((t.x0 + t.x1) / 2, t.y, t.z, len, 0.1, 0.12);
    steel.add((t.x0 + t.x1) / 2, t.y + depth, t.z, len, 0.1, 0.12);
    const panels = Math.max(1, Math.round(len / 3));
    const step = len / panels;
    const diag = Math.hypot(step, depth);
    const ang = Math.atan2(depth, step);
    for (let i = 0; i <= panels; i++) {
      steel.add(t.x0 + i * step, t.y + depth / 2, t.z, 0.06, depth, 0.06);
      if (i < panels) {
        const sgn = i < panels / 2 ? 1 : -1;
        steel.add(
          t.x0 + (i + 0.5) * step,
          t.y + depth / 2,
          t.z,
          diag,
          0.045,
          0.045,
          0,
          undefined,
          0,
          sgn * ang,
        );
      }
    }
  }
  const top = (world.trusses[0]?.y ?? 10.8) + depth;
  // eaves girders along every column row carry the trusses, so no column ends in mid-air
  const rows = new Map<number, { x0: number; x1: number; h: number }>();
  for (const c of world.columns) {
    const r = rows.get(c.z) ?? { x0: c.x, x1: c.x, h: c.height };
    rows.set(c.z, { x0: Math.min(r.x0, c.x), x1: Math.max(r.x1, c.x), h: Math.max(r.h, c.height) });
  }
  for (const [z, r] of rows) steel.add(W / 2, r.h - 0.25, z, W, 0.5, 0.22);
  for (let x = 3; x < W; x += 6) steel.add(x, top + 0.08, D / 2, 0.07, 0.08, D);
  const overhead = new THREE.Group();
  overhead.name = 'overhead';
  g.add(overhead);
  addTo(overhead, steel.build('trusses', geo.box, mats.truss, { castShadow: false }));

  // High-bay fittings (emissive diffusers, no per-fitting lights) and the soft pools they throw.
  const lamps = new Batch();
  const pools = new Batch();
  for (const l of world.lights) {
    // seen from above the camera looks at the lit diffuser, not a dark housing
    lamps.add(l.x, l.y, l.z, 1.4, 0.05, 0.22);
    pools.add(l.x, 0.012, l.z, 7.5, 1, 7.5);
  }
  addTo(overhead, lamps.build('lamps', geo.box, mats.lamp));
  addTo(g, pools.build('light-pools', geo.quad, mats.pool, { renderOrder: 1 }));
  return g;
}
