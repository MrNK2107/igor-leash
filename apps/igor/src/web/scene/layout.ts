import type { Cell } from '../../domain/types';

export const COLORS = {
  bg: '#0b0d14',
  floor: '#1a1f2e',
  grid: '#232a3d',
  shelf: '#2b2f3f',
  shelfTrim: '#3b4262',
  lantern: '#ffb454',
  trail: '#8be9fd',
  nogo: '#ff4d4d',
  human: '#4d9fff',
  slow: '#ffcc33',
  rejected: '#ff6b6b',
  charger: '#7bd88f',
  pallet: '#c98f3f',
} as const;

export const ZONE_COLOR = { 'no-go': COLORS.nogo, human: COLORS.human, slow: COLORS.slow } as const;
export const ZONE_WORD = { 'no-go': 'NO-GO', human: 'HUMAN', slow: 'SLOW' } as const;

/** Grid size, set once per scene from the world. */
export interface Dims {
  width: number;
  height: number;
}

/** World X of a (possibly fractional) cell column: the centre of cell x is x + 0.5. */
export const worldX = (d: Dims, x: number): number => x + 0.5 - d.width / 2;
/** World Z of a (possibly fractional) cell row. */
export const worldZ = (d: Dims, y: number): number => y + 0.5 - d.height / 2;

export function centroid(d: Dims, cells: readonly Cell[]): [number, number] {
  if (cells.length === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const c of cells) {
    sx += c.x;
    sy += c.y;
  }
  return [worldX(d, sx / cells.length), worldZ(d, sy / cells.length)];
}

/** Outline of a cell set as line segments (x0, z0, x1, z1 in world units). */
export function outlineSegments(d: Dims, cells: readonly Cell[]): Float32Array {
  const has = new Set(cells.map((c) => `${c.x},${c.y}`));
  const out: number[] = [];
  const edge = (x0: number, z0: number, x1: number, z1: number) => {
    out.push(x0 - d.width / 2, 0, z0 - d.height / 2, x1 - d.width / 2, 0, z1 - d.height / 2);
  };
  for (const c of cells) {
    if (!has.has(`${c.x},${c.y - 1}`)) edge(c.x, c.y, c.x + 1, c.y);
    if (!has.has(`${c.x},${c.y + 1}`)) edge(c.x, c.y + 1, c.x + 1, c.y + 1);
    if (!has.has(`${c.x - 1},${c.y}`)) edge(c.x, c.y, c.x, c.y + 1);
    if (!has.has(`${c.x + 1},${c.y}`)) edge(c.x + 1, c.y, c.x + 1, c.y + 1);
  }
  return new Float32Array(out);
}

/** Default viewing angle on wide canvases; steeper views are used when the canvas is narrower. */
export const BASE_ELEVATION = (52 * Math.PI) / 180;
const MAX_ELEVATION = (72 * Math.PI) / 180;
/** Floor margin (cells) and framing slack used by the perspective fit. */
const FIT_PAD = 0.6;
const FIT_MARGIN = 1.08;

/**
 * Elevation (radians) at which the tilted floor looks as wide-to-tall as the canvas: wide canvases keep
 * the base angle, narrower ones look down more steeply so the floor fills the height.
 */
export function fitElevation(d: Dims, aspect: number): number {
  const sin = d.width / (d.height * Math.max(0.3, aspect));
  const e = Math.asin(Math.min(1, Math.max(Math.sin(BASE_ELEVATION), sin)));
  return Math.min(MAX_ELEVATION, Math.round(e * 100) / 100);
}

/**
 * Camera distance that fits the floor's bounding box (plus a small pad) inside both the vertical and the
 * horizontal field of view, for a camera looking at the floor centre from `elevationRad`.
 * The nearest edge is the widest on screen, so it sets the horizontal limit.
 */
export function fitDistance(d: Dims, aspect: number, fovDeg: number, elevationRad: number): number {
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * Math.max(0.3, aspect);
  const halfW = d.width / 2 + FIT_PAD;
  const halfD = d.height / 2 + FIT_PAD;
  const near = halfD * Math.cos(elevationRad);
  const byWidth = (halfW * FIT_MARGIN) / tanH + near;
  const byHeight = (halfD * Math.sin(elevationRad) * FIT_MARGIN) / tanV + near;
  return Math.max(byWidth, byHeight);
}
