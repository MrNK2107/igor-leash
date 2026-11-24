import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { robotPoses, type IgorStore } from '../store';
import { COLORS, worldX, worldZ, type Dims } from './layout';

/** Ghost trails fade over about this many seconds. */
export const TRAIL_SECONDS = 4;
const MAX_POINTS = 640;
const SPACING = 0.3;
const PEAK = 0.6; // 60% brightness at birth

interface Point {
  x: number;
  z: number;
  born: number;
}

const dummy = new THREE.Object3D();
// 60% of the trail colour, added to the floor; the disc shrinks and dims as it ages
const trailColor = new THREE.Color(COLORS.trail).multiplyScalar(PEAK);

/**
 * One instanced mesh of small glowing discs, #8be9fd at 60%, fading to nothing over ~4 s.
 * Additive blending makes "fade" simply "darker". With reduced motion the discs hold a steady
 * brightness and disappear after the same time, instead of fading gradually.
 */
export function Trails(props: { store: IgorStore; dims: Dims; reducedMotion: boolean }) {
  const { store, dims, reducedMotion } = props;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const points = useRef<Point[]>([]);
  const geometry = useMemo(() => new THREE.CircleGeometry(0.17, 14).rotateX(-Math.PI / 2), []);
  const lastByRobot = useRef(new Map<string, { x: number; y: number }>());

  useLayoutEffect(() => {
    const m = mesh.current;
    if (m === null) return;
    m.count = 0;
  }, []);

  useFrame(({ clock }) => {
    const m = mesh.current;
    if (m === null) return;
    const now = clock.elapsedTime;
    for (const p of robotPoses(store.getState(), !reducedMotion)) {
      const last = lastByRobot.current.get(p.id);
      const jump = last === undefined ? 0 : Math.hypot(p.x - last.x, p.y - last.y);
      if (last === undefined || jump > 3) {
        // first sighting, or the warehouse was reset: do not draw a line across the floor
        lastByRobot.current.set(p.id, { x: p.x, y: p.y });
        continue;
      }
      if (jump >= SPACING) {
        points.current.push({ x: last.x, z: last.y, born: now });
        lastByRobot.current.set(p.id, { x: p.x, y: p.y });
      }
    }
    const alive = points.current.filter((pt) => now - pt.born < TRAIL_SECONDS);
    points.current = alive.length > MAX_POINTS ? alive.slice(alive.length - MAX_POINTS) : alive;

    points.current.forEach((pt, i) => {
      const age = (now - pt.born) / TRAIL_SECONDS;
      const level = reducedMotion ? 1 : 1 - age;
      dummy.position.set(worldX(dims, pt.x), 0.07, worldZ(dims, pt.z));
      dummy.scale.setScalar(Math.max(0.05, level));
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.count = points.current.length;
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, MAX_POINTS]} frustumCulled={false}>
      <meshBasicMaterial
        color={trailColor}
        transparent
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </instancedMesh>
  );
}
