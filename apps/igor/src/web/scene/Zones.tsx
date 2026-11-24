import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Zone } from '../../domain/types';
import {
  ZONE_COLOR,
  ZONE_WORD,
  centroid,
  outlineSegments,
  worldX,
  worldZ,
  type Dims,
} from './layout';

const dummy = new THREE.Object3D();

function ZoneOverlay(props: {
  dims: Dims;
  zone: Zone;
  emphasised: boolean;
  reducedMotion: boolean;
}) {
  const { dims, zone, emphasised, reducedMotion } = props;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const fill = useRef<THREE.MeshBasicMaterial>(null);
  const color = ZONE_COLOR[zone.kind];
  const base = 0.26;

  useLayoutEffect(() => {
    const m = mesh.current;
    if (m === null) return;
    zone.cells.forEach((c, i) => {
      dummy.position.set(worldX(dims, c.x), 0.04, worldZ(dims, c.y));
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [dims, zone]);

  const lines = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(outlineSegments(dims, zone.cells), 3));
    return g;
  }, [dims, zone]);

  useFrame(({ clock }) => {
    const mat = fill.current;
    if (mat === null) return;
    mat.opacity = !emphasised
      ? base
      : reducedMotion
        ? 0.55
        : 0.4 + 0.2 * Math.sin(clock.elapsedTime * 5);
  });

  const [cx, cz] = centroid(dims, zone.cells);
  return (
    <group>
      <instancedMesh ref={mesh} args={[undefined, undefined, zone.cells.length]}>
        <planeGeometry args={[0.98, 0.98]} />
        <meshBasicMaterial
          ref={fill}
          color={color}
          transparent
          opacity={base}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>
      <lineSegments geometry={lines} position={[0, 0.06, 0]}>
        <lineBasicMaterial color={color} toneMapped={false} />
      </lineSegments>
      <Html center position={[cx, 0.1, cz]} zIndexRange={[12, 0]} style={{ pointerEvents: 'none' }}>
        <div className={`scene-label scene-label-${zone.kind === 'no-go' ? 'nogo' : zone.kind}`}>
          {ZONE_WORD[zone.kind]}
          <small>{zone.label}</small>
        </div>
      </Html>
    </group>
  );
}

/** Translucent floor overlays, outlined, with a text label that names the zone kind. */
export function Zones(props: {
  dims: Dims;
  zones: readonly Zone[];
  emphasised: string | undefined;
  reducedMotion: boolean;
}) {
  return (
    <group>
      {props.zones.map((z) => (
        <ZoneOverlay
          key={z.name}
          dims={props.dims}
          zone={z}
          emphasised={props.emphasised === z.name}
          reducedMotion={props.reducedMotion}
        />
      ))}
    </group>
  );
}
