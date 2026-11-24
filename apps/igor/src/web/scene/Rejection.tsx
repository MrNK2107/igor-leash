import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import type { Focus } from '../highlight';
import { COLORS, worldX, worldZ, type Dims } from './layout';

/**
 * A pulsing red ring on the first violation's cell, with a text tag such as "S1: loading dock".
 * Under reduced motion the ring is static.
 */
export function RejectionMarker(props: { dims: Dims; focus: Focus; reducedMotion: boolean }) {
  const { dims, focus, reducedMotion } = props;
  const ring = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);

  useFrame(({ clock }) => {
    const r = ring.current;
    const m = mat.current;
    if (r === null || m === null) return;
    if (reducedMotion) {
      r.scale.setScalar(1.1);
      m.opacity = 0.95;
      return;
    }
    const p = (clock.elapsedTime * 1.6) % 1;
    r.scale.setScalar(0.9 + 0.7 * p);
    m.opacity = 1 - 0.75 * p;
  });

  const x = worldX(dims, focus.cell.x);
  const z = worldZ(dims, focus.cell.y);
  return (
    <group position={[x, 0.08, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.96, 0.96]} />
        <meshBasicMaterial
          color={COLORS.nogo}
          transparent
          opacity={0.45}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.38, 0.5, 40]} />
        <meshBasicMaterial
          ref={mat}
          color={COLORS.rejected}
          transparent
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <Html center position={[0, 0.9, 0]} zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
        <div className="scene-label scene-label-reject">{focus.tag}</div>
      </Html>
    </group>
  );
}
