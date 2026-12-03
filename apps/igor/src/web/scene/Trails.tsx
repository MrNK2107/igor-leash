import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Fleet } from './fleet';

/** Ghost trails fade over about this many seconds. */
export const TRAIL_SECONDS = 4;
const MAX_POINTS = 640;
const SPACING = 0.3;
const PEAK = 0.6; // 60% brightness at birth

const dummy = new THREE.Object3D();
// --ghost (#8be9fd) at 60%, added to the floor; the disc shrinks and dims as it ages
const trailColor = new THREE.Color('#8be9fd').multiplyScalar(PEAK);

/**
 * Ghost trails: one instanced mesh of small glowing discs behind every moving robot, fading over
 * ~4 s. A ring buffer of points (typed arrays): no allocation per frame. With reduced motion the
 * discs hold a steady brightness and disappear after the same time.
 */
export function Trails(props: { fleet: Fleet; reducedMotion: boolean; visible: boolean }) {
  const { fleet, reducedMotion, visible } = props;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.CircleGeometry(0.17, 14).rotateX(-Math.PI / 2), []);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: trailColor,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  const ring = useMemo(
    () => ({
      x: new Float32Array(MAX_POINTS),
      z: new Float32Array(MAX_POINTS),
      born: new Float32Array(MAX_POINTS),
      head: 0,
      size: 0,
      lastX: new Float64Array(fleet.n).fill(NaN),
      lastZ: new Float64Array(fleet.n),
      epoch: -1,
    }),
    [fleet],
  );

  useFrame(({ clock }) => {
    const m = mesh.current;
    if (m === null) return;
    const now = clock.elapsedTime;
    if (ring.epoch !== fleet.epoch) {
      // reset or new world: forget positions so no line is drawn across the floor
      ring.epoch = fleet.epoch;
      ring.lastX.fill(NaN);
      ring.size = 0;
    }
    for (let i = 0; i < fleet.n; i++) {
      const x = fleet.x[i] ?? 0;
      const z = fleet.z[i] ?? 0;
      const lx = ring.lastX[i] ?? NaN;
      const lz = ring.lastZ[i] ?? 0;
      const jump = Number.isNaN(lx) ? Infinity : Math.hypot(x - lx, z - lz);
      if (jump > 3) {
        ring.lastX[i] = x;
        ring.lastZ[i] = z;
        continue;
      }
      if (jump >= SPACING) {
        ring.x[ring.head] = lx;
        ring.z[ring.head] = lz;
        ring.born[ring.head] = now;
        ring.head = (ring.head + 1) % MAX_POINTS;
        ring.size = Math.min(MAX_POINTS, ring.size + 1);
        ring.lastX[i] = x;
        ring.lastZ[i] = z;
      }
    }
    let n = 0;
    for (let k = 0; k < ring.size; k++) {
      const idx = (ring.head - 1 - k + MAX_POINTS) % MAX_POINTS;
      const age = (now - (ring.born[idx] ?? 0)) / TRAIL_SECONDS;
      if (age >= 1) break; // older points follow, all expired
      const level = reducedMotion ? 1 : 1 - age;
      dummy.position.set(ring.x[idx] ?? 0, 0.03, ring.z[idx] ?? 0);
      dummy.scale.setScalar(Math.max(0.05, level));
      dummy.updateMatrix();
      m.setMatrixAt(n++, dummy.matrix);
    }
    ring.size = n;
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={mesh}
      name="ghost-trails"
      args={[geometry, material, MAX_POINTS]}
      frustumCulled={false}
      visible={visible}
      renderOrder={10}
    />
  );
}
