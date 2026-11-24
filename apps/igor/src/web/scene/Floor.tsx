import { Html } from '@react-three/drei';
import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import type { Cell } from '../../domain/types';
import { COLORS, worldX, worldZ, type Dims } from './layout';

const dummy = new THREE.Object3D();

/** Instanced floor tiles with a dark gap between them (the grid lines), and a fog-fading ground. */
export function Floor(props: { dims: Dims }) {
  const { dims } = props;
  const ref = useRef<THREE.InstancedMesh>(null);
  const count = dims.width * dims.height;

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    let i = 0;
    for (let y = 0; y < dims.height; y++) {
      for (let x = 0; x < dims.width; x++) {
        dummy.position.set(worldX(dims, x), -0.03, worldZ(dims, y));
        dummy.updateMatrix();
        mesh.setMatrixAt(i++, dummy.matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [dims, count]);

  return (
    <group>
      {/* endless dark ground so the room fades into the fog */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.12, 0]}>
        <planeGeometry args={[160, 160]} />
        <meshBasicMaterial color="#090b11" />
      </mesh>
      {/* grid lines: a slightly lighter slab under the tiles shows through the gaps */}
      <mesh position={[0, -0.09, 0]}>
        <boxGeometry args={[dims.width + 0.1, 0.04, dims.height + 0.1]} />
        <meshStandardMaterial color={COLORS.grid} emissive={COLORS.grid} emissiveIntensity={0.9} />
      </mesh>
      <instancedMesh ref={ref} args={[undefined, undefined, count]}>
        <boxGeometry args={[0.93, 0.1, 0.93]} />
        <meshStandardMaterial
          color={COLORS.floor}
          emissive={COLORS.floor}
          emissiveIntensity={0.75}
          roughness={0.85}
        />
      </instancedMesh>
    </group>
  );
}

/** Chargers and the packing station: glowing pads with small text labels. */
export function Landmarks(props: { dims: Dims; chargers: readonly Cell[]; station: Cell }) {
  const { dims, chargers, station } = props;
  return (
    <group>
      {chargers.map((c, i) => (
        <group key={`${c.x},${c.y}`} position={[worldX(dims, c.x), 0.03, worldZ(dims, c.y)]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.2, 0.4, 32]} />
            <meshBasicMaterial color={COLORS.charger} toneMapped={false} />
          </mesh>
          <Html
            center
            position={[0, 0.05, 0.62]}
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="scene-label scene-label-place">CHARGER {i + 1}</div>
          </Html>
        </group>
      ))}
      <group position={[worldX(dims, station.x), 0.03, worldZ(dims, station.y)]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.86, 0.86]} />
          <meshBasicMaterial color={COLORS.pallet} transparent opacity={0.45} toneMapped={false} />
        </mesh>
        <Html
          center
          position={[0, 0.05, 0.7]}
          zIndexRange={[10, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div className="scene-label scene-label-place">PACKING</div>
        </Html>
      </group>
    </group>
  );
}
