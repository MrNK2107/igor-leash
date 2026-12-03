import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import type { Focus } from '../highlight';
import { cellToMetric } from './coords';

/**
 * A pulsing red ring on the first violation's cell (its text tag lives in the label layer).
 * Under reduced motion the ring is static.
 */
export function RejectionMarker(props: { focus: Focus; reducedMotion: boolean }) {
  const { focus, reducedMotion } = props;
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
    r.scale.setScalar(0.9 + 0.9 * p);
    m.opacity = 1 - 0.75 * p;
  });

  const { x, z } = cellToMetric(focus.cell.x, focus.cell.y);
  return (
    <group position={[x, 0.05, z]} name="rejection-marker">
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={12}>
        <planeGeometry args={[0.96, 0.96]} />
        <meshBasicMaterial
          color="#ff4d4d"
          transparent
          opacity={0.5}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} renderOrder={13}>
        <ringGeometry args={[0.55, 0.72, 48]} />
        <meshBasicMaterial
          ref={mat}
          color="#ff6b6b"
          transparent
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}
