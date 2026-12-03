import * as THREE from 'three';
import type { World } from '../../world';
import type { LayerId } from '../layers';
import { addTo, unitGeometries } from './instances';
import { createMaterials, type Materials } from './materials';
import { buildChargers } from './parts/chargers';
import { newLoads, palletGeometry, type PartContext } from './parts/common';
import { buildDocks } from './parts/docks';
import { buildMarkings } from './parts/markings';
import { buildPacking } from './parts/packing';
import { buildPeople } from './parts/people';
import { addBulkStacks, buildRacking } from './parts/racking';
import { buildRooms } from './parts/rooms';
import { buildShell } from './parts/shell';
import { buildSite } from './parts/site';
import { buildSignage } from './parts/signage';
import { buildNavGrid, buildZones } from './parts/zones';

export interface StaticScene {
  root: THREE.Group;
  /** Groups the LAYERS panel shows or hides; everything else is always drawn. */
  layers: Partial<Record<LayerId, THREE.Group>>;
  /** Trusses and light fittings, hidden in the top-down view. */
  overhead: THREE.Object3D;
  mats: Materials;
  dispose(): void;
}

/**
 * Everything in the warehouse that does not move, built once from the World as plain three.js
 * objects (instanced meshes). The React scene mounts `root`; tests count its meshes.
 */
export function buildStaticScene(world: World): StaticScene {
  const mats = createMaterials();
  const geo = unitGeometries();
  const ctx: PartContext = { world, mats, geo, loads: newLoads(), owned: [] };
  const root = new THREE.Group();
  root.name = 'warehouse';

  const racking = buildRacking(ctx);
  addBulkStacks(ctx);
  const markings = buildMarkings(ctx);
  const zones = buildZones(ctx);
  const people = buildPeople(ctx);
  const nav = buildNavGrid(ctx);
  nav.visible = false;

  const shell = buildShell(ctx);
  root.add(
    buildSite(ctx),
    shell,
    racking,
    buildDocks(ctx),
    buildPacking(ctx),
    buildRooms(ctx),
    buildChargers(ctx),
    buildSignage(ctx),
    markings,
    zones,
    people,
    nav,
  );

  // pallets outside the racking (staging lanes, bulk store, forks): one mesh per part type
  const pallet = palletGeometry();
  ctx.owned.push(pallet);
  const loose = new THREE.Group();
  loose.name = 'loose-loads';
  addTo(
    loose,
    ctx.loads.pallets.build('pallets', pallet, mats.pallet, { castShadow: true }),
    ctx.loads.wrapped.build('wrapped-loads', geo.box, mats.wrap, {
      castShadow: true,
      receiveShadow: true,
    }),
    ctx.loads.cartons.build('cartons', geo.box, mats.carton, { castShadow: true }),
  );
  root.add(loose);
  root.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
  });
  root.updateMatrixWorld(true);

  return {
    root,
    layers: { racking, markings, zones, people, nav },
    overhead: shell.getObjectByName('overhead') ?? new THREE.Group(),
    mats,
    dispose() {
      root.traverse((o) => {
        const d = o.userData.dispose;
        if (typeof d === 'function') (d as () => void)();
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
      for (const g of ctx.owned) g.dispose();
      for (const g of Object.values(geo)) g.dispose();
      mats.dispose();
    },
  };
}

/** Show or hide the groups the LAYERS panel controls. */
export function applyLayers(
  s: Pick<StaticScene, 'layers'>,
  layers: Record<LayerId, boolean>,
): void {
  for (const [id, g] of Object.entries(s.layers)) {
    if (g !== undefined) g.visible = layers[id as LayerId];
  }
}

/** Meshes (including instanced meshes, lines and points) in an object tree. */
export function countDrawables(root: THREE.Object3D): {
  meshes: number;
  instances: number;
  triangles: number;
} {
  let meshes = 0;
  let instances = 0;
  let triangles = 0;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
      meshes++;
      const n = o instanceof THREE.InstancedMesh ? o.count : 1;
      instances += n;
      if (o instanceof THREE.Mesh) {
        const g = o.geometry;
        const tris = (g.index !== null ? g.index.count : g.getAttribute('position').count) / 3;
        triangles += tris * n;
      }
    }
  });
  return { meshes, instances, triangles };
}
