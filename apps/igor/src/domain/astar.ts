import type { Rng } from 'leash';
import { PLANNER_HORIZON } from './constants';
import { cellKey, isFree, manhattan, sameCell, type Grid } from './geometry';
import type { Cell } from './types';

/**
 * Space-time reservations shared by the robots planned in one step. Times are ticks since the
 * start of the step. The planner knows nothing about zones, speed or battery: that is the
 * verifier's job.
 */
export interface Reservations {
  /** time -> cells occupied at that time. */
  readonly vertex: Map<number, Set<number>>;
  /** time -> "from>to" moves made during the tick that starts at that time (swap detection). */
  readonly edge: Map<number, Set<string>>;
  /** cell -> first time from which a robot stays there for ever. */
  readonly parkedFrom: Map<number, number>;
  /** cell -> last time any planned robot is there. */
  readonly lastVertex: Map<number, number>;
}

export function createReservations(): Reservations {
  return { vertex: new Map(), edge: new Map(), parkedFrom: new Map(), lastVertex: new Map() };
}

function addTo<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  const set = map.get(key);
  if (set === undefined) map.set(key, new Set([value]));
  else set.add(value);
}

/** A robot that never moves (it is not part of this plan) blocks its cell from time 0. */
export function parkForever(res: Reservations, grid: Grid, cell: Cell, from = 0): void {
  const k = cellKey(grid, cell);
  res.parkedFrom.set(k, Math.min(res.parkedFrom.get(k) ?? from, from));
  addTo(res.vertex, from, k);
  res.lastVertex.set(k, Math.max(res.lastVertex.get(k) ?? -1, from));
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
  positions.forEach((c, i) => {
    const t = startTime + i;
    const k = cellKey(grid, c);
    addTo(res.vertex, t, k);
    res.lastVertex.set(k, Math.max(res.lastVertex.get(k) ?? -1, t));
    const next = positions[i + 1];
    if (next !== undefined) {
      const nk = cellKey(grid, next);
      if (nk !== k) addTo(res.edge, t, `${k}>${nk}`);
    }
  });
  const last = positions[positions.length - 1];
  if (parkAtEnd && last !== undefined)
    parkForever(res, grid, last, startTime + positions.length - 1);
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
  horizon?: number;
}

interface Node {
  x: number;
  y: number;
  t: number;
  moved: boolean;
  parent: number;
  f: number;
  h: number;
  tie: number;
}

const STEPS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Time-expanded A* over shelf-free in-grid cells. Edges: the four neighbours and waiting, cost 1.
 * Returns the cell at every tick from `startTime` (so `[start, ...]`), or undefined if there is
 * no route within the horizon. Deterministic for a given `rng` state.
 */
export function findPath(req: PathRequest): Cell[] | undefined {
  const { grid, res, start, goal } = req;
  const horizon = req.horizon ?? PLANNER_HORIZON;
  if (!isFree(grid, start) || !isFree(grid, goal)) return undefined;
  const startKey = cellKey(grid, start);
  const goalKey = cellKey(grid, goal);
  if (res.vertex.get(req.startTime)?.has(startKey) === true) return undefined;

  const cells = grid.width * grid.height;
  const nodes: Node[] = [];
  const heap: number[] = [];

  const less = (a: number, b: number): boolean => {
    const na = nodes[a] as Node;
    const nb = nodes[b] as Node;
    if (na.f !== nb.f) return na.f < nb.f;
    if (na.h !== nb.h) return na.h < nb.h;
    if (na.tie !== nb.tie) return na.tie < nb.tie;
    return a < b;
  };
  const push = (n: Omit<Node, 'tie'>): void => {
    nodes.push({ ...n, tie: req.rng.next() });
    let i = heap.length;
    heap.push(nodes.length - 1);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(heap[i] as number, heap[p] as number)) break;
      [heap[i], heap[p]] = [heap[p] as number, heap[i] as number];
      i = p;
    }
  };
  const pop = (): number => {
    const top = heap[0] as number;
    const last = heap.pop() as number;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l] as number, heap[m] as number)) m = l;
        if (r < heap.length && less(heap[r] as number, heap[m] as number)) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m] as number, heap[i] as number];
        i = m;
      }
    }
    return top;
  };

  const blockedAt = (k: number, t: number): boolean => {
    if (res.vertex.get(t)?.has(k) === true) return true;
    const parked = res.parkedFrom.get(k);
    return parked !== undefined && parked <= t;
  };
  const goalFree = (t: number): boolean =>
    !req.parkAtGoal || (!res.parkedFrom.has(goalKey) && t > (res.lastVertex.get(goalKey) ?? -1));

  const h0 = manhattan(start, goal);
  push({ x: start.x, y: start.y, t: req.startTime, moved: false, parent: -1, f: h0, h: h0 });
  const closed = new Set<number>();

  while (heap.length > 0) {
    const idx = pop();
    const n = nodes[idx] as Node;
    const state = ((n.t - req.startTime) * cells + n.y * grid.width + n.x) * 2 + (n.moved ? 1 : 0);
    if (closed.has(state)) continue;
    closed.add(state);

    if (n.x === goal.x && n.y === goal.y && (!req.mustMove || n.moved) && goalFree(n.t)) {
      const path: Cell[] = [];
      for (let i = idx; i >= 0; i = (nodes[i] as Node).parent) {
        const p = nodes[i] as Node;
        path.push({ x: p.x, y: p.y });
      }
      return path.reverse();
    }
    if (n.t - req.startTime >= horizon) continue;

    const here = n.y * grid.width + n.x;
    const nt = n.t + 1;
    for (const [dx, dy] of STEPS) {
      const next = { x: n.x + dx, y: n.y + dy };
      if (!isFree(grid, next)) continue;
      const moving = dx !== 0 || dy !== 0;
      if (moving && req.forbidden(next) && !sameCell(next, start)) continue;
      const nk = next.y * grid.width + next.x;
      if (blockedAt(nk, nt)) continue;
      if (moving && res.edge.get(n.t)?.has(`${nk}>${here}`) === true) continue;
      const h = manhattan(next, goal);
      push({
        x: next.x,
        y: next.y,
        t: nt,
        moved: moving,
        parent: idx,
        f: nt - req.startTime + h,
        h,
      });
    }
  }
  return undefined;
}
