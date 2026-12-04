import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from 'zustand';
import { zonesAt } from '../replay/player';
import type { DynamicPersonZone } from '../ros/frames';
import type { IgorStore } from '../store';
import { ZONE_COLOUR } from './parts/zones';

const NONE: readonly DynamicPersonZone[] = [];
const dummy = new THREE.Object3D();

/**
 * The person zones a Gazebo recording saw through robot 1's or 2's camera (igor-amr 14.1): the
 * recorded `/igor/ui/dynamic_zones`, drawn in the existing human-zone blue, and the worker where
 * the camera put their feet (hi-vis vest, same colours as the browser's static people). Only in
 * recording mode; the browser's own world has no dynamic zones.
 */
export function DynamicZones(props: { store: IgorStore }) {
  const zones = useStore(props.store, (s) =>
    s.mode === 'recording' && s.recording.status === 'ready'
      ? zonesAt(s.recording.replay, s.recording.position)
      : NONE,
  );
  const built = useMemo(() => {
    if (zones.length === 0) return null;
    const cells = zones.flatMap((z) => z.cells);
    const floor = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshBasicMaterial({
      color: ZONE_COLOUR.human,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -8,
      polygonOffsetUnits: -8,
    });
    const tiles = new THREE.InstancedMesh(floor, floorMat, Math.max(1, cells.length));
    tiles.name = 'dynamic-person-zone';
    tiles.renderOrder = 6;
    cells.forEach(([cx, cy], i) => {
      dummy.position.set(cx + 0.5, 0.025, cy + 0.5);
      dummy.scale.set(0.96, 1, 0.96);
      dummy.updateMatrix();
      tiles.setMatrixAt(i, dummy.matrix);
    });
    tiles.count = cells.length;
    tiles.computeBoundingSphere();
    const people = new THREE.Group();
    people.name = 'dynamic-person';
    const vest = new THREE.MeshStandardMaterial({ color: '#ff8a1e', roughness: 0.7 });
    const trousers = new THREE.MeshStandardMaterial({ color: '#262b3a', roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: '#d8a27a', roughness: 0.8 });
    const parts = {
      legs: new THREE.CylinderGeometry(0.13, 0.13, 0.85, 12),
      torso: new THREE.CylinderGeometry(0.19, 0.17, 0.62, 12),
      head: new THREE.SphereGeometry(0.12, 12, 10),
    };
    for (const z of zones) {
      const body = new THREE.Group();
      const add = (g: THREE.BufferGeometry, m: THREE.Material, y: number) => {
        const mesh = new THREE.Mesh(g, m);
        mesh.position.y = y;
        mesh.castShadow = true;
        body.add(mesh);
      };
      add(parts.legs, trousers, 0.425);
      add(parts.torso, vest, 1.16);
      add(parts.head, skin, 1.6);
      body.position.set(z.x, 0, -z.y); // ROS map (x, y) -> scene (x, z = -y)
      people.add(body);
    }
    return { tiles, people, floor, floorMat, vest, trousers, skin, parts };
  }, [zones]);
  useEffect(
    () => () => {
      if (built === null) return;
      built.floor.dispose();
      built.floorMat.dispose();
      built.tiles.dispose();
      for (const m of [built.vest, built.trousers, built.skin]) m.dispose();
      for (const g of Object.values(built.parts)) g.dispose();
    },
    [built],
  );
  if (built === null) return null;
  return (
    <>
      <primitive object={built.tiles} />
      <primitive object={built.people} />
    </>
  );
}
