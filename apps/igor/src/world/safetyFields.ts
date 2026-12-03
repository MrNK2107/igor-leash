/*
 * The one safety-field file (igor-amr design §6). The robot footprint, the lidar and camera
 * numbers and the speed-banded protective and warning fields live here, and nowhere else: the
 * exporter turns them into `collision_monitor.yaml` and `sensors.yaml` for ROS, and the browser
 * draws the same polygons and runs its lidar with the same numbers.
 *
 * Polygons are in the robot's `base_link` frame: metres, x forward, y left, counter-clockwise.
 * Every outward edge is rounded up to the millimetre, so rounding never shrinks a field.
 */

import { canonicalJson } from './canonical';
import { fnv1a64 } from './hash';

export interface Poly {
  points: [number, number][];
}

export interface Band {
  id: string;
  /** Linear speed range in m/s this band applies to (vMin <= v <= vMax). */
  vMin: number;
  vMax: number;
  protective: Poly;
  warning: Poly;
}

export const FOOTPRINT = { length: 0.7, width: 0.5 } as const;

export const LIDAR = {
  samples: 270,
  fovRad: 4.712389,
  rangeMin: 0.1,
  rangeMax: 12,
  rateHz: 10,
  mount: [0.28, 0, 0.3],
} as const;

export const CAMERA = { width: 640, height: 360, hfovRad: 1.3, rateHz: 5 } as const;

export const BRAKE = {
  reactionS: 0.15,
  decel: 1.5,
  margin: 0.1,
  warningExtra: 0.6,
  sideMargin: 0.1,
} as const;

/** Speed factor the collision monitor applies while something is inside the warning field. */
export const SLOWDOWN_RATIO = 0.4;

/** Forward band edges in m/s; 1.0 is the executor's v_max. */
export const BAND_EDGES = [0, 0.3, 0.6, 1.0] as const;

/** Fastest reverse motion: teleop is clamped to 0.5 m/s and the executor never reverses. */
export const REVERSE_MAX = 0.5;

/**
 * Turn-rate range every band covers, rad/s. The collision monitor ignores a velocity polygon
 * whose bands do not match the command, so the range is wider than any commanded turn.
 */
export const THETA_LIMIT = 3.0;

/** Reaction distance + braking distance + margin, metres. */
export function stoppingDistance(v: number): number {
  const s = Math.abs(v);
  return s * BRAKE.reactionS + (s * s) / (2 * BRAKE.decel) + BRAKE.margin;
}

/** Round outwards to whole millimetres (the epsilon absorbs float noise such as 0.83000000001). */
const upMm = (m: number): number => Math.ceil(m * 1000 - 1e-6) / 1000;

function box(x0: number, x1: number, halfWidth: number): Poly {
  return {
    points: [
      [x0, -halfWidth],
      [x1, -halfWidth],
      [x1, halfWidth],
      [x0, halfWidth],
    ],
  };
}

/**
 * Fields for a band whose fastest speed is `vMax`. Positive speeds give fields ahead of the
 * bumper; a negative `vMax` gives the same fields mirrored behind the robot (teleop reverse).
 */
export function fieldsFor(vMax: number): { protective: Poly; warning: Poly } {
  const half = FOOTPRINT.length / 2;
  const halfWidth = upMm(FOOTPRINT.width / 2 + BRAKE.sideMargin);
  const reach = upMm(half + stoppingDistance(vMax));
  const warnReach = upMm(reach + BRAKE.warningExtra + Math.abs(vMax) * 0.5);
  if (vMax >= 0) {
    return { protective: box(-half, reach, halfWidth), warning: box(-half, warnReach, halfWidth) };
  }
  return { protective: box(-reach, half, halfWidth), warning: box(-warnReach, half, halfWidth) };
}

function makeBands(): Band[] {
  const bands: Band[] = [];
  for (let i = 1; i < BAND_EDGES.length; i++) {
    const vMin = BAND_EDGES[i - 1] as number;
    const vMax = BAND_EDGES[i] as number;
    bands.push({ id: `band_${i - 1}`, vMin, vMax, ...fieldsFor(vMax) });
  }
  bands.push({ id: 'reverse', vMin: -REVERSE_MAX, vMax: 0, ...fieldsFor(-REVERSE_MAX) });
  return bands;
}

export const BANDS: Band[] = makeBands();

const mm = (m: number): number => Math.round(m * 1000);
const polyMm = (p: Poly): number[][] => p.points.map(([x, y]) => [mm(x), mm(y)]);

/** Every number above in integer units (mm, mm/s, ms, µrad, permille), for the hash. */
export function fieldsPayload(): unknown {
  return {
    v: 1,
    footprint: [mm(FOOTPRINT.length), mm(FOOTPRINT.width)],
    lidar: {
      samples: LIDAR.samples,
      fov_urad: Math.round(LIDAR.fovRad * 1e6),
      range_mm: [mm(LIDAR.rangeMin), mm(LIDAR.rangeMax)],
      rate_hz: LIDAR.rateHz,
      mount_mm: LIDAR.mount.map(mm),
    },
    camera: {
      width: CAMERA.width,
      height: CAMERA.height,
      hfov_urad: Math.round(CAMERA.hfovRad * 1e6),
      rate_hz: CAMERA.rateHz,
    },
    brake: {
      reaction_ms: Math.round(BRAKE.reactionS * 1000),
      decel_mm_s2: mm(BRAKE.decel),
      margin_mm: mm(BRAKE.margin),
      warning_extra_mm: mm(BRAKE.warningExtra),
      side_margin_mm: mm(BRAKE.sideMargin),
    },
    slowdown_permille: Math.round(SLOWDOWN_RATIO * 1000),
    theta_mrad_s: Math.round(THETA_LIMIT * 1000),
    bands: BANDS.map((b) => [
      b.id,
      mm(b.vMin),
      mm(b.vMax),
      polyMm(b.protective),
      polyMm(b.warning),
    ]),
  };
}

/** FNV-1a 64 over the canonical JSON of `fieldsPayload()`. */
export function fieldsHash(): string {
  return fnv1a64(canonicalJson(fieldsPayload()));
}
