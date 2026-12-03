import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { MAX_PLAN_TICKS } from '../../domain/constants';
import { frameIndex, type IgorStore } from '../store';
import type { Fleet } from './fleet';

const Y = 0.03;
const WIDTH = 0.14;
const dummy = new THREE.Object3D();

/**
 * Planned routes (layer "Routes"): during playback, the rest of each robot's path from where it
 * is now to its last cell, as flat amber ribbons on the floor (one instanced mesh sized for the
 * longest legal plan, S8), rewritten in place each frame.
 */
export function Routes(props: { store: IgorStore; fleet: Fleet; visible: boolean }) {
  const { store, fleet, visible } = props;
  const built = useMemo(() => {
    const max = fleet.n * (MAX_PLAN_TICKS + 2);
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffb454',
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -10,
      polygonOffsetUnits: -10,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.name = 'planned-routes';
    mesh.frustumCulled = false;
    mesh.renderOrder = 11;
    mesh.count = 0;
    return { mesh, geo, mat, max };
  }, [fleet]);
  useEffect(
    () => () => {
      built.geo.dispose();
      built.mat.dispose();
      built.mesh.dispose();
    },
    [built],
  );

  useFrame(() => {
    const p = store.getState().playback;
    const m = built.mesh;
    m.visible = visible && p !== null;
    if (p === null || !visible) return;
    const start = frameIndex(p);
    let k = 0;
    for (let i = 0; i < fleet.n; i++) {
      let px = fleet.x[i] ?? 0;
      let pz = fleet.z[i] ?? 0;
      for (let f = start + 1; f < p.frames.length && k < built.max; f++) {
        const r = p.frames[f]?.robots[i];
        if (r === undefined) break;
        // cell centre in metres (cellToMetric, inlined: no allocation per frame)
        const mx = r.cell.x + 0.5;
        const mz = r.cell.y + 0.5;
        const dx = mx - px;
        const dz = mz - pz;
        const len = Math.hypot(dx, dz);
        if (len < 1e-6) continue;
        dummy.position.set((px + mx) / 2, Y, (pz + mz) / 2);
        dummy.rotation.set(0, Math.atan2(-dz, dx), 0);
        // overlap the joints by one ribbon width so corners look continuous
        dummy.scale.set(len + WIDTH, 1, WIDTH);
        dummy.updateMatrix();
        m.setMatrixAt(k++, dummy.matrix);
        px = mx;
        pz = mz;
      }
    }
    m.count = k;
    m.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={built.mesh} />;
}
