import * as THREE from 'three';
import { hash01 } from '../coords';
import { addTo, Batch } from '../instances';
import { CARTON_TINTS, type PartContext } from './common';

/**
 * Packing area: roller conveyors (side rails, legs, rollers, drive unit, cartons riding on them)
 * and packing workstations (bench, legs, monitor on a post, carton stock, overhead light bar).
 */
export function buildPacking(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'packing';
  const frame = new Batch();
  const rollers = new Batch();
  const benches = new Batch();
  const screens = new Batch();
  const cartons = new Batch();

  for (const c of world.conveyors) {
    const alongX = c.dir === 'E' || c.dir === 'W';
    const len = alongX ? c.rect.x1 - c.rect.x0 : c.rect.z1 - c.rect.z0;
    const wid = alongX ? c.rect.z1 - c.rect.z0 : c.rect.x1 - c.rect.x0;
    const a0 = alongX ? c.rect.x0 : c.rect.z0;
    const mid = alongX ? (c.rect.z0 + c.rect.z1) / 2 : (c.rect.x0 + c.rect.x1) / 2;
    const at = (a: number, w: number): [number, number] => (alongX ? [a, mid + w] : [mid + w, a]);
    const yaw = alongX ? 0 : Math.PI / 2;
    const h = c.height;
    for (const s of [-1, 1]) {
      const [x, z] = at(a0 + len / 2, s * (wid / 2 - 0.04));
      frame.add(x, h - 0.02, z, len, 0.14, 0.06, yaw);
      for (let a = 0.3; a < len; a += 2) {
        const [lx, lz] = at(a0 + a, s * (wid / 2 - 0.06));
        frame.add(lx, (h - 0.1) / 2, lz, 0.06, h - 0.1, 0.06, yaw);
      }
    }
    for (let a = 0.3; a < len; a += 2) {
      const [x, z] = at(a0 + a, 0);
      frame.add(x, 0.25, z, 0.05, 0.05, wid - 0.12, yaw);
    }
    // drive unit under the head end
    const head = c.dir === 'E' || c.dir === 'S' ? a0 + len - 0.6 : a0 + 0.6;
    const [hx, hz] = at(head, 0);
    frame.add(hx, h - 0.35, hz, 0.5, 0.3, wid - 0.15, yaw);
    for (let a = 0.06; a < len; a += 0.1) {
      const [x, z] = at(a0 + a, 0);
      rollers.add(x, h - 0.03, z, 0.05, 0.05, wid - 0.14, yaw);
    }
    // cartons riding the line, spaced by a stable hash
    let a = 0.6;
    let k = 0;
    while (a < len - 0.4) {
      const r = hash01(`${c.id}-${k}`);
      const cl = 0.3 + r * 0.2;
      const ch = 0.18 + r * 0.2;
      const [x, z] = at(a0 + a, (r - 0.5) * 0.1);
      cartons.add(
        x,
        h + 0.01 + ch / 2,
        z,
        cl,
        ch,
        Math.min(wid - 0.2, 0.32 + r * 0.15),
        yaw + (r - 0.5) * 0.2,
        CARTON_TINTS[k % CARTON_TINTS.length],
      );
      a += 1.1 + r * 1.4;
      k++;
    }
  }

  for (const w of world.workstations) {
    const r = w.rect;
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    const sx = r.x1 - r.x0;
    const sz = r.z1 - r.z0;
    benches.add(cx, 0.88, cz, sx, 0.05, sz);
    for (const ox of [-1, 1]) {
      for (const oz of [-1, 1]) {
        frame.add(cx + ox * (sx / 2 - 0.06), 0.43, cz + oz * (sz / 2 - 0.06), 0.05, 0.86, 0.05);
      }
    }
    // shelf under the bench, carton stock, a post with a monitor and a light bar above
    benches.add(cx, 0.25, cz, sx - 0.1, 0.03, sz - 0.1);
    const towardsStand = w.stand.z0 >= r.z1 ? 1 : -1;
    const backZ = cz - towardsStand * (sz / 2 - 0.05);
    frame.add(cx + sx / 2 - 0.15, 1.35, backZ, 0.05, 0.9, 0.05);
    frame.add(cx, 1.95, backZ, sx, 0.05, 0.05);
    screens.add(cx + sx / 2 - 0.15, 1.35, backZ + towardsStand * 0.04, 0.48, 0.3, 0.02);
    benches.add(cx + sx / 2 - 0.15, 1.35, backZ + towardsStand * 0.015, 0.52, 0.34, 0.03);
    for (let i = 0; i < 3; i++) {
      cartons.add(
        cx - sx / 2 + 0.3,
        0.91 + 0.12 + i * 0.24,
        cz,
        0.42,
        0.22,
        0.32,
        0.05 * i,
        CARTON_TINTS[i],
      );
    }
    cartons.add(cx - 0.1, 0.36, cz, 0.6, 0.2, 0.4, 0, CARTON_TINTS[3]);
  }

  // roller: unit cylinder with its axis along local Z (across the belt)
  const roller = new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateX(Math.PI / 2);
  ctx.owned.push(roller);
  addTo(
    g,
    frame.build('conveyor-frames', geo.box, mats.conveyor, { castShadow: true }),
    rollers.build('conveyor-rollers', roller, mats.roller),
    benches.build('workstation-benches', geo.box, mats.bench, {
      castShadow: true,
      receiveShadow: true,
    }),
    screens.build('workstation-screens', geo.box, mats.screen),
    cartons.build('packing-cartons', geo.box, mats.carton, { castShadow: true }),
  );
  return g;
}
