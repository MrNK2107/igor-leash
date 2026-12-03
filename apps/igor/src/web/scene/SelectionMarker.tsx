import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from 'zustand';
import type { Rect, ScenarioWorld } from '../../world';
import { selectionRects } from '../pick';
import type { IgorStore } from '../store';
import type { Fleet } from './fleet';

const AMBER = '#ffb454';
const EDGE = 0.12;

/** Floor outline ribbons of rectangles, as one geometry (two triangles per edge). */
function outlineGeometry(rects: readonly Rect[], y: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const quad = (x0: number, z0: number, x1: number, z1: number) => {
    pos.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1);
  };
  for (const r of rects) {
    const e = EDGE;
    quad(r.x0 - e, r.z0 - e, r.x1 + e, r.z0);
    quad(r.x0 - e, r.z1, r.x1 + e, r.z1 + e);
    quad(r.x0 - e, r.z0, r.x0, r.z1);
    quad(r.x1, r.z0, r.x1 + e, r.z1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/**
 * The INSPECTOR's selection drawn in the scene: an amber outline round a floor element, or an
 * amber ring that follows a selected robot (or marks a person or forklift).
 */
export function SelectionMarker(props: { store: IgorStore; world: ScenarioWorld; fleet: Fleet }) {
  const { store, world, fleet } = props;
  const sel = useStore(store, (s) => s.selection);
  const mats = useMemo(
    () => ({
      line: new THREE.MeshBasicMaterial({
        color: AMBER,
        toneMapped: false,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -12,
        polygonOffsetUnits: -12,
      }),
      ring: new THREE.RingGeometry(0.8, 0.95, 48).rotateX(-Math.PI / 2),
    }),
    [],
  );
  useEffect(
    () => () => {
      mats.line.dispose();
      mats.ring.dispose();
    },
    [mats],
  );
  const outline = useMemo(
    () => (sel === null ? null : outlineGeometry(selectionRects(world, sel), 0.05)),
    [sel, world],
  );
  useEffect(() => () => outline?.dispose(), [outline]);

  const ring = useRef<THREE.Mesh>(null);
  const robot = sel?.kind === 'robot' ? fleet.indexOf(sel.id) : -1;
  const fixed =
    sel?.kind === 'person'
      ? world.people.find((p) => p.id === sel.id)
      : sel?.kind === 'forklift'
        ? world.forklifts.find((f) => f.id === sel.id)
        : undefined;
  useFrame(() => {
    const m = ring.current;
    if (m === null) return;
    if (robot >= 0) m.position.set(fleet.x[robot] ?? 0, 0.03, fleet.z[robot] ?? 0);
    else if (fixed !== undefined) m.position.set(fixed.x, 0.03, fixed.z);
  });

  if (sel === null) return null;
  return (
    <group name="selection">
      {outline !== null && outline.getAttribute('position').count > 0 ? (
        <mesh geometry={outline} material={mats.line} renderOrder={12} />
      ) : null}
      {robot >= 0 || fixed !== undefined ? (
        <mesh ref={ring} geometry={mats.ring} material={mats.line} renderOrder={12} />
      ) : null}
    </group>
  );
}
