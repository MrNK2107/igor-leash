import type { World } from '../../world';
import { LIDAR } from '../../world/safetyFields';

/**
 * Browser lidar (igor-amr design 6): a pure 2D ray cast with the same numbers as the Gazebo
 * gpu_lidar (`LIDAR` from the shared field file). Rays start at the lidar mount and hit World
 * solids (walls, racks, conveyors, benches, rooms, columns, pallet stacks), people (discs),
 * forklifts (discs) and other robots (oriented footprints).
 */

export interface LidarSpec {
  samples: number;
  fovRad: number;
  rangeMin: number;
  rangeMax: number;
  mount: readonly [number, number, number] | readonly number[];
}

export interface LidarObstacles {
  /** Axis-aligned boxes x0, z0, x1, z1 (metres). */
  boxes: Float64Array;
  /** Discs x, z, r. */
  discs: Float64Array;
  /** Names per box and per disc ("Rack C-east", "Ana (picker)"), for the INSPECTOR. */
  boxNames?: readonly string[];
  discNames?: readonly string[];
}

/** Pose on the floor: metres, yaw about +Y (0 = east, forward axis +X). */
export interface FloorPose {
  x: number;
  z: number;
  yaw: number;
}

/** Robot footprint for other robots (the shared field file's numbers). */
export interface Footprint {
  length: number;
  width: number;
}

/**
 * Obstacles of a World at lidar height. Wall openings that reach the floor (doors, docks) are
 * gaps; windows higher than the lidar are not.
 */
export function lidarObstacles(world: World, mountHeight = LIDAR.mount[2]): LidarObstacles {
  const boxes: number[] = [];
  const discs: number[] = [];
  const boxNames: string[] = [];
  const discNames: string[] = [];
  for (const w of world.walls) {
    const alongX = w.side === 'N' || w.side === 'S';
    const len = alongX ? w.rect.x1 - w.rect.x0 : w.rect.z1 - w.rect.z0;
    const gaps = w.openings
      .filter((o) => o.sill <= mountHeight && o.sill + o.height >= mountHeight)
      .map((o) => [o.along, o.along + o.width] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    let a = 0;
    const push = (a0: number, a1: number) => {
      if (a1 - a0 < 1e-6) return;
      if (alongX) boxes.push(w.rect.x0 + a0, w.rect.z0, w.rect.x0 + a1, w.rect.z1);
      else boxes.push(w.rect.x0, w.rect.z0 + a0, w.rect.x1, w.rect.z0 + a1);
      boxNames.push(w.name);
    };
    for (const [g0, g1] of gaps) {
      push(a, g0);
      a = Math.max(a, g1);
    }
    push(a, len);
  }
  const solids = [
    ...world.racks,
    ...world.conveyors,
    ...world.workstations,
    ...world.rooms,
    ...world.stacks,
  ];
  for (const { rect: r, name } of solids) {
    boxes.push(r.x0, r.z0, r.x1, r.z1);
    boxNames.push(name);
  }
  for (const c of world.columns) {
    boxes.push(c.x - c.size / 2, c.z - c.size / 2, c.x + c.size / 2, c.z + c.size / 2);
    boxNames.push(c.name);
  }
  for (const i of world.incidents) {
    for (const c of i.cells) {
      boxes.push(c.x + 0.1, c.y + 0.1, c.x + 0.9, c.y + 0.9);
      boxNames.push(i.name);
    }
  }
  for (const p of world.people) {
    discs.push(p.x, p.z, 0.25);
    discNames.push(`${p.name} (${p.role})`);
  }
  for (const f of world.forklifts) {
    discs.push(f.x, f.z, 1.1);
    discNames.push(f.name);
  }
  return {
    boxes: new Float64Array(boxes),
    discs: new Float64Array(discs),
    boxNames,
    discNames,
  };
}

/** Distance along the ray (ox, oz) + t (dx, dz) to an axis-aligned box, or Infinity. */
function rayBox(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): number {
  let tmin = -Infinity;
  let tmax = Infinity;
  if (Math.abs(dx) < 1e-12) {
    if (ox < x0 || ox > x1) return Infinity;
  } else {
    const a = (x0 - ox) / dx;
    const b = (x1 - ox) / dx;
    tmin = Math.max(tmin, Math.min(a, b));
    tmax = Math.min(tmax, Math.max(a, b));
  }
  if (Math.abs(dz) < 1e-12) {
    if (oz < z0 || oz > z1) return Infinity;
  } else {
    const a = (z0 - oz) / dz;
    const b = (z1 - oz) / dz;
    tmin = Math.max(tmin, Math.min(a, b));
    tmax = Math.min(tmax, Math.max(a, b));
  }
  if (tmax < Math.max(0, tmin)) return Infinity;
  // a ray that starts inside a solid sees it at distance 0
  return tmin < 0 ? 0 : tmin;
}

function rayDisc(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  r: number,
): number {
  const fx = ox - cx;
  const fz = oz - cz;
  const b = fx * dx + fz * dz;
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  const t0 = -b - s;
  const t1 = -b + s;
  if (t1 < 0) return Infinity;
  return t0 < 0 ? 0 : t0;
}

/** Beam angle i in the lidar frame (counter-clockwise from forward, ROS convention). */
export function beamAngle(i: number, spec: LidarSpec = LIDAR): number {
  return -spec.fovRad / 2 + (i * spec.fovRad) / Math.max(1, spec.samples - 1);
}

/**
 * One scan: `spec.samples` ranges in metres, `rangeMax` where nothing is hit. `others` holds
 * other robots as x, z, yaw triples. Writes into `out` when given (no allocation per scan).
 */
export function scan(
  obstacles: LidarObstacles,
  others: Float64Array,
  footprint: Footprint,
  pose: FloorPose,
  spec: LidarSpec = LIDAR,
  out: Float32Array = new Float32Array(spec.samples),
): Float32Array {
  const fx = Math.cos(pose.yaw);
  const fz = -Math.sin(pose.yaw);
  // left of the robot, seen from above
  const lx = -Math.sin(pose.yaw);
  const lz = -Math.cos(pose.yaw);
  const mx = spec.mount[0] ?? 0;
  const my = spec.mount[1] ?? 0;
  const ox = pose.x + fx * mx + lx * my;
  const oz = pose.z + fz * mx + lz * my;
  const { boxes, discs } = obstacles;
  const hl = footprint.length / 2;
  const hw = footprint.width / 2;
  for (let i = 0; i < spec.samples; i++) {
    const a = pose.yaw + beamAngle(i, spec);
    const dx = Math.cos(a);
    const dz = -Math.sin(a);
    let best = Infinity;
    for (let k = 0; k + 3 < boxes.length; k += 4) {
      const t = rayBox(
        ox,
        oz,
        dx,
        dz,
        boxes[k] ?? 0,
        boxes[k + 1] ?? 0,
        boxes[k + 2] ?? 0,
        boxes[k + 3] ?? 0,
      );
      if (t >= spec.rangeMin && t < best) best = t;
    }
    for (let k = 0; k + 2 < discs.length; k += 3) {
      const t = rayDisc(ox, oz, dx, dz, discs[k] ?? 0, discs[k + 1] ?? 0, discs[k + 2] ?? 0);
      if (t >= spec.rangeMin && t < best) best = t;
    }
    for (let k = 0; k + 2 < others.length; k += 3) {
      // into the other robot's frame: x forward, z' = left negated (so it stays a plain AABB test)
      const cx = others[k] ?? 0;
      const cz = others[k + 1] ?? 0;
      const yaw = others[k + 2] ?? 0;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const rx = ox - cx;
      const rz = oz - cz;
      const lox = rx * c - rz * s;
      const loz = rx * s + rz * c;
      const ldx = dx * c - dz * s;
      const ldz = dx * s + dz * c;
      const t = rayBox(lox, loz, ldx, ldz, -hl, -hw, hl, hw);
      if (t >= spec.rangeMin && t < best) best = t;
    }
    out[i] = best <= spec.rangeMax ? best : spec.rangeMax;
  }
  return out;
}

/**
 * What a lidar return at floor point (x, z) most likely hit: another robot (by id, `others` as
 * x, z, yaw triples with their ids), a person or forklift, or the named solid it lies on.
 * Display only (the INSPECTOR's "stopped by the safety field: robot-2 at 0.8 m").
 */
export function hitName(
  obstacles: LidarObstacles,
  others: Float64Array,
  otherIds: readonly string[],
  footprint: Footprint,
  x: number,
  z: number,
): string {
  const reach = Math.hypot(footprint.length, footprint.width) / 2 + 0.1;
  for (let k = 0; k * 3 + 2 < others.length; k++) {
    const d = Math.hypot((others[k * 3] ?? 0) - x, (others[k * 3 + 1] ?? 0) - z);
    if (d <= reach) return otherIds[k] ?? 'another robot';
  }
  const { boxes, discs } = obstacles;
  for (let k = 0; k * 3 + 2 < discs.length; k++) {
    const d = Math.hypot((discs[k * 3] ?? 0) - x, (discs[k * 3 + 1] ?? 0) - z);
    if (d <= (discs[k * 3 + 2] ?? 0) + 0.05) return obstacles.discNames?.[k] ?? 'a person';
  }
  for (let k = 0; k * 4 + 3 < boxes.length; k++) {
    const e = 0.05;
    if (
      x >= (boxes[k * 4] ?? 0) - e &&
      x <= (boxes[k * 4 + 2] ?? 0) + e &&
      z >= (boxes[k * 4 + 1] ?? 0) - e &&
      z <= (boxes[k * 4 + 3] ?? 0) + e
    )
      return obstacles.boxNames?.[k] ?? 'an obstacle';
  }
  return 'an obstacle';
}
