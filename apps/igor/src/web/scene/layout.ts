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

/** Camera distance that keeps the whole floor in view for a given canvas aspect ratio. */
export function fitDistance(d: Dims, aspect: number, fovDeg: number, elevationRad: number): number {
  const tanHalf = Math.tan((fovDeg * Math.PI) / 360);
  const widthFit = (d.width / 2 + 1.2) / (tanHalf * Math.max(0.3, aspect));
  const depthExtent = d.height * Math.sin(elevationRad) + 1.2 * Math.cos(elevationRad);
  const heightFit = (depthExtent / 2 + 1.0) / tanHalf;
  return Math.max(widthFit, heightFit) * 1.2;
}
