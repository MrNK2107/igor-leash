// @vitest-environment jsdom
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AMR_URDF, amrPrototype, instantiateAmr, LIFT_JOINT, LIFT_UP, parseAmr } from './urdf';

afterEach(() => vi.restoreAllMocks());

describe('URDF robots in the browser', () => {
  it('parses the generated URDF Gazebo spawns, with the joints the scene drives', () => {
    for (const text of Object.values(AMR_URDF)) {
      const robot = parseAmr(text);
      expect(robot.joints.left_wheel_joint?.jointType).toBe('continuous');
      expect(robot.joints.right_wheel_joint?.jointType).toBe('continuous');
      expect(robot.joints[LIFT_JOINT]?.jointType).toBe('prismatic');
      expect(robot.links.lidar_link).toBeDefined();
      expect(robot.links.tower_light).toBeDefined();
      expect(robot.links.camera_link).toBeDefined();
    }
  });

  it('raises the lift deck by exactly the lift joint value', () => {
    const robot = parseAmr(AMR_URDF.full);
    const deck = robot.links.lift_deck;
    if (deck === undefined) throw new Error('no lift_deck');
    const at = () => {
      robot.updateMatrixWorld(true);
      return new THREE.Vector3().setFromMatrixPosition(deck.matrixWorld);
    };
    const down = at();
    robot.setJointValue(LIFT_JOINT, LIFT_UP);
    const up = at();
    expect(LIFT_UP).toBe(0.06);
    expect(up.z - down.z).toBeCloseTo(0.06, 6);
    expect(up.x).toBeCloseTo(down.x, 6);
  });

  it('bundles the URDF: nothing is fetched while parsing and instancing', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const open = vi.spyOn(XMLHttpRequest.prototype, 'open');
    const proto = amrPrototype('full');
    const a = instantiateAmr(proto, new THREE.Object3D());
    expect(a.wheels).toHaveLength(2);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    expect(AMR_URDF.full).toMatch(/<robot name="igor_amr"/);
    expect(AMR_URDF.full).not.toMatch(/<mesh /);
  });

  it('merges the visuals into four meshes per robot, each robot with its own tower light', () => {
    const proto = amrPrototype('basic');
    const a = instantiateAmr(proto, new THREE.Object3D());
    const b = instantiateAmr(proto, new THREE.Object3D());
    let meshes = 0;
    a.root.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes++;
    });
    expect(meshes).toBe(4);
    expect(a.light).not.toBe(b.light);
    a.light.emissive.set('#ff0000');
    expect(b.light.emissive.getHexString()).not.toBe('ff0000');
    // y-up in the scene: the robot's top (tower light, mast) is above the floor
    a.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(a.root);
    expect(box.max.y).toBeGreaterThan(0.3);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.01);
    expect(box.max.x - box.min.x).toBeGreaterThan(0.6);
  });
});
