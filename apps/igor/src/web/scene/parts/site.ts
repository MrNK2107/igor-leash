import * as THREE from 'three';
import { addTo, Batch } from '../instances';
import { hash01 } from '../coords';
import { addStrip, type PartContext } from './common';
import { GROUND_Y } from './shell';

const CAR_COLOURS = ['#c9ccd1', '#2b2f36', '#7d1f1f', '#1e3a5f', '#8a8f96', '#e8e8e4', '#3d4a3a'];

/**
 * The site round the building so the stage is never an empty void: paved apron, a staff car park
 * with bays and parked cars, a perimeter fence with a gate by the yard, and yard lights that
 * throw soft pools on the paving. Decorative only (outside the planning grid), all instanced.
 */
export function buildSite(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'site';
  const W = world.size.width;
  const D = world.size.depth;
  const yard = world.yard;
  const own = {
    paving: new THREE.MeshStandardMaterial({ color: '#3a3d42', roughness: 0.95 }),
    verge: new THREE.MeshStandardMaterial({ color: '#232b25', roughness: 1 }),
    fence: new THREE.MeshStandardMaterial({ color: '#6b747e', roughness: 0.5, metalness: 0.6 }),
    mesh: new THREE.MeshStandardMaterial({
      color: '#8a939d',
      roughness: 0.6,
      metalness: 0.4,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
    car: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.45 }),
    head: new THREE.MeshBasicMaterial({ color: '#fff0d4', toneMapped: false }),
  };
  g.userData.dispose = () => {
    for (const m of Object.values(own)) m.dispose();
  };

  // fence line: round the building, the car park and the truck yard
  const fx0 = -9;
  const fz0 = -8;
  const fx1 = Math.max(W, yard.x1) + 10;
  const fz1 = D + 15;

  const paving = new Batch();
  const verge = new Batch();
  // verge beyond the fence (a large quad), paving inside it, around the building and yard
  verge.add((fx0 + fx1) / 2, GROUND_Y - 0.01, (fz0 + fz1) / 2, fx1 - fx0 + 80, 1, fz1 - fz0 + 80);
  paving.add((fx0 + fx1) / 2, GROUND_Y - 0.005, (fz0 + fz1) / 2, fx1 - fx0, 1, fz1 - fz0);

  // staff car park south of the building: two rows of bays and parked cars
  const bays = new Batch();
  const bodies = new Batch();
  const cabins = new Batch();
  const parkX0 = 4;
  const parkX1 = Math.min(W - 20, 46);
  for (const [row, z0] of [
    [0, D + 3],
    [1, D + 9],
  ] as const) {
    for (let x = parkX0, k = 0; x + 2.5 <= parkX1; x += 2.6, k++) {
      addStrip(bays, x, z0, x, z0 + 5, 0.1, GROUND_Y + 0.01, '#d9d9d2');
      const h = hash01(`car-${row}-${k}`);
      if (h < 0.35) continue;
      const colour = CAR_COLOURS[Math.floor(h * 97) % CAR_COLOURS.length];
      const cz = z0 + 2.5;
      bodies.add(x + 1.3, GROUND_Y + 0.45, cz, 1.8, 0.7, 4.3, 0, colour);
      cabins.add(
        x + 1.3,
        GROUND_Y + 1.05,
        cz + (row === 0 ? 0.2 : -0.2),
        1.6,
        0.55,
        2.3,
        0,
        colour,
      );
    }
    addStrip(
      bays,
      parkX0,
      z0 + (row === 0 ? 5 : 0),
      parkX1,
      z0 + (row === 0 ? 5 : 0),
      0.1,
      GROUND_Y + 0.01,
      '#d9d9d2',
    );
  }

  // fence posts every 3 m with mesh panels between them; a gate gap where trucks enter the yard
  const posts = new Batch();
  const panels = new Batch();
  const gateZ0 = yard.z1 + 2;
  const gateZ1 = gateZ0 + 9;
  const side = (x0: number, z0: number, x1: number, z1: number, gap?: [number, number]) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 3));
    const yaw = Math.atan2(-(z1 - z0), x1 - x0);
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      const ax = x0 + (x1 - x0) * t0;
      const az = z0 + (z1 - z0) * t0;
      const bx = x0 + (x1 - x0) * t1;
      const bz = z0 + (z1 - z0) * t1;
      const mz = (az + bz) / 2;
      if (gap !== undefined && mz > gap[0] && mz < gap[1]) continue;
      posts.add(ax, GROUND_Y + 1.1, az, 0.08, 2.2, 0.08);
      panels.add((ax + bx) / 2, GROUND_Y + 1.05, (az + bz) / 2, len / n, 2, 0.03, yaw);
    }
  };
  side(fx0, fz0, fx1, fz0);
  side(fx0, fz1, fx1, fz1);
  side(fx0, fz0, fx0, fz1);
  side(fx1, fz0, fx1, fz1, [gateZ0, gateZ1]);

  // yard and car-park lights: pole, head, and a warm pool on the paving
  const poles = new Batch();
  const heads = new Batch();
  const pools = new Batch();
  const light = (x: number, z: number) => {
    poles.add(x, GROUND_Y + 4, z, 0.16, 8, 0.16);
    heads.add(x, GROUND_Y + 8, z, 0.9, 0.12, 0.35);
    pools.add(x, GROUND_Y + 0.02, z, 14, 1, 14);
  };
  for (let x = 8; x < parkX1; x += 18) light(x, D + 8);
  for (let z = 6; z < yard.z1; z += 16) light(yard.x1 + 4, z);
  for (let x = 10; x < W; x += 22) light(x, fz0 + 3);
  for (let z = 10; z < D; z += 20) light(fx0 + 3, z);

  addTo(
    g,
    verge.build('site-verge', geo.quad, own.verge, { receiveShadow: true }),
    paving.build('site-paving', geo.quad, own.paving, { receiveShadow: true }),
    bays.build('car-park-lines', geo.quad, mats.linePaint, { receiveShadow: true }),
    bodies.build('cars', geo.box, own.car, { castShadow: true }),
    cabins.build('car-cabins', geo.box, own.car, { castShadow: true }),
    posts.build('fence-posts', geo.box, own.fence),
    panels.build('fence-panels', geo.box, own.mesh),
    poles.build('light-poles', geo.box, own.fence, { castShadow: true }),
    heads.build('light-heads', geo.box, own.head),
    pools.build('yard-light-pools', geo.quad, mats.pool, { renderOrder: 1 }),
  );
  return g;
}
