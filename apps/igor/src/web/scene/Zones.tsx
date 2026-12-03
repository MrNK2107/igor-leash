import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { SafetyZone } from '../../world';
import { ZONE_COLOUR, zoneRects } from './parts/zones';

const dummy = new THREE.Object3D();

/**
 * The safety zones themselves are floor paint built with the static scene (`parts/zones.ts`).
 * This component adds the pulse on the zone a rejection points at (static under reduced motion).
 */
export function ZoneEmphasis(props: { zone: SafetyZone | undefined; reducedMotion: boolean }) {
  const { zone, reducedMotion } = props;
  const built = useMemo(() => {
    if (zone === undefined) return null;
    const rects = zoneRects(zone);
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: ZONE_COLOUR[zone.kind],
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -7,
      polygonOffsetUnits: -7,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, rects.length));
    mesh.name = 'zone-emphasis';
    mesh.renderOrder = 6;
    rects.forEach((r, i) => {
      dummy.position.set((r.x0 + r.x1) / 2, 0.02, (r.z0 + r.z1) / 2);
      dummy.scale.set(r.x1 - r.x0, 1, r.z1 - r.z0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.count = rects.length;
    mesh.computeBoundingSphere();
    return { mesh, geo, mat };
  }, [zone]);
  useEffect(
    () => () => {
      built?.geo.dispose();
      built?.mat.dispose();
      built?.mesh.dispose();
    },
    [built],
  );
  useFrame(({ clock }) => {
    if (built === null) return;
    built.mat.opacity = reducedMotion ? 0.5 : 0.35 + 0.2 * Math.sin(clock.elapsedTime * 5);
  });
  return built === null ? null : <primitive object={built.mesh} />;
}
