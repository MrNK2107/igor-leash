import { Html } from '@react-three/drei';
import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import type { Aisle, Cell } from '../../domain/types';
import { COLORS, worldX, worldZ, type Dims } from './layout';

const dummy = new THREE.Object3D();

/** Shelves as two instanced meshes (body and a lighter trim on top): two draw calls in total. */
export function Shelves(props: { dims: Dims; shelves: readonly Cell[] }) {
  const { dims, shelves } = props;
  const body = useRef<THREE.InstancedMesh>(null);
  const trim = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const b = body.current;
    const t = trim.current;
    if (b === null || t === null) return;
    shelves.forEach((s, i) => {
      dummy.position.set(worldX(dims, s.x), 0.5, worldZ(dims, s.y));
      dummy.updateMatrix();
      b.setMatrixAt(i, dummy.matrix);
      dummy.position.set(worldX(dims, s.x), 0.78, worldZ(dims, s.y));
      dummy.updateMatrix();
      t.setMatrixAt(i, dummy.matrix);
    });
    b.instanceMatrix.needsUpdate = true;
    t.instanceMatrix.needsUpdate = true;
  }, [dims, shelves]);

  return (
    <group>
      <instancedMesh ref={body} args={[undefined, undefined, shelves.length]}>
        <boxGeometry args={[0.82, 0.76, 0.9]} />
        <meshStandardMaterial
          color={COLORS.shelf}
          emissive={COLORS.shelf}
          emissiveIntensity={0.55}
          roughness={0.8}
        />
      </instancedMesh>
      <instancedMesh ref={trim} args={[undefined, undefined, shelves.length]}>
        <boxGeometry args={[0.88, 0.06, 0.96]} />
        <meshStandardMaterial
          color={COLORS.shelfTrim}
          emissive={COLORS.shelfTrim}
          emissiveIntensity={0.6}
        />
      </instancedMesh>
    </group>
  );
}

/** "A4" tags at the top of each aisle and one pallet crate per pallet left at the aisle end. */
export function Aisles(props: { dims: Dims; aisles: readonly Aisle[] }) {
  const { dims, aisles } = props;
  return (
    <group>
      {aisles.map((a) => {
        const n = a.name.replace('aisle-', '');
        return (
          <group key={a.name}>
            <Html
              center
              position={[worldX(dims, a.end.x), 0.06, worldZ(dims, 3)]}
              zIndexRange={[10, 0]}
              style={{ pointerEvents: 'none' }}
            >
              <div className="scene-label scene-label-place">
                <span className="label-long">Aisle </span>
                <span className="label-short">A</span>
                {n}
              </div>
            </Html>
            {Array.from({ length: a.pallets }, (_, i) => (
              <mesh
                key={i}
                position={[
                  worldX(dims, a.end.x) + (i - (a.pallets - 1) / 2) * 0.3,
                  0.14,
                  worldZ(dims, a.end.y),
                ]}
              >
                <boxGeometry args={[0.26, 0.2, 0.26]} />
                <meshStandardMaterial
                  color={COLORS.pallet}
                  emissive={COLORS.pallet}
                  emissiveIntensity={0.35}
                />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}
