// @vitest-environment jsdom
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { applyEvents, buildWorld, scenarioById } from '../../world';
import { DEFAULT_LAYERS } from '../layers';
import { applyLayers, buildStaticScene } from './staticScene';

/** igor-world task 19: pickers, a supervisor and forklifts, posed from the World inside human zones. */
function fulfilment() {
  const scenario = scenarioById('fulfilment', 'night-pick');
  if (scenario === undefined) throw new Error('no night-pick scenario');
  return applyEvents(buildWorld('fulfilment', 1), scenario);
}

describe('people and forklifts on fulfilment', () => {
  const world = fulfilment();

  it('has pickers, a supervisor and a forklift, each standing inside its human zone', () => {
    const roles = world.people.map((p) => p.role);
    expect(world.people.length).toBeGreaterThanOrEqual(2);
    expect(roles).toContain('picker');
    expect(roles).toContain('supervisor');
    expect(world.forklifts.length).toBeGreaterThanOrEqual(1);
    for (const who of [...world.people, ...world.forklifts]) {
      const zone = world.zones.find((z) => z.id === who.zoneId);
      expect(zone?.kind, `${who.name} zone`).toBe('human');
      const inside = zone?.rects.some(
        (r) => who.x >= r.x0 && who.x <= r.x1 && who.z >= r.z0 && who.z <= r.z1,
      );
      expect(inside, `${who.name} stands inside ${zone?.name}`).toBe(true);
    }
  });

  it('draws them instanced, one instance per figure, and the people layer hides them', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    const statics = buildStaticScene(world);
    const group = statics.layers.people;
    expect(group).toBeDefined();
    const byName = new Map<string, THREE.InstancedMesh>();
    group?.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) byName.set(o.name, o);
    });
    expect(byName.get('people-vests')?.count).toBe(world.people.length);
    expect(byName.get('people-hats')?.count).toBe(world.people.length);
    expect(byName.get('forklifts')?.count).toBe(world.forklifts.length);
    // hi-vis: vests are drawn in a vest colour, not the cloth colour of the legs
    const vest = byName.get('people-vests')?.material as THREE.MeshStandardMaterial;
    const cloth = byName.get('people-legs')?.material as THREE.MeshStandardMaterial;
    expect(vest).not.toBe(cloth);

    applyLayers(statics, DEFAULT_LAYERS);
    const visible = (o: THREE.Object3D): boolean => {
      for (let p: THREE.Object3D | null = o; p !== null; p = p.parent) if (!p.visible) return false;
      return true;
    };
    const forklift = byName.get('forklifts');
    expect(forklift !== undefined && visible(forklift)).toBe(true);
    applyLayers(statics, { ...DEFAULT_LAYERS, people: false });
    for (const m of byName.values()) expect(visible(m)).toBe(false);
    statics.dispose();
  });
});
