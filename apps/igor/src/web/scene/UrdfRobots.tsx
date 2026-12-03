import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fleetColour } from '../fleetView';
import { palletGeometry } from './parts/common';
import { ROS_LIGHT_COLOUR, STATUS_COLOUR, type Fleet } from './fleet';
import { amrPrototype, instantiateAmr, LIFT_UP, setWheelAngle, type AmrInstance } from './urdf';

/** Robots 1 and 2 are the "full" sensor robots in Gazebo (lidar, camera); the rest are basic. */
export const FULL_ROBOTS = 2;
const WHEEL_RADIUS = 0.08;
const HALF_TRACK = 0.22;
const shadowPose = new THREE.Object3D();

/**
 * A tote pallet with a carton load, as one single-material geometry with vertex colours (y-up,
 * origin at the pallet base): one draw call per carrying robot. It is smaller than the deck and sits behind the lidar, low enough that the body, the
 * lidar puck, the mast and the tower light stay visible: a carrying robot still reads as a robot.
 */
/** Gives every vertex of g one colour. */
function paint(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

function cargoGeometry(): THREE.BufferGeometry {
  const back = -0.08;
  const pallet = palletGeometry().scale(0.56, 0.8, 0.44).translate(back, 0, 0);
  const load = new THREE.BoxGeometry(0.48, 0.22, 0.38).translate(back, 0.115 + 0.11, 0);
  const g = mergeGeometries(
    [paint(pallet.toNonIndexed(), '#8a6038'), paint(load.toNonIndexed(), '#c89a62')],
    false,
  );
  pallet.dispose();
  load.dispose();
  return g;
}

/**
 * The fleet as URDF robots (igor-amr task 12): the same generated URDF Gazebo spawns, parsed by
 * urdf-loader. Wheel joints turn with the distance driven (and against each other when the robot
 * turns on the spot), the lift joint rises while carrying, the tower light follows the status.
 */
export function UrdfRobots(props: { fleet: Fleet }) {
  const { fleet } = props;
  const built = useMemo(() => {
    const full = amrPrototype('full');
    const basic = amrPrototype('basic');
    const cargoGeo = cargoGeometry();
    const cargoMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const cargoMats = [cargoMat];
    // fleet accent: a coloured band round the chassis and a ring on the floor, one colour per
    // robot (the same colour as its tag and its FLEET row)
    const bandGeo = new THREE.BoxGeometry(0.712, 0.05, 0.512);
    const ringGeo = new THREE.RingGeometry(0.6, 0.72, 40).rotateX(-Math.PI / 2);
    const accentMats: THREE.Material[] = [];
    const robots: AmrInstance[] = fleet.ids.map((_, i) => {
      const cargo = new THREE.Mesh(cargoGeo, cargoMat);
      const amr = instantiateAmr(i < FULL_ROBOTS ? full : basic, cargo);
      // robots cast their shadow through one shared proxy (below), not 12 draw calls each
      amr.root.traverse((o) => {
        if (o instanceof THREE.Mesh && o !== cargo) o.castShadow = false;
      });
      const colour = fleetColour(i);
      const bandMat = new THREE.MeshStandardMaterial({
        color: colour,
        emissive: colour,
        emissiveIntensity: 0.9,
        roughness: 0.5,
      });
      const ringMat = new THREE.MeshBasicMaterial({
        color: colour,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        toneMapped: false,
      });
      accentMats.push(bandMat, ringMat);
      const band = new THREE.Mesh(bandGeo, bandMat);
      band.name = 'fleet-band';
      band.position.y = 0.205;
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.name = 'fleet-ring';
      ring.position.y = 0.022;
      ring.renderOrder = 6;
      amr.root.add(band, ring);
      return amr;
    });
    // One instanced box per robot, invisible in the colour pass and drawn only into the shadow
    // map: the whole fleet's shadows cost two draw calls (renderer.info counts the shadow pass).
    const shadowGeo = new THREE.BoxGeometry(0.7, 0.46, 0.5).translate(0, 0.25, 0);
    const shadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, fleet.n);
    shadows.name = 'robot-shadows';
    shadows.castShadow = true;
    shadows.frustumCulled = false;
    return {
      full,
      basic,
      cargoGeo,
      cargoMats,
      bandGeo,
      ringGeo,
      accentMats,
      robots,
      shadows,
      shadowGeo,
      shadowMat,
    };
  }, [fleet]);

  useEffect(
    () => () => {
      for (const proto of [built.full, built.basic]) {
        proto.robot.traverse((o) => {
          if (o instanceof THREE.Mesh) o.geometry.dispose();
        });
        for (const m of proto.mats.values()) m.dispose();
      }
      for (const r of built.robots) r.light.dispose();
      built.cargoGeo.dispose();
      for (const m of built.cargoMats) m.dispose();
      built.bandGeo.dispose();
      built.ringGeo.dispose();
      built.shadows.dispose();
      built.shadowGeo.dispose();
      built.shadowMat.dispose();
      for (const m of built.accentMats) m.dispose();
    },
    [built],
  );

  // per robot: last pose (for wheel odometry), wheel angles, shown status and lift state
  const memo = useMemo(
    () => ({
      px: new Float64Array(fleet.n).fill(NaN),
      pz: new Float64Array(fleet.n),
      pyaw: new Float64Array(fleet.n),
      left: new Float64Array(fleet.n),
      right: new Float64Array(fleet.n),
      status: new Int16Array(fleet.n).fill(-1),
      lift: new Int8Array(fleet.n).fill(-1),
    }),
    [fleet],
  );

  useFrame(() => {
    for (let i = 0; i < fleet.n; i++) {
      const r = built.robots[i];
      if (r === undefined) continue;
      const x = fleet.x[i] ?? 0;
      const z = fleet.z[i] ?? 0;
      const yaw = fleet.yaw[i] ?? 0;
      r.root.position.set(x, 0, z);
      r.root.rotation.y = yaw;
      shadowPose.position.set(x, 0, z);
      shadowPose.rotation.set(0, yaw, 0);
      shadowPose.updateMatrix();
      built.shadows.setMatrixAt(i, shadowPose.matrix);
      const px = memo.px[i] ?? NaN;
      const wl = fleet.wheelLeft[i] ?? NaN;
      if (!Number.isNaN(wl)) {
        // ROS: the wheel joints as Gazebo reported them
        const [lw, rw] = r.wheels;
        if (lw !== undefined) setWheelAngle(lw, wl);
        if (rw !== undefined) setWheelAngle(rw, fleet.wheelRight[i] ?? 0);
      } else if (!Number.isNaN(px)) {
        const dx = x - px;
        const dz = z - (memo.pz[i] ?? 0);
        // forward distance along the heading, and the turn since the last frame
        const fwd = dx * Math.cos(yaw) - dz * Math.sin(yaw);
        const dyaw = Math.atan2(
          Math.sin(yaw - (memo.pyaw[i] ?? 0)),
          Math.cos(yaw - (memo.pyaw[i] ?? 0)),
        );
        if (Math.abs(fwd) < 2 && (fwd !== 0 || dyaw !== 0)) {
          memo.left[i] = (memo.left[i] ?? 0) + (fwd - dyaw * HALF_TRACK) / WHEEL_RADIUS;
          memo.right[i] = (memo.right[i] ?? 0) + (fwd + dyaw * HALF_TRACK) / WHEEL_RADIUS;
          const [lw, rw] = r.wheels;
          if (lw !== undefined) setWheelAngle(lw, memo.left[i] ?? 0);
          if (rw !== undefined) setWheelAngle(rw, memo.right[i] ?? 0);
        }
      }
      memo.px[i] = x;
      memo.pz[i] = z;
      memo.pyaw[i] = yaw;
      const carrying = fleet.carrying[i] ?? 0;
      const lift = fleet.lift[i] ?? NaN;
      if (!Number.isNaN(lift)) {
        // ROS: the lift joint as recorded; the deck carries a load when it is up
        r.lift?.setJointValue(lift);
        r.cargo.visible = carrying === 1;
        memo.lift[i] = -1;
      } else if (memo.lift[i] !== carrying) {
        memo.lift[i] = carrying;
        r.lift?.setJointValue(carrying === 1 ? LIFT_UP : 0);
        r.cargo.visible = carrying === 1;
      }
      // the ROS tower light when ROS sends one, else the browser's status colour
      const light = fleet.light[i] ?? 0;
      const status = light > 0 ? 100 + light : (fleet.status[i] ?? 0);
      if (memo.status[i] !== status) {
        memo.status[i] = status;
        const c =
          light > 0 ? (ROS_LIGHT_COLOUR[light] ?? '#7bd88f') : (STATUS_COLOUR[status] ?? '#7bd88f');
        r.light.color.set(c);
        r.light.emissive.set(c);
      }
    }
    built.shadows.instanceMatrix.needsUpdate = true;
  });

  return (
    <group name="robots">
      {built.robots.map((r, i) => (
        <primitive key={fleet.ids[i]} object={r.root} />
      ))}
      <primitive object={built.shadows} />
    </group>
  );
}
