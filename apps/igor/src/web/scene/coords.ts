import type { Facing } from '../../world';

/**
 * Scene coordinates are World metres (igor-world design 2): +X east, +Z south, +Y up, origin at
 * the building's north-west corner. Planning cell (x, y) has its centre at (x + 0.5, y + 0.5).
 * Fractional cells (interpolated robot poses) map the same way.
 */
export function cellToMetric(x: number, y: number): { x: number; z: number } {
  return { x: x + 0.5, z: y + 0.5 };
}

/**
 * Yaw (rotation about +Y, radians) of something whose local forward axis is +X (the URDF
 * convention once z-up is turned into y-up), pointing along the floor direction (dx, dz).
 */
export function yawOfDirection(dx: number, dz: number): number {
  return Math.atan2(-dz, dx);
}

const FACING_YAW: Readonly<Record<Facing, number>> = {
  E: 0,
  N: Math.PI / 2,
  W: Math.PI,
  S: -Math.PI / 2,
};

/** Yaw of a robot facing a compass direction (forward axis +X). */
export function yawOfFacing(f: Facing): number {
  return FACING_YAW[f];
}

/**
 * The World's person and forklift headings are radians clockwise from north seen from above.
 * Models built facing north (-Z) take this rotation about +Y.
 */
export function headingToRotY(heading: number): number {
  return -heading;
}

/** Stable 0..1 hash of a string, for decorative variety only (box colours, conveyor cartons). */
export function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}
