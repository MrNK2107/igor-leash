import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Person } from '../../../world';
import { headingToRotY } from '../coords';
import { addTo, Batch } from '../instances';
import { addPalletLoad, type PartContext } from './common';

const VEST: Readonly<Record<Person['role'], string>> = {
  picker: '#d4ec2e',
  packer: '#d4ec2e',
  driver: '#ff8a1f',
  supervisor: '#ff8a1f',
};
const HAT: Readonly<Record<Person['role'], string>> = {
  picker: '#f2c418',
  packer: '#f2c418',
  driver: '#f2c418',
  supervisor: '#f4f4f2',
};
const SKIN = ['#e0b394', '#c68d6a', '#8d5a3c', '#f1c9a8', '#a8724f'];

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(
    parts.map((p) => p.toNonIndexed()),
    false,
  );
  for (const p of parts) p.dispose();
  return g;
}

/**
 * People (legs, torso in a hi-vis vest, arms, head, hard hat) instanced per body part, and
 * forklifts as one multi-material mesh each (counterweight body, overhead guard, mast, forks,
 * wheels) carrying a pallet. Models face north (-Z) and take the World's heading.
 */
export function buildPeople(ctx: PartContext): THREE.Group {
  const { world, mats } = ctx;
  const g = new THREE.Group();
  g.name = 'people';
  const legs = new Batch();
  const torsos = new Batch();
  const arms = new Batch();
  const heads = new Batch();
  const hats = new Batch();
  const o = new THREE.Object3D();

  const legGeo = merged([
    new THREE.BoxGeometry(0.15, 0.86, 0.17).translate(-0.1, 0.43, 0),
    new THREE.BoxGeometry(0.15, 0.86, 0.17).translate(0.1, 0.43, 0),
    new THREE.BoxGeometry(0.16, 0.08, 0.26).translate(-0.1, 0.04, -0.04),
    new THREE.BoxGeometry(0.16, 0.08, 0.26).translate(0.1, 0.04, -0.04),
  ]);
  const torsoGeo = new THREE.BoxGeometry(0.44, 0.62, 0.25).translate(0, 1.17, 0);
  const armGeo = merged([
    new THREE.BoxGeometry(0.11, 0.6, 0.13).translate(-0.29, 1.15, -0.02),
    new THREE.BoxGeometry(0.11, 0.6, 0.13).translate(0.29, 1.15, -0.02),
  ]);
  const headGeo = new THREE.SphereGeometry(0.115, 12, 10).translate(0, 1.6, 0);
  const hatGeo = merged([
    new THREE.SphereGeometry(0.13, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.64, 0),
    new THREE.CylinderGeometry(0.17, 0.17, 0.02, 14).translate(0, 1.64, -0.02),
  ]);
  ctx.owned.push(legGeo, torsoGeo, armGeo, headGeo, hatGeo);

  world.people.forEach((p, i) => {
    o.position.set(p.x, 0, p.z);
    o.rotation.set(0, headingToRotY(p.heading), 0);
    o.scale.set(1, 1, 1);
    o.updateMatrix();
    legs.addMatrix(o.matrix, p.role === 'supervisor' ? '#3a3f4a' : '#2b3442');
    torsos.addMatrix(o.matrix, VEST[p.role]);
    arms.addMatrix(o.matrix, '#353b48');
    heads.addMatrix(o.matrix, SKIN[i % SKIN.length]);
    hats.addMatrix(o.matrix, HAT[p.role]);
  });

  addTo(
    g,
    legs.build('people-legs', legGeo, mats.cloth, { castShadow: true }),
    torsos.build('people-vests', torsoGeo, mats.vest, { castShadow: true }),
    arms.build('people-arms', armGeo, mats.cloth, { castShadow: true }),
    heads.build('people-heads', headGeo, mats.skin, { castShadow: true }),
    hats.build('people-hats', hatGeo, mats.hat, { castShadow: true }),
  );

  if (world.forklifts.length > 0) {
    const geom = forkliftGeometry();
    ctx.owned.push(geom);
    const fl = new Batch();
    for (const f of world.forklifts) {
      o.position.set(f.x, 0, f.z);
      o.rotation.set(0, headingToRotY(f.heading), 0);
      o.updateMatrix();
      fl.addMatrix(o.matrix);
      // a pallet on the forks, 1.2 m ahead of the body centre, lifted 0.3 m
      const ahead = new THREE.Vector3(0, 0, -1.75).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        headingToRotY(f.heading),
      );
      addPalletLoad(
        ctx.loads,
        f.x + ahead.x,
        0.3,
        f.z + ahead.z,
        1.2,
        1.0,
        Math.abs(ahead.x) > Math.abs(ahead.z),
        0.6,
        2,
        'pallet',
        1.2,
      );
    }
    addTo(
      g,
      fl.build('forklifts', geom, [mats.forkliftBody, mats.steel, mats.rubber], {
        castShadow: true,
      }),
    );
  }
  return g;
}

/** Counterweight forklift facing -Z, as one geometry with groups: 0 body, 1 steel, 2 rubber. */
function forkliftGeometry(): THREE.BufferGeometry {
  const body = [
    new THREE.BoxGeometry(1.1, 0.75, 1.9).translate(0, 0.62, 0.15),
    new THREE.BoxGeometry(1.05, 0.55, 0.45).translate(0, 1.2, 0.85),
    new THREE.BoxGeometry(0.5, 0.35, 0.45).translate(0, 1.15, 0.2),
  ];
  const steel: THREE.BufferGeometry[] = [];
  for (const x of [-0.5, 0.5]) {
    for (const z of [-0.55, 0.75])
      steel.push(new THREE.BoxGeometry(0.06, 1.3, 0.06).translate(x, 1.65, z));
    steel.push(new THREE.BoxGeometry(0.09, 2.4, 0.12).translate(x * 0.75, 1.2, -0.92));
    steel.push(new THREE.BoxGeometry(0.12, 0.05, 1.15).translate(x * 0.5, 0.33, -1.6));
  }
  steel.push(new THREE.BoxGeometry(1.1, 0.06, 1.4).translate(0, 2.3, 0.1));
  steel.push(new THREE.BoxGeometry(0.9, 0.5, 0.06).translate(0, 0.6, -1.0));
  const rubber: THREE.BufferGeometry[] = [];
  for (const x of [-0.5, 0.5]) {
    rubber.push(
      new THREE.CylinderGeometry(0.28, 0.28, 0.24, 14)
        .rotateZ(Math.PI / 2)
        .translate(x, 0.28, -0.55),
    );
    rubber.push(
      new THREE.CylinderGeometry(0.22, 0.22, 0.2, 14).rotateZ(Math.PI / 2).translate(x, 0.22, 0.75),
    );
  }
  const groups = [merged(body), merged(steel), merged(rubber)];
  const g = mergeGeometries(groups, true);
  for (const x of groups) x.dispose();
  return g;
}
