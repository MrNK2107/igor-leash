import * as THREE from 'three';
import type { DockDoor, Facing } from '../../../world';
import { yawOfFacing } from '../coords';
import { addTo, Batch } from '../instances';
import { addPalletLoad, addStrip, type PartContext } from './common';
import { GROUND_Y } from './shell';

/** Trailer liveries: fleet white, haulier red, navy, forest green, silver, curtain yellow. */
const LIVERY = ['#e8eaec', '#b8322a', '#22406e', '#2f6a44', '#9ea6ae', '#d6a21e'];
const CAB = ['#c0392b', '#e8eaec', '#1f4f8f', '#2d2f33', '#d98c1a', '#3c7d5a'];

const DOOR_HEIGHT = 3.6;
const TRAILER_WIDTH = 2.55;
const TRAILER_HEIGHT = 2.8;

/** Unit vector from the building towards the yard, and its perpendicular (along the wall). */
function axes(f: Facing): { out: [number, number]; side: [number, number] } {
  switch (f) {
    case 'E':
      return { out: [1, 0], side: [0, 1] };
    case 'W':
      return { out: [-1, 0], side: [0, 1] };
    case 'N':
      return { out: [0, -1], side: [1, 0] };
    case 'S':
      return { out: [0, 1], side: [1, 0] };
  }
}

/**
 * Dock doors (steel portal, shelter, bumpers, leveller, roller door rolled up or down), trailers
 * backed onto the bumpers with their deck at floor height, tractor units, and yard bay lines.
 * Everything is placed in a dock-local frame (u = out towards the yard, v = along the wall).
 */
export function buildDocks(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'docks';
  const steel = new Batch();
  const rubber = new Batch();
  const levellers = new Batch();
  const doors = new Batch();
  const drums = new Batch();
  const trailers = new Batch();
  const chassis = new Batch();
  const tyres = new Batch();
  const cabs = new Batch();
  const cabGlass = new Batch();
  const yardPaint = new Batch();

  for (const d of world.docks) dock(d);

  function dock(d: DockDoor) {
    const { out, side } = axes(d.facing);
    const r = d.doorRect;
    // the outer face of the wall and the door centre along the wall
    const u0 = d.facing === 'E' ? r.x1 : d.facing === 'W' ? r.x0 : d.facing === 'S' ? r.z1 : r.z0;
    const wallIn =
      d.facing === 'E' ? r.x0 : d.facing === 'W' ? r.x1 : d.facing === 'S' ? r.z0 : r.z1;
    const vMid = side[0] !== 0 ? (r.x0 + r.x1) / 2 : (r.z0 + r.z1) / 2;
    const width = side[0] !== 0 ? r.x1 - r.x0 : r.z1 - r.z0;
    const yaw = yawOfFacing(d.facing);
    // point at distance u from the outer wall face (positive = towards the yard) and v along it
    const P = (u: number, v: number): [number, number] =>
      out[0] !== 0 ? [u0 + u * out[0], vMid + v * side[1]] : [vMid + v * side[0], u0 + u * out[1]];
    const box = (
      b: Batch,
      u: number,
      y: number,
      v: number,
      lu: number,
      ly: number,
      lv: number,
      colour?: string,
    ) => {
      const [x, z] = P(u, v);
      b.add(x, y, z, lu, ly, lv, yaw, colour);
    };
    const inside = Math.abs(u0 - wallIn);

    // steel portal frame through the (cut) wall, dock shelter pads outside, bumpers below
    for (const s of [-1, 1]) {
      box(
        steel,
        -inside / 2,
        DOOR_HEIGHT / 2,
        s * (width / 2 + 0.08),
        inside + 0.1,
        DOOR_HEIGHT,
        0.16,
      );
      box(rubber, 0.3, DOOR_HEIGHT / 2 + 0.1, s * (width / 2 + 0.2), 0.6, DOOR_HEIGHT + 0.2, 0.34);
      box(rubber, 0.08, -0.45, s * (width / 2 - 0.35), 0.16, 0.4, 0.3);
    }
    box(steel, -inside / 2, DOOR_HEIGHT + 0.1, 0, inside + 0.1, 0.2, width + 0.32);
    box(rubber, 0.3, DOOR_HEIGHT + 0.35, 0, 0.6, 0.5, width + 0.74);
    // dock wall below the floor line (concrete face of the dock), slightly darker steel edge
    box(steel, 0.02, -0.04, 0, 0.04, 0.08, width);

    // leveller plate on the apron, with a yellow lip edge
    const a = d.apron;
    const apronDepth = out[0] !== 0 ? a.x1 - a.x0 : a.z1 - a.z0;
    const lev = Math.min(2.4, apronDepth - 0.4);
    box(levellers, -inside - lev / 2, 0.012, 0, lev, 0.024, width - 0.3);
    box(levellers, 0.18, 0.012, 0, 0.36, 0.024, width - 0.5);

    const open = d.trailer !== null && d.trailer.open;
    if (open) {
      box(drums, -inside / 2, DOOR_HEIGHT - 0.2, 0, 0.45, 0.45, width);
    } else {
      box(doors, -inside / 2, DOOR_HEIGHT / 2, 0, 0.06, DOOR_HEIGHT, width);
    }

    // yard bay lines either side of the dock position
    for (const s of [-1, 1]) {
      const [x0, z0] = P(0.6, s * (width / 2 + 0.5));
      const [x1, z1] = P(17, s * (width / 2 + 0.5));
      addStrip(yardPaint, x0, z0, x1, z1, 0.12, GROUND_Y + 0.01, '#d9d9d2');
    }
    const [gx0, gz0] = P(0.6, 0);
    const [gx1, gz1] = P(3.5, 0);
    addStrip(yardPaint, gx0, gz0, gx1, gz1, 0.12, GROUND_Y + 0.01, '#d9b43a');

    const t = d.trailer;
    if (t === null) return;
    const livery = LIVERY[t.livery % LIVERY.length];
    const u1 = 0.3;
    const u2 = u1 + t.length;
    const bodyY0 = 0.02;
    box(
      trailers,
      (u1 + u2) / 2,
      bodyY0 + TRAILER_HEIGHT / 2,
      0,
      t.length,
      TRAILER_HEIGHT,
      TRAILER_WIDTH,
      livery,
    );
    // chassis rails, rear bumper bar, landing legs
    box(chassis, (u1 + u2) / 2, -0.18, 0, t.length - 0.4, 0.32, 1.1);
    box(chassis, u1 + 0.25, -0.55, 0, 0.12, 0.12, TRAILER_WIDTH - 0.2);
    for (const s of [-1, 1]) box(chassis, u2 - 3.2, -0.65, s * 0.7, 0.14, 1.1, 0.14);
    // tri-axle bogie near the rear (dock end)
    for (let k = 0; k < 3; k++) {
      const u = u1 + 1.6 + k * 1.35;
      for (const s of [-1, 1]) {
        const [x, z] = P(u, s * (TRAILER_WIDTH / 2 - 0.32));
        tyres.add(x, GROUND_Y + 0.5, z, 1, 1, 0.5, yaw);
      }
    }
    if (!t.tractor) return;
    // tractor unit: chassis, cab with windscreen, two axles
    const c0 = u2 - 1.6;
    box(chassis, c0 + 2.6, -0.5, 0, 5.4, 0.35, 1.0);
    box(cabs, c0 + 4.3, 0.9, 0, 2.2, 2.7, TRAILER_WIDTH - 0.05, CAB[t.livery % CAB.length]);
    box(cabGlass, c0 + 5.42, 1.45, 0, 0.04, 1.0, TRAILER_WIDTH - 0.35);
    box(cabs, c0 + 3.0, 1.9, 0, 0.5, 0.8, TRAILER_WIDTH - 0.4, CAB[t.livery % CAB.length]);
    for (const u of [c0 + 0.6, c0 + 4.6]) {
      for (const s of [-1, 1]) {
        const [x, z] = P(u, s * (TRAILER_WIDTH / 2 - 0.3));
        tyres.add(x, GROUND_Y + 0.5, z, 1, 1, 0.5, yaw);
      }
    }
  }

  // tyres: r = 0.5, axle along the local Z axis (across the vehicle)
  const tyre = new THREE.CylinderGeometry(0.5, 0.5, 0.6, 14).rotateX(Math.PI / 2);
  ctx.owned.push(tyre);

  // staging lanes: pallets queued for each dock
  for (const lane of world.staging) {
    const w = lane.rect.x1 - lane.rect.x0;
    const d = lane.rect.z1 - lane.rect.z0;
    const alongX = w >= d;
    for (let i = 0; i < lane.pallets; i++) {
      const t = 0.9 + i * 1.5;
      const x = alongX ? lane.rect.x1 - t : (lane.rect.x0 + lane.rect.x1) / 2;
      const z = alongX ? (lane.rect.z0 + lane.rect.z1) / 2 : lane.rect.z1 - t;
      addPalletLoad(
        ctx.loads,
        x,
        0,
        z,
        1.2,
        1.0,
        alongX,
        0.5 + ((i * 37 + lane.pallets * 13) % 10) / 20,
        i + lane.pallets,
        i % 3 === 2 ? 'boxes' : 'pallet',
        1.6,
      );
    }
  }

  addTo(
    g,
    steel.build('dock-frames', geo.box, mats.steel, { castShadow: true }),
    rubber.build('dock-shelters', geo.box, mats.rubber, { castShadow: true }),
    levellers.build('dock-levellers', geo.box, mats.leveller, { receiveShadow: true }),
    doors.build('dock-doors-closed', geo.box, mats.door, { castShadow: true }),
    drums.build('dock-door-drums', geo.box, mats.door),
    trailers.build('trailers', geo.box, mats.trailer, { castShadow: true, receiveShadow: true }),
    chassis.build('trailer-chassis', geo.box, mats.chassis, { castShadow: true }),
    tyres.build('tyres', tyre, mats.rubber, { castShadow: true }),
    cabs.build('tractor-cabs', geo.box, mats.trailer, { castShadow: true }),
    cabGlass.build('tractor-glass', geo.box, mats.cabGlass),
    yardPaint.build('yard-lines', geo.quad, mats.linePaint, { receiveShadow: true }),
  );
  return g;
}
