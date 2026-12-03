import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fleetColour } from '../fleetView';
import { palletGeometry } from './parts/common';
import { STATUS_COLOUR, type Fleet } from './fleet';
import { amrPrototype, instantiateAmr, LIFT_UP, setWheelAngle, type AmrInstance } from './urdf';

/** Robots 1 and 2 are the "full" sensor robots in Gazebo (lidar, camera); the rest are basic. */
export const FULL_ROBOTS = 2;
const WHEEL_RADIUS = 0.08;
const HALF_TRACK = 0.22;

/**
 * A tote pallet with a carton load, as one two-material geometry (y-up, origin at the pallet
 * base). It is smaller than the deck and sits behind the lidar, low enough that the body, the
 * lidar puck, the mast and the tower light stay visible: a carrying robot still reads as a robot.
 */
function cargoGeometry(): THREE.BufferGeometry {
  const back = -0.08;
  const pallet = palletGeometry().scale(0.56, 0.8, 0.44).translate(back, 0, 0);
  const load = new THREE.BoxGeometry(0.48, 0.22, 0.38).translate(back, 0.115 + 0.11, 0);
  const g = mergeGeometries([pallet.toNonIndexed(), load.toNonIndexed()], true);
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
    const cargoMats = [
      new THREE.MeshStandardMaterial({ color: '#8a6038', roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: '#c89a62', roughness: 0.8 }),
    ];
    // fleet accent: a coloured band round the chassis and a ring on the floor, one colour per
    // robot (the same colour as its tag and its FLEET row)
    const bandGeo = new THREE.BoxGeometry(0.712, 0.05, 0.512);
    const ringGeo = new THREE.RingGeometry(0.6, 0.72, 40).rotateX(-Math.PI / 2);
    const accentMats: THREE.Material[] = [];
    const robots: AmrInstance[] = fleet.ids.map((_, i) => {
      const cargo = new THREE.Mesh(cargoGeo, cargoMats);
      cargo.castShadow = true;
      const amr = instantiateAmr(i < FULL_ROBOTS ? full : basic, cargo);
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
    return { full, basic, cargoGeo, cargoMats, bandGeo, ringGeo, accentMats, robots };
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
      const px = memo.px[i] ?? NaN;
      if (!Number.isNaN(px)) {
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
      if (memo.lift[i] !== carrying) {
        memo.lift[i] = carrying;
        r.lift?.setJointValue(carrying === 1 ? LIFT_UP : 0);
        r.cargo.visible = carrying === 1;
      }
      const status = fleet.status[i] ?? 0;
      if (memo.status[i] !== status) {
        memo.status[i] = status;
        const c = STATUS_COLOUR[status] ?? '#7bd88f';
        r.light.color.set(c);
        r.light.emissive.set(c);
      }
    }
  });

  return (
    <group name="robots">
      {built.robots.map((r, i) => (
        <primitive key={fleet.ids[i]} object={r.root} />
      ))}
    </group>
  );
}
