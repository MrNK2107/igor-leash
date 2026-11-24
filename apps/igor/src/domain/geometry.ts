import { MAX_SWEEP } from './constants';
import type { Cell, WarehouseState, Zone, ZoneKind } from './types';

export function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

export function manhattan(a: Cell, b: Cell): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * Cells a robot passes after leaving `from` until it stops on `to`, x first, then y.
 * Includes `to`, excludes `from`; empty when the cells are equal.
 */
export function sweptCells(from: Cell, to: Cell): Cell[] {
  if (manhattan(from, to) > MAX_SWEEP) {
    throw new RangeError(`A move of ${manhattan(from, to)} cells is far beyond any robot's reach.`);
  }
  const out: Cell[] = [];
  const stepX = Math.sign(to.x - from.x);
  let x = from.x;
  while (x !== to.x) {
    x += stepX;
    out.push({ x, y: from.y });
  }
  const stepY = Math.sign(to.y - from.y);
  let y = from.y;
  while (y !== to.y) {
    y += stepY;
    out.push({ x: to.x, y });
  }
  return out;
}

/** Shelf-aware view of the floor plan. Build with `gridOf`. */
export interface Grid {
  readonly width: number;
  readonly height: number;
  readonly shelves: ReadonlySet<number>;
}

const gridCache = new WeakMap<object, Grid>();

/** Cached per `state.shelves` array, which `apply` shares between states. */
export function gridOf(state: Pick<WarehouseState, 'width' | 'height' | 'shelves'>): Grid {
  const hit = gridCache.get(state.shelves);
  if (hit !== undefined && hit.width === state.width && hit.height === state.height) return hit;
  const shelves = new Set<number>();
  for (const s of state.shelves) {
    if (s.x >= 0 && s.y >= 0 && s.x < state.width && s.y < state.height) {
      shelves.add(s.y * state.width + s.x);
    }
  }
  const grid: Grid = { width: state.width, height: state.height, shelves };
  gridCache.set(state.shelves, grid);
  return grid;
}

export function inGrid(grid: Grid, c: Cell): boolean {
  return c.x >= 0 && c.y >= 0 && c.x < grid.width && c.y < grid.height;
}

/** Index of an in-grid cell. Only call for cells that pass `inGrid`. */
export function cellKey(grid: Grid, c: Cell): number {
  return c.y * grid.width + c.x;
}

export function isShelf(grid: Grid, c: Cell): boolean {
  return inGrid(grid, c) && grid.shelves.has(cellKey(grid, c));
}

/** In the grid and not a shelf. */
export function isFree(grid: Grid, c: Cell): boolean {
  return inGrid(grid, c) && !grid.shelves.has(cellKey(grid, c));
}

const DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Free 4-neighbours. */
export function neighbours(grid: Grid, c: Cell): Cell[] {
  const out: Cell[] = [];
  for (const [dx, dy] of DIRECTIONS) {
    const n = { x: c.x + dx, y: c.y + dy };
    if (isFree(grid, n)) out.push(n);
  }
  return out;
}

/**
 * Steps of the shortest shelf-free path from `from` to the nearest of `targets`
 * (Infinity if there is none). Other robots are ignored.
 */
export function bfsDistance(grid: Grid, from: Cell, targets: readonly Cell[]): number {
  if (!isFree(grid, from)) return Number.POSITIVE_INFINITY;
  const goal = new Set<number>();
  for (const t of targets) if (isFree(grid, t)) goal.add(cellKey(grid, t));
  if (goal.size === 0) return Number.POSITIVE_INFINITY;
  const seen = new Set<number>([cellKey(grid, from)]);
  let frontier: Cell[] = [from];
  for (let d = 0; frontier.length > 0; d++) {
    const next: Cell[] = [];
    for (const c of frontier) {
      if (goal.has(cellKey(grid, c))) return d;
      for (const n of neighbours(grid, c)) {
        const k = cellKey(grid, n);
        if (!seen.has(k)) {
          seen.add(k);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * Shelf-free distance from every cell to the nearest of `targets`, indexed by `cellKey`.
 * -1 marks shelves and cells that cannot reach a target.
 */
export function distanceField(grid: Grid, targets: readonly Cell[]): Int32Array {
  const field = new Int32Array(grid.width * grid.height).fill(-1);
  let frontier: Cell[] = [];
  for (const t of targets) {
    if (isFree(grid, t) && field[cellKey(grid, t)] === -1) {
      field[cellKey(grid, t)] = 0;
      frontier.push(t);
    }
  }
  for (let d = 1; frontier.length > 0; d++) {
    const next: Cell[] = [];
    for (const c of frontier) {
      for (const n of neighbours(grid, c)) {
        const k = cellKey(grid, n);
        if (field[k] === -1) {
          field[k] = d;
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return field;
}

/** Distance read from a field; Infinity for off-grid cells, shelves and unreachable cells. */
export function fieldDistance(grid: Grid, field: Int32Array, c: Cell): number {
  if (!inGrid(grid, c)) return Number.POSITIVE_INFINITY;
  const d = field[cellKey(grid, c)];
  return d === undefined || d < 0 ? Number.POSITIVE_INFINITY : d;
}

const zoneCache = new WeakMap<object, { width: number; map: Map<number, Zone[]> }>();

function zoneMap(state: Pick<WarehouseState, 'width' | 'height' | 'zones'>): Map<number, Zone[]> {
  const hit = zoneCache.get(state.zones);
  if (hit !== undefined && hit.width === state.width) return hit.map;
  const map = new Map<number, Zone[]>();
  for (const zone of state.zones) {
    for (const c of zone.cells) {
      if (c.x < 0 || c.y < 0 || c.x >= state.width || c.y >= state.height) continue;
      const k = c.y * state.width + c.x;
      const list = map.get(k);
      if (list === undefined) map.set(k, [zone]);
      else if (!list.includes(zone)) list.push(zone);
    }
  }
  zoneCache.set(state.zones, { width: state.width, map });
  return map;
}

/** Zones covering `c` (none for off-grid cells). */
export function zonesAt(
  state: Pick<WarehouseState, 'width' | 'height' | 'zones'>,
  c: Cell,
): readonly Zone[] {
  if (c.x < 0 || c.y < 0 || c.x >= state.width || c.y >= state.height) return [];
  return zoneMap(state).get(c.y * state.width + c.x) ?? [];
}

export function zonesOfKindAt(
  state: Pick<WarehouseState, 'width' | 'height' | 'zones'>,
  c: Cell,
  kind: ZoneKind,
): Zone[] {
  return zonesAt(state, c).filter((z) => z.kind === kind);
}
