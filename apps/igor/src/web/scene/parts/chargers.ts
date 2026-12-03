import * as THREE from 'three';
import type { Facing } from '../../../world';
import { yawOfFacing } from '../coords';
import { addTo, Batch } from '../instances';
import type { PartContext } from './common';

const STEP: Readonly<Record<Facing, [number, number]>> = {
  N: [0, -1],
  S: [0, 1],
  E: [1, 0],
  W: [-1, 0],
};

/**
 * Charging stations: a floor pad on the charger cell with copper contact plates, and the charger
 * cabinet just beyond the cell edge the robot faces, with a green status strip.
 */
export function buildChargers(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'chargers';
  const pads = new Batch();
  const cabinets = new Batch();
  const contacts = new Batch();
  const strips = new Batch();
  for (const c of world.chargers) {
    const cx = c.cell.x + 0.5;
    const cz = c.cell.y + 0.5;
    const [dx, dz] = STEP[c.facing];
    const yaw = yawOfFacing(c.facing);
    pads.add(cx, 0.006, cz, 0.92, 1, 0.92);
    // cabinet 0.8 m from the cell centre in the facing direction
    const ux = cx + dx * 0.8;
    const uz = cz + dz * 0.8;
    cabinets.add(ux, 0.6, uz, 0.26, 1.2, 0.62, yaw);
    strips.add(ux - dx * 0.135, 0.95, uz - dz * 0.135, 0.01, 0.42, 0.06, yaw);
    // contact arms reaching to the robot's dock pads
    for (const s of [-1, 1]) {
      const px = cx + dx * 0.55 + (dz !== 0 ? s * 0.12 : 0);
      const pz = cz + dz * 0.55 + (dx !== 0 ? s * 0.12 : 0);
      contacts.add(px, 0.12, pz, 0.3, 0.04, 0.05, yaw);
    }
  }
  addTo(
    g,
    pads.build('charger-pads', geo.quad, mats.chargerPad, { receiveShadow: true }),
    cabinets.build('charger-cabinets', geo.box, mats.chargerBody, { castShadow: true }),
    contacts.build('charger-contacts', geo.box, mats.copper),
    strips.build('charger-lights', geo.box, mats.chargerLight),
  );
  return g;
}
