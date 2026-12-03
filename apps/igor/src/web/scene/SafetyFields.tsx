import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { World } from '../../world';
import { FOOTPRINT, LIDAR } from '../../world/safetyFields';
import type { IgorStore } from '../store';
import { beamAngle, hitName, lidarObstacles, scan } from './browserLidar';
import { FIELD, type Fleet } from './fleet';
import { bandFor, FieldOverlay, fieldHit } from './safetyFields.view';
import { FULL_ROBOTS } from './UrdfRobots';

/**
 * Safety fields and browser lidar (igor-amr task 13). Every robot shows the protective and
 * warning fields of its current speed band; robots 1 and 2 (the Gazebo sensor robots) also run
 * the browser lidar at LIDAR.rateHz, drawn as red points, and their field state ("slowing",
 * "stopped") goes to the robot label and, with what the lidar saw and how far away, to the store
 * for the INSPECTOR. Display only: nothing here can move or stop a robot.
 */
export function SafetyFields(props: {
  world: World;
  fleet: Fleet;
  visible: boolean;
  store: IgorStore;
}) {
  const { world, fleet, visible, store } = props;
  const lidarRobots = Math.min(FULL_ROBOTS, fleet.n);
  const built = useMemo(() => {
    const overlay = new FieldOverlay(fleet.n);
    const obstacles = lidarObstacles(world);
    const ranges = Array.from({ length: lidarRobots }, () => new Float32Array(LIDAR.samples));
    const others = new Float64Array(Math.max(0, fleet.n - 1) * 3);
    const otherIds: string[][] = fleet.ids.map((_, i) => fleet.ids.filter((__, j) => j !== i));
    const pose = { x: 0, z: 0, yaw: 0 };
    const pointPos = new Float32Array(lidarRobots * LIDAR.samples * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(pointPos, 3).setUsage(THREE.DynamicDrawUsage),
    );
    g.setDrawRange(0, 0);
    const points = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        color: '#ff5a5a',
        size: 3,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    points.name = 'lidar-points';
    points.frustumCulled = false;
    points.renderOrder = 14;
    overlay.group.add(points);
    return {
      overlay,
      obstacles,
      ranges,
      others,
      otherIds,
      pose,
      pointPos,
      points,
      lastScan: -Infinity,
    };
  }, [world, fleet, lidarRobots]);
  useEffect(
    () => () => {
      built.overlay.dispose();
      built.points.geometry.dispose();
      (built.points.material as THREE.Material).dispose();
    },
    [built],
  );

  useFrame(({ clock }) => {
    const now = clock.elapsedTime;
    if (visible && now - built.lastScan >= 1 / LIDAR.rateHz) {
      built.lastScan = now;
      let p = 0;
      for (let i = 0; i < lidarRobots; i++) {
        // the other robots' footprints, packed x, z, yaw
        let k = 0;
        for (let j = 0; j < fleet.n; j++) {
          if (j === i) continue;
          built.others[k++] = fleet.x[j] ?? 0;
          built.others[k++] = fleet.z[j] ?? 0;
          built.others[k++] = fleet.yaw[j] ?? 0;
        }
        const yaw = fleet.yaw[i] ?? 0;
        built.pose.x = fleet.x[i] ?? 0;
        built.pose.z = fleet.z[i] ?? 0;
        built.pose.yaw = yaw;
        const r = built.ranges[i];
        if (r === undefined) continue;
        const recorded = fleet.scans[i] ?? null;
        if (recorded !== null && recorded.length > 0) {
          // ROS: the Gazebo lidar as recorded (every `stride`-th beam), not the browser raycast
          r.fill(LIDAR.rangeMax);
          const stride = Math.max(1, Math.round(LIDAR.samples / recorded.length));
          for (let k = 0; k < recorded.length; k++) {
            const cm = recorded[k] ?? -1;
            const b = k * stride;
            if (b < r.length && cm >= 0) r[b] = Math.min(LIDAR.rangeMax, cm / 100);
          }
        } else if (fleet.external) {
          // ROS without a scan for this robot yet: show no points rather than invented ones
          r.fill(LIDAR.rangeMax);
        } else {
          scan(built.obstacles, built.others, FOOTPRINT, built.pose, LIDAR, r);
        }
        const hit = fieldHit(r, bandFor(fleet.speed[i] ?? 0));
        fleet.field[i] = hit.state;
        const ox = built.pose.x + Math.cos(yaw) * LIDAR.mount[0];
        const oz = built.pose.z - Math.sin(yaw) * LIDAR.mount[0];
        const id = fleet.ids[i] ?? '';
        if (hit.state === FIELD.clear) {
          store.getState().setFieldReport(id, null);
        } else {
          const a = yaw + beamAngle(hit.beam);
          const cause = hitName(
            built.obstacles,
            built.others,
            built.otherIds[i] ?? [],
            FOOTPRINT,
            ox + Math.cos(a) * hit.range,
            oz - Math.sin(a) * hit.range,
          );
          store.getState().setFieldReport(id, {
            state: hit.state === FIELD.stopped ? 'stopped' : 'slowing',
            cause,
            distance: Math.round(hit.range * 10) / 10,
          });
        }
        for (let b = 0; b < r.length; b++) {
          const range = r[b] ?? LIDAR.rangeMax;
          if (range >= LIDAR.rangeMax) continue;
          const a = yaw + beamAngle(b);
          built.pointPos[p * 3] = ox + Math.cos(a) * range;
          built.pointPos[p * 3 + 1] = LIDAR.mount[2];
          built.pointPos[p * 3 + 2] = oz - Math.sin(a) * range;
          p++;
        }
      }
      const g = built.points.geometry;
      g.setDrawRange(0, p);
      (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
    if (!visible) {
      for (let i = 0; i < fleet.n; i++) {
        if (fleet.field[i] !== FIELD.clear)
          store.getState().setFieldReport(fleet.ids[i] ?? '', null);
        fleet.field[i] = FIELD.clear;
      }
    }
    built.overlay.update(fleet, visible, fleet.field);
  });

  return <primitive object={built.overlay.group} />;
}
