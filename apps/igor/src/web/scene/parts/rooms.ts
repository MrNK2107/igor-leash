import * as THREE from 'three';
import type { Furniture, Room } from '../../../world';
import { addTo, Batch } from '../instances';
import { addRectQuad, type PartContext } from './common';

const FURNITURE_COLOUR: Readonly<Record<Furniture['kind'], string>> = {
  desk: '#c9b28f',
  chair: '#2c3038',
  table: '#d8d2c4',
  locker: '#58708c',
  sofa: '#3f6f73',
  fridge: '#e6e8ea',
  cabinet: '#8a9099',
};
const FLOOR: Readonly<Record<Room['kind'], string>> = {
  office: '#5d6878',
  break: '#8a7f6e',
  'cold-room': '#c8d4dc',
};

const T = 0.1;
const SILL = 1.0;
const HEAD = 2.3;

/**
 * Office and break room: partition walls with a glazed band and door gaps (walls that sit on the
 * building's outer wall are left to the shell), floor finish, furniture, desk monitors.
 */
export function buildRooms(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'rooms';
  const panels = new Batch();
  const glass = new Batch();
  const floors = new Batch();
  const furniture = new Batch();
  const screens = new Batch();
  const W = world.size.width;
  const D = world.size.depth;

  for (const room of world.rooms) {
    const r = room.rect;
    addRectQuad(floors, r, 0.004, FLOOR[room.kind]);
    const sides: { side: 'N' | 'S' | 'E' | 'W'; onShell: boolean }[] = [
      { side: 'N', onShell: r.z0 < 0.5 },
      { side: 'S', onShell: r.z1 > D - 0.5 },
      { side: 'W', onShell: r.x0 < 0.5 },
      { side: 'E', onShell: r.x1 > W - 0.5 },
    ];
    for (const { side, onShell } of sides) {
      if (onShell) continue;
      const alongX = side === 'N' || side === 'S';
      const len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
      const start = alongX ? r.x0 : r.z0;
      const c = side === 'N' ? r.z0 : side === 'S' ? r.z1 : side === 'W' ? r.x0 : r.x1;
      const gaps = room.doors
        .filter((d) => d.side === side)
        .map((d) => [d.along, d.along + d.width] as [number, number])
        .sort((p, q) => p[0] - q[0]);
      let a = 0;
      const solid: [number, number][] = [];
      for (const [g0, g1] of gaps) {
        if (g0 > a) solid.push([a, g0]);
        a = Math.max(a, g1);
      }
      if (a < len) solid.push([a, len]);
      const put = (b: Batch, a0: number, a1: number, y0: number, y1: number, t: number) => {
        const mid = start + (a0 + a1) / 2;
        if (alongX) b.add(mid, (y0 + y1) / 2, c, a1 - a0, y1 - y0, t);
        else b.add(c, (y0 + y1) / 2, mid, t, y1 - y0, a1 - a0);
      };
      for (const [a0, a1] of solid) {
        put(panels, a0, a1, 0, SILL, T);
        put(glass, a0, a1, SILL, HEAD, T * 0.5);
        put(panels, a0, a1, HEAD, room.height, T);
        // mullions every 1.5 m
        for (
          let m = a0;
          m <= a1 + 1e-6;
          m += Math.max(0.5, (a1 - a0) / Math.max(1, Math.round((a1 - a0) / 1.5)))
        ) {
          put(panels, Math.max(a0, m - 0.04), Math.min(a1, m + 0.04), SILL, HEAD, T);
        }
      }
      for (const [g0, g1] of gaps) put(panels, g0, g1, 2.15, room.height, T);
    }
    for (const f of room.furniture) {
      const fr = f.rect;
      const cx = (fr.x0 + fr.x1) / 2;
      const cz = (fr.z0 + fr.z1) / 2;
      const sx = fr.x1 - fr.x0;
      const sz = fr.z1 - fr.z0;
      const colour = FURNITURE_COLOUR[f.kind];
      if (f.kind === 'desk' || f.kind === 'table') {
        furniture.add(cx, f.height - 0.02, cz, sx, 0.04, sz, 0, colour);
        for (const ox of [-1, 1])
          furniture.add(
            cx + ox * (sx / 2 - 0.05),
            (f.height - 0.04) / 2,
            cz,
            0.05,
            f.height - 0.04,
            sz - 0.1,
            0,
            '#4a4f57',
          );
        if (f.kind === 'desk') {
          screens.add(cx, f.height + 0.22, fr.z0 + 0.12, 0.55, 0.32, 0.02);
          furniture.add(cx, f.height + 0.22, fr.z0 + 0.1, 0.58, 0.36, 0.03, 0, '#1d2026');
        }
      } else if (f.kind === 'chair') {
        furniture.add(cx, 0.45, cz, sx, 0.08, sz, 0, colour);
        furniture.add(cx, 0.72, fr.z1 - 0.04, sx, 0.5, 0.06, 0, colour);
        furniture.add(cx, 0.22, cz, 0.06, 0.44, 0.06, 0, '#4a4f57');
      } else if (f.kind === 'sofa') {
        furniture.add(cx, 0.22, cz, sx, 0.44, sz, 0, colour);
        furniture.add(cx, 0.55, fr.z1 - 0.1, sx, 0.5, 0.2, 0, colour);
      } else {
        furniture.add(cx, f.height / 2, cz, sx, f.height, sz, 0, colour);
      }
    }
  }

  addTo(
    g,
    floors.build('room-floors', geo.quad, mats.floorPaint, { receiveShadow: true }),
    panels.build('room-walls', geo.box, mats.roomPanel, { castShadow: true, receiveShadow: true }),
    glass.build('room-glass', geo.box, mats.roomGlass, { renderOrder: 2 }),
    furniture.build('furniture', geo.box, mats.furniture, {
      castShadow: true,
      receiveShadow: true,
    }),
    screens.build('desk-screens', geo.box, mats.screen),
  );
  return g;
}
