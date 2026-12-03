import * as THREE from 'three';
import type { Sign } from '../../../world';
import { yawOfFacing } from '../coords';
import { addTo, Batch } from '../instances';
import { signAtlas, type SignStyle } from '../textures';
import type { PartContext } from './common';
import { CUT_HEIGHT, isCutWall } from './shell';

const STYLE: Readonly<Record<Sign['style'], SignStyle>> = {
  aisle: { bg: '#1f4f9e', fg: '#ffffff' },
  dock: { bg: '#f2c418', fg: '#16181c' },
  warning: { bg: '#f2c418', fg: '#16181c', border: '#16181c', bold: false },
  info: { bg: '#1f6a48', fg: '#ffffff', bold: false },
};
const HEIGHT: Readonly<Record<Sign['style'], number>> = {
  aisle: 0.95,
  dock: 0.7,
  warning: 0.42,
  info: 0.5,
};

/**
 * Sign plates from the World (aisle headers, dock numbers, "Pedestrians only"...): all texts in
 * one canvas atlas, all plates in one merged geometry (one draw call), with backing plates,
 * posts for floor signs and hanger rods for aisle headers.
 */
export function buildSignage(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'signage';
  if (world.signs.length === 0) return g;
  const atlas = signAtlas(
    world.signs.map((s) => ({ key: s.id, text: s.text, style: STYLE[s.style] })),
  );
  const positions: number[] = [];
  const uvs: number[] = [];
  const backs = new Batch();
  const posts = new Batch();
  const dockWallCut = isCutWall('E') || isCutWall('W') || isCutWall('N') || isCutWall('S');
  const v = new THREE.Vector3();
  const corner = (
    cx: number,
    cy: number,
    cz: number,
    yaw: number,
    lx: number,
    ly: number,
    lz: number,
  ) => {
    // local x across the plate, local z out of the plate face (normal = facing direction)
    v.set(lz, ly, -lx).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    positions.push(cx + v.x, cy + v.y, cz + v.z);
  };

  for (const s of world.signs) {
    const e = atlas.entries.get(s.id);
    if (e === undefined) continue;
    const h = HEIGHT[s.style];
    const w = h * e.aspect;
    let y = s.y;
    // dock numbers sit on the door header when the dock wall is drawn cut
    if (s.style === 'dock' && dockWallCut && y > CUT_HEIGHT) y = 4.45;
    const yaw = yawOfFacing(s.facing);
    const [u0, v0, u1, v1] = e.uv;
    const off = 0.03;
    const quad: [number, number, number, number][] = [
      [-w / 2, -h / 2, u0, v0],
      [w / 2, -h / 2, u1, v0],
      [w / 2, h / 2, u1, v1],
      [-w / 2, -h / 2, u0, v0],
      [w / 2, h / 2, u1, v1],
      [-w / 2, h / 2, u0, v1],
    ];
    for (const [lx, ly, u, vv] of quad) {
      corner(s.x, y, s.z, yaw, lx, ly, off);
      uvs.push(u, vv);
    }
    backs.add(s.x, y, s.z, 0.04, h + 0.04, w + 0.04, yaw);
    if (s.style === 'aisle') {
      for (const sgn of [-1, 1]) {
        v.set(0, 0, sgn * (w / 2 - 0.1)).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        posts.add(s.x + v.x, (y + h / 2 + 10.8) / 2, s.z + v.z, 0.02, 10.8 - y - h / 2, 0.02);
      }
    } else if (s.style !== 'dock' && y < 4) {
      posts.add(s.x, (y - h / 2) / 2, s.z, 0.06, y - h / 2, 0.06);
      posts.add(s.x, 0.03, s.z, 0.4, 0.06, 0.4);
    }
  }

  const plates = new THREE.BufferGeometry();
  plates.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  plates.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  plates.computeVertexNormals();
  ctx.owned.push(plates);
  const signMat = mats.sign.clone();
  signMat.map = atlas.texture;
  const mesh = new THREE.Mesh(plates, signMat);
  mesh.name = 'sign-plates';
  mesh.userData.dispose = () => {
    atlas.texture.dispose();
    signMat.dispose();
  };
  addTo(
    g,
    mesh,
    backs.build('sign-backs', geo.box, mats.lampHousing, { castShadow: true }),
    posts.build('sign-posts', geo.box, mats.steel),
  );
  return g;
}
