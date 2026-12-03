import * as THREE from 'three';
import URDFLoader, { type URDFJoint, type URDFLink, type URDFRobot } from 'urdf-loader';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
// The same generated URDF files Gazebo spawns (igor-amr design 5), bundled as strings: the
// browser never fetches them and never needs xacro.
import basicUrdf from '../../../../../ros/igor_description/urdf/generated/igor_amr_basic.urdf?raw';
import fullUrdf from '../../../../../ros/igor_description/urdf/generated/igor_amr_full.urdf?raw';

export const AMR_URDF = { full: fullUrdf, basic: basicUrdf } as const;
export type AmrVariant = keyof typeof AMR_URDF;

export const WHEEL_JOINTS = ['left_wheel_joint', 'right_wheel_joint'] as const;
export const LIFT_JOINT = 'lift_joint';
/** Lift travel of `lift_joint` when carrying a pallet (the joint's upper limit in the URDF). */
export const LIFT_UP = 0.06;

/**
 * Parse a URDF string with urdf-loader. Primitive geometry only (the IGOR AMR has no mesh
 * files); a mesh reference would be a bundling bug, so the mesh callback refuses to load one.
 */
export function parseAmr(text: string): URDFRobot {
  const loader = new URDFLoader();
  loader.parseVisual = true;
  loader.parseCollision = false;
  loader.loadMeshCb = (url, _manager, _material, done) => {
    done(new THREE.Object3D(), new Error(`the IGOR AMR must not reference mesh files (${url})`));
  };
  return loader.parse(text);
}

/** Scene materials for the URDF colours, keyed by URDF material name. */
export type AmrMaterials = Map<string, THREE.Material>;

const FINISH: Readonly<Record<string, { roughness: number; metalness: number }>> = {
  igor_shell: { roughness: 0.38, metalness: 0.15 },
  igor_skirt: { roughness: 0.7, metalness: 0.2 },
  igor_deck: { roughness: 0.55, metalness: 0.5 },
  igor_rubber: { roughness: 0.95, metalness: 0 },
  igor_steel: { roughness: 0.35, metalness: 0.85 },
  igor_sensor: { roughness: 0.3, metalness: 0.3 },
  igor_bumper: { roughness: 0.6, metalness: 0 },
  igor_copper: { roughness: 0.3, metalness: 0.9 },
};
export const LIGHT_MATERIAL = 'igor_light';

/** One shared standard material per URDF colour; the tower light is emissive. */
export function amrMaterials(robot: URDFRobot): AmrMaterials {
  const out: AmrMaterials = new Map();
  robot.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const src = o.material as THREE.MeshPhongMaterial;
    if (out.has(src.name)) return;
    if (src.name === LIGHT_MATERIAL) {
      out.set(
        src.name,
        new THREE.MeshStandardMaterial({
          color: src.color,
          emissive: src.color,
          emissiveIntensity: 1.6,
          roughness: 0.3,
          name: src.name,
        }),
      );
      return;
    }
    const f = FINISH[src.name] ?? { roughness: 0.6, metalness: 0.2 };
    out.set(src.name, new THREE.MeshStandardMaterial({ color: src.color, ...f, name: src.name }));
  });
  return out;
}

const isLink = (o: THREE.Object3D): o is URDFLink => (o as Partial<URDFLink>).isURDFLink === true;
const isJoint = (o: THREE.Object3D | null): o is URDFJoint =>
  o !== null && (o as Partial<URDFJoint>).isURDFJoint === true;

/** The nearest link that moves on its own: the robot root or a link behind a non-fixed joint. */
function anchorOf(robot: URDFRobot, mesh: THREE.Object3D): URDFLink {
  let p = mesh.parent;
  while (p !== null) {
    if (p === robot) return robot;
    if (isLink(p) && isJoint(p.parent) && p.parent.jointType !== 'fixed') return p;
    p = p.parent;
  }
  return robot;
}

/**
 * Collapse the URDF's visuals into one multi-material mesh per moving link (base, two wheels,
 * lift deck): 23 primitives become 4 meshes, so six robots stay well inside the scene budget.
 * The link and joint tree is kept, so joints still move exactly what they move in Gazebo.
 */
export function mergeVisuals(robot: URDFRobot, mats: AmrMaterials): void {
  robot.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  robot.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  const byAnchor = new Map<URDFLink, Map<string, THREE.BufferGeometry[]>>();
  const inv = new THREE.Matrix4();
  for (const m of meshes) {
    const anchor = anchorOf(robot, m);
    inv.copy(anchor.matrixWorld).invert();
    const g = m.geometry
      .clone()
      .applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const flat = g.index !== null ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    const name = (m.material as THREE.Material).name;
    const perMat = byAnchor.get(anchor) ?? new Map<string, THREE.BufferGeometry[]>();
    perMat.set(name, [...(perMat.get(name) ?? []), flat]);
    byAnchor.set(anchor, perMat);
  }
  for (const m of meshes) {
    const holder = m.parent;
    if (holder !== null && (holder as { isURDFVisual?: boolean }).isURDFVisual === true) {
      holder.parent?.remove(holder);
    } else {
      m.parent?.remove(m);
    }
  }
  for (const [anchor, perMat] of byAnchor) {
    const names = [...perMat.keys()].sort();
    const parts = names.map((n) => {
      const list = perMat.get(n) ?? [];
      const merged = mergeGeometries(list, false);
      for (const x of list) x.dispose();
      return merged;
    });
    const geometry = mergeGeometries(parts, true);
    for (const p of parts) p.dispose();
    const materials = names.map(
      (n) => mats.get(n) ?? new THREE.MeshStandardMaterial({ color: '#888888' }),
    );
    const mesh = new THREE.Mesh(geometry, materials);
    mesh.name = `${anchor.name}-body`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    anchor.add(mesh);
  }
}

/** A robot ready to place: the URDF tree inside a y-up wrapper, and its own tower light. */
export interface AmrInstance {
  /** Position on the floor and yaw about +Y go here. */
  root: THREE.Group;
  robot: URDFRobot;
  light: THREE.MeshStandardMaterial;
  wheels: URDFJoint[];
  lift: URDFJoint | undefined;
  /** The pallet and load shown on the lift deck while carrying. */
  cargo: THREE.Object3D;
}

/** Prepared prototype per variant: parsed once, merged once, cloned per robot. */
export interface AmrPrototype {
  robot: URDFRobot;
  mats: AmrMaterials;
}

export function amrPrototype(variant: AmrVariant): AmrPrototype {
  const robot = parseAmr(AMR_URDF[variant]);
  const mats = amrMaterials(robot);
  mergeVisuals(robot, mats);
  return { robot, mats };
}

const q = new THREE.Quaternion();

/** Turn a wheel (continuous joint) without allocating: what `setJointValue` does, minus arrays. */
export function setWheelAngle(joint: URDFJoint, angle: number): void {
  const j = joint as URDFJoint & { origQuaternion: THREE.Quaternion | null };
  if (j.origQuaternion === null || j.origQuaternion === undefined) joint.setJointValue(0);
  const orig = j.origQuaternion;
  if (orig === null) return;
  joint.quaternion.copy(q.setFromAxisAngle(joint.axis, angle)).premultiply(orig);
}

/**
 * Clone a prototype for one robot. `cargo` is a pallet + load mesh (y-up geometry) that is put
 * on top of the lift deck; the tower light gets its own material so its colour can follow the
 * robot's status.
 */
export function instantiateAmr(proto: AmrPrototype, cargoMesh: THREE.Object3D): AmrInstance {
  const robot = proto.robot.clone(true) as URDFRobot;
  const base = proto.mats.get(LIGHT_MATERIAL);
  const light =
    base instanceof THREE.MeshStandardMaterial ? base.clone() : new THREE.MeshStandardMaterial();
  robot.traverse((o) => {
    if (o instanceof THREE.Mesh && Array.isArray(o.material)) {
      o.material = o.material.map((m) => (m.name === LIGHT_MATERIAL ? light : m));
    }
  });
  const wheels = WHEEL_JOINTS.map((n) => robot.joints[n]).filter(
    (j): j is URDFJoint => j !== undefined,
  );
  for (const w of wheels) w.setJointValue(0);
  const lift = robot.joints[LIFT_JOINT];
  lift?.setJointValue(0);

  const deck = robot.links.lift_deck;
  const cargo = cargoMesh;
  cargo.visible = false;
  if (deck !== undefined) {
    // put the pallet on the deck's top face (deck geometry is in the link frame, z up)
    const body = deck.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh | undefined;
    body?.geometry.computeBoundingBox();
    const top = body?.geometry.boundingBox?.max.z ?? 0.015;
    cargo.position.set(0, 0, top);
    cargo.rotation.set(Math.PI / 2, 0, 0);
    deck.add(cargo);
  }

  const root = new THREE.Group();
  const upright = new THREE.Group();
  // URDF is z-up (x forward, y left); the scene is y-up with +X east. One fixed rotation.
  upright.rotation.x = -Math.PI / 2;
  upright.add(robot);
  root.add(upright);
  return { root, robot, light, wheels, lift, cargo };
}
