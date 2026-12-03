import type { Rng } from 'leash';
import { MAX_PLAN_TICKS } from './constants';
import { cellKey, isFree, type Grid } from './geometry';
import type { Cell } from './types';

/** "Never" for `parkedFrom`. */
const NEVER = 0x7fffffff;

/**
 * Space-time reservations shared by the robots planned in one step. Times are ticks since the
 * start of the step. The planner knows nothing about zones, speed or battery: that is the
 * verifier's job. Array-backed (design igor-world §3.1): one occupancy row per tick, so a lookup
 * is an array read. Sized for one grid on first use.
 */
export interface Reservations {
  /** Cells of the grid these reservations belong to (0 until first use). */
  size: number;
  /** vertex[t][cell] = 1 when a robot is on `cell` at time t. */
  readonly vertex: Uint8Array[];
  /** edge[t][from] = to + 1 when a robot moves from -> to during the tick that starts at t. */
  readonly edge: Int32Array[];
  /** Second moves out of one cell in one tick (only from inconsistent input): t -> from * size + to. */
  readonly edgeExtra: Map<number, Set<number>>;
  /** cell -> first time from which a robot stays there for ever (NEVER if none). */
  parkedFrom: Int32Array;
  /** cell -> last time any planned robot is there (-1 if none). */
  lastVertex: Int32Array;
}

export function createReservations(): Reservations {
  return {
    size: 0,
    vertex: [],
    edge: [],
    edgeExtra: new Map(),
    parkedFrom: new Int32Array(0),
    lastVertex: new Int32Array(0),
  };
}

function sized(res: Reservations, grid: Grid): void {
  const size = grid.width * grid.height;
  if (res.size === size) return;
  if (res.size !== 0) throw new RangeError('Reservations are bound to one grid.');
  res.size = size;
  res.parkedFrom = new Int32Array(size).fill(NEVER);
  res.lastVertex = new Int32Array(size).fill(-1);
}

function occupy(res: Reservations, t: number, k: number): void {
  let row = res.vertex[t];
  if (row === undefined) {
    row = new Uint8Array(res.size);
    res.vertex[t] = row;
  }
  row[k] = 1;
  if ((res.lastVertex[k] as number) < t) res.lastVertex[k] = t;
}

function addEdge(res: Reservations, t: number, from: number, to: number): void {
  let row = res.edge[t];
  if (row === undefined) {
    row = new Int32Array(res.size);
    res.edge[t] = row;
  }
  const had = row[from] as number;
  if (had === 0) row[from] = to + 1;
  else if (had !== to + 1) {
    const extra = res.edgeExtra.get(t);
    if (extra === undefined) res.edgeExtra.set(t, new Set([from * res.size + to]));
    else extra.add(from * res.size + to);
  }
}

function hasEdge(res: Reservations, t: number, from: number, to: number): boolean {
  if (res.edge[t]?.[from] === to + 1) return true;
  return res.edgeExtra.get(t)?.has(from * res.size + to) === true;
}

/** A robot that never moves (it is not part of this plan) blocks its cell from time 0. */
export function parkForever(res: Reservations, grid: Grid, cell: Cell, from = 0): void {
  sized(res, grid);
  const k = cellKey(grid, cell);
  if (from < (res.parkedFrom[k] as number)) res.parkedFrom[k] = from;
  occupy(res, from, k);
}

/**
 * Reserve a robot's whole timeline: `positions[i]` is its cell at time `startTime + i`.
 * With `parkAtEnd` the robot stays on its last cell for ever.
 */
export function reservePath(
  res: Reservations,
  grid: Grid,
  positions: readonly Cell[],
  startTime: number,
  parkAtEnd: boolean,
): void {
  sized(res, grid);
  positions.forEach((c, i) => {
    const t = startTime + i;
    const k = cellKey(grid, c);
    occupy(res, t, k);
    const next = positions[i + 1];
    if (next !== undefined) {
      const nk = cellKey(grid, next);
      if (nk !== k) addEdge(res, t, k, nk);
    }
  });
  const last = positions[positions.length - 1];
  if (parkAtEnd && last !== undefined)
    parkForever(res, grid, last, startTime + positions.length - 1);
}

/** Counters for the benchmark and the pinned expansion test. */
export interface PlannerStats {
  /** Nodes taken off the open list and expanded (closed duplicates not counted). */
  expansions: number;
  /** Searches run (legs that were not rejected before searching). */
  searches: number;
}

/**
 * Buffers reused across the legs of one `planTicks` call: distance fields per goal (valid for one
 * grid and one `forbidden` function, reset when either changes), the closed bitset and the node
 * arrays.
 */
export interface PlannerScratch {
  grid: Grid | undefined;
  forbidden: ((c: Cell) => boolean) | undefined;
  /** mask[cell] = 1 where `forbidden` holds, for `grid`. */
  mask: Uint8Array;
  readonly fields: Map<number, Int32Array>;
  closed: Uint8Array;
  cap: number;
  cell: Int32Array;
  time: Int32Array;
  moved: Uint8Array;
  /** Direction (1-4, index into DX/DY) of the robot's last move; 0 = unknown. Loaded legs only. */
  heading: Uint8Array;
  parent: Int32Array;
  f: Int32Array;
  h: Int32Array;
  tie: Float64Array;
  heap: Int32Array;
}

export function createScratch(): PlannerScratch {
  const cap = 1024;
  return {
    grid: undefined,
    forbidden: undefined,
    mask: new Uint8Array(0),
    fields: new Map(),
    closed: new Uint8Array(0),
    cap,
    cell: new Int32Array(cap),
    time: new Int32Array(cap),
    moved: new Uint8Array(cap),
    heading: new Uint8Array(cap),
    parent: new Int32Array(cap),
    f: new Int32Array(cap),
    h: new Int32Array(cap),
    tie: new Float64Array(cap),
    heap: new Int32Array(cap),
  };
}

function grow(s: PlannerScratch): void {
  const cap = s.cap * 2;
  const more = <T extends Int32Array | Uint8Array | Float64Array>(a: T, make: (n: number) => T) => {
    const b = make(cap);
    b.set(a);
    return b;
  };
  s.cell = more(s.cell, (n) => new Int32Array(n));
  s.time = more(s.time, (n) => new Int32Array(n));
  s.moved = more(s.moved, (n) => new Uint8Array(n));
  s.heading = more(s.heading, (n) => new Uint8Array(n));
  s.parent = more(s.parent, (n) => new Int32Array(n));
  s.f = more(s.f, (n) => new Int32Array(n));
  s.h = more(s.h, (n) => new Int32Array(n));
  s.tie = more(s.tie, (n) => new Float64Array(n));
  s.heap = more(s.heap, (n) => new Int32Array(n));
  s.cap = cap;
}

/**
 * Exact steps from every cell to `goal` for a robot alone, as the search moves: onto free cells
 * that are not forbidden (the start cell is exempt). -1 where the goal cannot be reached.
 */
function distanceToGoal(
  grid: Grid,
  goalKey: number,
  enterable: (k: number) => boolean,
): Int32Array {
  const { width, height } = grid;
  const size = width * height;
  const field = new Int32Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  field[goalKey] = 0;
  queue[tail++] = goalKey;
  while (head < tail) {
    const u = queue[head++] as number;
    // A robot on a neighbour v reaches the goal through u only if it may enter u.
    if (!enterable(u)) continue;
    const ux = u % width;
    const d = (field[u] as number) + 1;
    for (let dir = 0; dir < 4; dir++) {
      let v: number;
      if (dir === 0) {
        if (ux + 1 >= width) continue;
        v = u + 1;
      } else if (dir === 1) {
        if (ux === 0) continue;
        v = u - 1;
      } else if (dir === 2) {
        v = u + width;
        if (v >= size) continue;
      } else {
        v = u - width;
        if (v < 0) continue;
      }
      if (field[v] !== -1 || grid.shelves.has(v)) continue;
      field[v] = d;
      queue[tail++] = v;
    }
  }
  return field;
}

export interface PathRequest {
  grid: Grid;
  res: Reservations;
  /** Only used to break ties between equally good paths. */
  rng: Rng;
  start: Cell;
  goal: Cell;
  /** Time at which the robot is on `start`. */
  startTime: number;
  /** Cells the robot may not enter (the start cell is exempt, so a robot can wait where it is). */
  forbidden: (c: Cell) => boolean;
  /** The goal counts as reached only by actually moving onto it (pickups and deliveries). */
  mustMove: boolean;
  /** The robot stays on the goal afterwards: nobody else may pass it later. */
  parkAtGoal: boolean;
  /**
   * Longest search, in ticks after `startTime`. Default: `min(MAX_PLAN_TICKS - startTime,
   * 2 * distance + 16)`; a leg needing more waiting than that fails as "no route" (S8 would
   * reject such a plan anyway).
   */
  horizon?: number;
  /**
   * The robot carries a pallet on this leg (S9): no move may go opposite to the robot's previous
   * move (waiting keeps the heading). `behind` is the cell it moved from just before `start`, if
   * known, which gives the starting heading. The heading is part of the search state for such
   * legs, so the search stays complete; unloaded legs search exactly as before.
   */
  loaded?: { behind?: Cell };
  scratch?: PlannerScratch;
  stats?: PlannerStats;
}

const DX = [0, 1, -1, 0, 0] as const;
const DY = [0, 0, 0, 1, -1] as const;
/** OPPOSITE[dir] is the direction that reverses `dir` (0 for waiting). */
const OPPOSITE = [0, 2, 1, 4, 3] as const;

function headingOf(from: Cell, to: Cell): number {
  for (let dir = 1; dir < 5; dir++) {
    if (to.x - from.x === DX[dir] && to.y - from.y === DY[dir]) return dir;
  }
  return 0;
}

/**
 * Time-expanded A* over shelf-free in-grid cells. Edges: the four neighbours and waiting, cost 1.
 * Returns the cell at every tick from `startTime` (so `[start, ...]`), or undefined if there is
 * no route within the horizon. Deterministic for a given `rng` state.
 *
 * The heuristic is the exact distance for a robot alone (reverse BFS from the goal), so it is
 * admissible and consistent and the result is a shortest route; ties break by
 * `(f, h, rng draw, insertion order)` with one rng draw per pushed node.
 */
export function findPath(req: PathRequest): Cell[] | undefined {
  const { grid, res, start, goal } = req;
  if (!isFree(grid, start) || !isFree(grid, goal)) return undefined;
  const { width } = grid;
  const cells = width * grid.height;
  const startKey = cellKey(grid, start);
  const goalKey = cellKey(grid, goal);
  if (res.vertex[req.startTime]?.[startKey] === 1) return undefined;

  const s = req.scratch ?? createScratch();
  if (s.grid !== grid || s.forbidden !== req.forbidden) {
    s.fields.clear();
    s.grid = grid;
    s.forbidden = req.forbidden;
    s.mask = new Uint8Array(cells);
    for (let k = 0; k < cells; k++) {
      if (req.forbidden({ x: k % width, y: Math.floor(k / width) })) s.mask[k] = 1;
    }
  }
  const mask = s.mask;
  const forbiddenAt = (k: number): boolean => k !== startKey && mask[k] === 1;

  // A forbidden start cell is enterable for this robot only, so its field is not shared.
  const startForbidden = mask[startKey] === 1;
  const fieldKey = startForbidden ? cells + goalKey * cells + startKey : goalKey;
  let field = s.fields.get(fieldKey);
  if (field === undefined) {
    field = distanceToGoal(grid, goalKey, (k) => !forbiddenAt(k));
    s.fields.set(fieldKey, field);
  }
  const d0 = field[startKey] as number;
  if (d0 < 0) return undefined;
  const horizon = req.horizon ?? Math.min(MAX_PLAN_TICKS - req.startTime, 2 * d0 + 16);
  if (horizon < d0) return undefined;
  if (req.stats !== undefined) req.stats.searches++;

  // Loaded legs also key the closed set by heading (5 values); unloaded legs keep 1 slot, so
  // their search, and its rng draws, are exactly what they were before S9.
  const loaded = req.loaded !== undefined;
  const headings = loaded ? 5 : 1;
  const startHeading =
    req.loaded?.behind === undefined ? 0 : headingOf(req.loaded.behind, req.start);
  const closedBytes = ((horizon + 1) * cells * 2 * headings + 7) >> 3;
  if (s.closed.length < closedBytes) s.closed = new Uint8Array(closedBytes);
  else s.closed.fill(0, 0, closedBytes);
  const closed = s.closed;

  let count = 0;
  let heapSize = 0;
  const less = (a: number, b: number): boolean => {
    const fa = s.f[a] as number;
    const fb = s.f[b] as number;
    if (fa !== fb) return fa < fb;
    const ha = s.h[a] as number;
    const hb = s.h[b] as number;
    if (ha !== hb) return ha < hb;
    const ta = s.tie[a] as number;
    const tb = s.tie[b] as number;
    if (ta !== tb) return ta < tb;
    return a < b;
  };
  const push = (
    k: number,
    t: number,
    moved: number,
    heading: number,
    parent: number,
    h: number,
  ): void => {
    if (count === s.cap) grow(s);
    const i = count++;
    s.cell[i] = k;
    s.time[i] = t;
    s.moved[i] = moved;
    s.heading[i] = heading;
    s.parent[i] = parent;
    s.h[i] = h;
    s.f[i] = t - req.startTime + h;
    s.tie[i] = req.rng.next();
    const heap = s.heap;
    let at = heapSize++;
    heap[at] = i;
    while (at > 0) {
      const p = (at - 1) >> 1;
      if (!less(heap[at] as number, heap[p] as number)) break;
      const tmp = heap[at] as number;
      heap[at] = heap[p] as number;
      heap[p] = tmp;
      at = p;
    }
  };
  const pop = (): number => {
    const heap = s.heap;
    const top = heap[0] as number;
    heapSize--;
    if (heapSize > 0) {
      heap[0] = heap[heapSize] as number;
      let at = 0;
      for (;;) {
        const l = 2 * at + 1;
        const r = l + 1;
        let m = at;
        if (l < heapSize && less(heap[l] as number, heap[m] as number)) m = l;
        if (r < heapSize && less(heap[r] as number, heap[m] as number)) m = r;
        if (m === at) break;
        const tmp = heap[at] as number;
        heap[at] = heap[m] as number;
        heap[m] = tmp;
        at = m;
      }
    }
    return top;
  };

  const blockedAt = (k: number, t: number): boolean =>
    res.vertex[t]?.[k] === 1 || (res.size > 0 && (res.parkedFrom[k] as number) <= t);
  const goalParked = res.size > 0 && res.parkedFrom[goalKey] !== NEVER;
  const goalLast = res.size > 0 ? (res.lastVertex[goalKey] as number) : -1;
  const goalFree = (t: number): boolean => !req.parkAtGoal || (!goalParked && t > goalLast);

  push(startKey, req.startTime, 0, startHeading, -1, d0);

  while (heapSize > 0) {
    const idx = pop();
    const k = s.cell[idx] as number;
    const t = s.time[idx] as number;
    const moved = s.moved[idx] as number;
    const head = s.heading[idx] as number;
    const state = (((t - req.startTime) * cells + k) * 2 + moved) * headings + head;
    const bit = 1 << (state & 7);
    if (((closed[state >> 3] as number) & bit) !== 0) continue;
    closed[state >> 3] = (closed[state >> 3] as number) | bit;
    if (req.stats !== undefined) req.stats.expansions++;

    if (k === goalKey && (!req.mustMove || moved === 1) && goalFree(t)) {
      const path: Cell[] = [];
      for (let i = idx; i >= 0; i = s.parent[i] as number) {
        const c = s.cell[i] as number;
        path.push({ x: c % width, y: Math.floor(c / width) });
      }
      return path.reverse();
    }
    if (t - req.startTime >= horizon) continue;

    const x = k % width;
    const y = (k - x) / width;
    const nt = t + 1;
    for (let dir = 0; dir < 5; dir++) {
      const nx = x + (DX[dir] as number);
      const ny = y + (DY[dir] as number);
      if (nx < 0 || ny < 0 || nx >= width || ny >= grid.height) continue;
      const nk = ny * width + nx;
      const h = field[nk] as number;
      // h < 0: a shelf, or a cell from which the goal cannot be reached (so no route through it).
      if (h < 0) continue;
      const moving = dir !== 0;
      if (moving && forbiddenAt(nk)) continue;
      if (moving && head !== 0 && OPPOSITE[dir] === head) continue;
      if (blockedAt(nk, nt)) continue;
      if (moving && hasEdge(res, t, nk, k)) continue;
      const nhead = loaded && moving ? dir : head;
      const nstate =
        (((nt - req.startTime) * cells + nk) * 2 + (moving ? 1 : 0)) * headings + nhead;
      if (((closed[nstate >> 3] as number) & (1 << (nstate & 7))) !== 0) continue;
      push(nk, nt, moving ? 1 : 0, nhead, idx, h);
    }
  }
  return undefined;
}
