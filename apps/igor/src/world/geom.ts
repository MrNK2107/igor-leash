/* Geometry on the floor plan: rectangles in metres and their planning cells. */

import type { Cell, Facing, Rect } from './types';

/** Overlap, in millimetres, above which a footprint claims a cell (requirement 1.10: 1 cm). */
export const CELL_OVERLAP_MM = 10;

export function rect(x0: number, z0: number, x1: number, z1: number): Rect {
  if (!(x0 < x1 && z0 < z1)) throw new Error(`rect: empty rectangle ${x0},${z0} .. ${x1},${z1}`);
  return { x0, z0, x1, z1 };
}

/** The square footprint of planning cell (x, y). */
export function cellRect(c: Cell): Rect {
  return { x0: c.x, z0: c.y, x1: c.x + 1, z1: c.y + 1 };
}

/** Rectangle covering cells x0..x1 and y0..y1 (inclusive). */
export function cellsRect(x0: number, y0: number, x1: number, y1: number): Rect {
  return rect(x0, y0, x1 + 1, y1 + 1);
}

export function rectWidth(r: Rect): number {
  return r.x1 - r.x0;
}

export function rectDepth(r: Rect): number {
  return r.z1 - r.z0;
}

export function rectCentre(r: Rect): [number, number] {
  return [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
}

export function inset(r: Rect, d: number): Rect {
  return rect(r.x0 + d, r.z0 + d, r.x1 - d, r.z1 - d);
}

export function containsPoint(r: Rect, x: number, z: number): boolean {
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
}

const mm = (m: number): number => Math.round(m * 1000);

/** Millimetres of overlap between [a0, a1] and the unit interval [c, c + 1]. */
function overlapMm(a0: number, a1: number, c: number): number {
  return Math.min(mm(a1), mm(c + 1)) - Math.max(mm(a0), mm(c));
}

/**
 * Cells whose interior the rectangle overlaps by more than 1 cm on both axes. Not clipped to any
 * grid: callers clip (nav) or check bounds (validate).
 */
export function rectCells(r: Rect): Cell[] {
  const cells: Cell[] = [];
  for (let y = Math.floor(r.z0); y < Math.ceil(r.z1); y++) {
    if (overlapMm(r.z0, r.z1, y) <= CELL_OVERLAP_MM) continue;
    for (let x = Math.floor(r.x0); x < Math.ceil(r.x1); x++) {
      if (overlapMm(r.x0, r.x1, x) <= CELL_OVERLAP_MM) continue;
      cells.push({ x, y });
    }
  }
  return cells;
}

export function cellKey(c: Cell, width: number): number {
  return c.y * width + c.x;
}

export function inGrid(c: Cell, width: number, height: number): boolean {
  return (
    Number.isInteger(c.x) &&
    Number.isInteger(c.y) &&
    c.x >= 0 &&
    c.y >= 0 &&
    c.x < width &&
    c.y < height
  );
}

/** Unit step for a facing, in (x, z). */
export function facingStep(f: Facing): [number, number] {
  switch (f) {
    case 'N':
      return [0, -1];
    case 'S':
      return [0, 1];
    case 'E':
      return [1, 0];
    case 'W':
      return [-1, 0];
  }
}

/** Heading in radians for a facing: 0 = north, clockwise seen from above. */
export function facingHeading(f: Facing): number {
  return { N: 0, E: Math.PI / 2, S: Math.PI, W: (3 * Math.PI) / 2 }[f];
}

/**
 * A rectangle against one wall of a `width` x `depth` building, in wall-local terms: `along` runs
 * west to east on the N and S walls and north to south on the E and W walls; `inward` is measured
 * from the outer face of the wall into the building (negative values reach into the yard).
 */
export function sideRect(
  side: Facing,
  along0: number,
  along1: number,
  inward0: number,
  inward1: number,
  width: number,
  depth: number,
): Rect {
  switch (side) {
    case 'N':
      return rect(along0, inward0, along1, inward1);
    case 'S':
      return rect(along0, depth - inward1, along1, depth - inward0);
    case 'W':
      return rect(inward0, along0, inward1, along1);
    case 'E':
      return rect(width - inward1, along0, width - inward0, along1);
  }
}

/** Round to millimetres so generated coordinates print cleanly and hash stably. */
export function roundMm(m: number): number {
  return Math.round(m * 1000) / 1000;
}
