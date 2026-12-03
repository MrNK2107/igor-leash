// @vitest-environment jsdom
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { applyEvents, buildWorld, scenarioById } from '../../world';
import { amrPrototype, instantiateAmr } from './urdf';
import { buildStaticScene, countDrawables } from './staticScene';

/** Scene budget (igor-world design): at most 200 meshes in the scene graph, so instancing is a must. */
const BUDGET = 200;

describe('scene budget', () => {
  it('keeps the fulfilment warehouse plus six URDF robots within 200 meshes', () => {
    // jsdom has no 2D canvas; textures fall back to flat colours, which does not change the mesh count
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    const scenario = scenarioById('fulfilment', 'night-pick');
    if (scenario === undefined) throw new Error('no night-pick scenario');
    const world = applyEvents(buildWorld('fulfilment', 1), scenario);
    const statics = buildStaticScene(world);
    const root = new THREE.Group();
    root.add(statics.root);
    const full = amrPrototype('full');
    const basic = amrPrototype('basic');
    for (let i = 0; i < 6; i++) {
      root.add(instantiateAmr(i < 2 ? full : basic, new THREE.Mesh(new THREE.BoxGeometry())).root);
    }
    const c = countDrawables(root);
    console.log(
      `scene budget: ${c.meshes} meshes, ${c.instances} instances, ${Math.round(c.triangles)} triangles`,
    );
    expect(c.meshes).toBeLessThanOrEqual(BUDGET);
    // the instancing carries the detail: thousands of parts behind those meshes
    expect(c.instances).toBeGreaterThan(2000);
    statics.dispose();
  });
});
