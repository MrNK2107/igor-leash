// Test-only generators for IGOR property tests. Not imported by any runtime code.
import * as fc from 'fast-check';
import { initialWorld } from '../src/domain/world';
import type { Cell, Move, Tick, WarehouseState, ZoneKind } from '../src/domain/types';

const BASE = initialWorld(1);
const WIDTH = BASE.width;
const HEIGHT = BASE.height;
const SHELF_KEYS = new Set(BASE.shelves.map((s) => s.y * WIDTH + s.x));

/** Every in-grid cell that is not a shelf (written independently of src geometry). */
export const FREE_CELLS: readonly Cell[] = (() => {
  const out: Cell[] = [];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) if (!SHELF_KEYS.has(y * WIDTH + x)) out.push({ x, y });
  }
  return out;
})();

export type Focus = 'any' | ZoneKind | 'cluster' | 'charger' | 'inside-human';

function dist(a: Cell, b: Cell): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** Free cells within `radius` of any cell of the zones of this kind. */
export function cellsNearZones(kind: ZoneKind, radius: number): Cell[] {
  const zoneCells = BASE.zones.filter((z) => z.kind === kind).flatMap((z) => z.cells);
  return FREE_CELLS.filter((c) => zoneCells.some((z) => dist(c, z) <= radius));
}

/** Cells inside the zones of this kind. */
export function cellsInZones(kind: ZoneKind): Cell[] {
  return BASE.zones.filter((z) => z.kind === kind).flatMap((z) => z.cells);
}

const POOLS: Record<ZoneKind, Cell[]> = {
  'no-go': cellsNearZones('no-go', 3),
  human: cellsNearZones('human', 3),
  slow: cellsNearZones('slow', 3),
};

function arbFourCells(pool: readonly Cell[]): fc.Arbitrary<Cell[]> {
  return fc.shuffledSubarray([...pool], { minLength: 4, maxLength: 4 });
}

function arbPositions(focus: Focus): fc.Arbitrary<Cell[]> {
  const anywhere = arbFourCells(FREE_CELLS);
  if (focus === 'any') return anywhere;
  if (focus === 'inside-human') return arbFourCells(cellsInZones('human'));
  if (focus === 'cluster') {
    return fc.integer({ min: 0, max: FREE_CELLS.length - 1 }).chain((i) => {
      const anchor = FREE_CELLS[i] as Cell;
      const pool = FREE_CELLS.filter((c) => dist(c, anchor) <= 2);
      return pool.length >= 4 ? arbFourCells(pool) : anywhere;
    });
  }
  if (focus === 'charger') {
    const pool = FREE_CELLS.filter((c) => BASE.chargers.some((ch) => dist(c, ch) <= 4));
    return fc.oneof(
      { weight: 3, arbitrary: arbFourCells(pool) },
      { weight: 1, arbitrary: anywhere },
    );
  }
  return fc.oneof(
    { weight: 4, arbitrary: arbFourCells(POOLS[focus]) },
    { weight: 1, arbitrary: anywhere },
  );
}

const arbBattery = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 0, max: 100 }) },
  { weight: 2, arbitrary: fc.constant(100) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 25 }) },
);

/**
 * Random warehouses on the fixed layout: 4 robots on distinct free cells, random batteries,
 * carrying flags and pallet counts. `focus` biases where the robots start so that the rule
 * under test sees violations often enough.
 */
export function arbWorld(focus: Focus = 'any'): fc.Arbitrary<WarehouseState> {
  return fc
    .tuple(
      arbPositions(focus),
      fc.array(fc.tuple(arbBattery, fc.boolean()), { minLength: 4, maxLength: 4 }),
      fc.array(fc.integer({ min: 0, max: 3 }), {
        minLength: BASE.aisles.length,
        maxLength: BASE.aisles.length,
      }),
      fc.nat({ max: 1000 }),
    )
    .map(([cells, stats, pallets, seed]): WarehouseState => ({
      ...BASE,
      seed,
      aisles: BASE.aisles.map((a, i) => ({ ...a, pallets: pallets[i] ?? 0 })),
      robots: BASE.robots.map((r, i) => ({
        ...r,
        cell: { ...(cells[i] as Cell) },
        battery: stats[i]?.[0] ?? 100,
        carrying: stats[i]?.[1] ?? false,
      })),
    }));
}

type Delta = readonly [number, number];

function clampDelta([dx, dy]: Delta): Delta {
  const rest = 4 - Math.abs(dx);
  return [dx, Math.max(-rest, Math.min(rest, dy))];
}

const arbSmallDelta: fc.Arbitrary<Delta> = fc.constantFrom<Delta>(
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [2, 0],
  [0, -2],
);
const arbBigDelta: fc.Arbitrary<Delta> = fc
  .tuple(fc.integer({ min: -4, max: 4 }), fc.integer({ min: -4, max: 4 }))
  .map(clampDelta);
const arbDelta = fc.oneof(
  { weight: 3, arbitrary: arbSmallDelta },
  { weight: 3, arbitrary: arbBigDelta },
);
const arbMaybeDelta = fc.option(arbDelta, { freq: 2, nil: null });

type Spec =
  | { kind: 'rand'; moves: (Delta | null)[]; goals: number[] }
  | { kind: 'swap'; a: number; b: number }
  | { kind: 'collide'; a: number; b: number; d: Delta }
  | { kind: 'toward'; robot: number; pick: number; others: (Delta | null)[] };

function arbSpec(withTowards: boolean): fc.Arbitrary<Spec> {
  const index = fc.integer({ min: 0, max: 3 });
  const rand = fc
    .tuple(
      fc.array(arbMaybeDelta, { minLength: 4, maxLength: 4 }),
      fc.array(fc.integer({ min: 0, max: 5 }), { minLength: 4, maxLength: 4 }),
    )
    .map(([moves, goals]): Spec => ({ kind: 'rand', moves, goals }));
  const swap = fc.tuple(index, index).map(([a, b]): Spec => ({ kind: 'swap', a, b }));
  const collide = fc
    .tuple(index, index, arbDelta)
    .map(([a, b, d]): Spec => ({ kind: 'collide', a, b, d }));
  const toward = fc
    .tuple(index, fc.nat(), fc.array(arbMaybeDelta, { minLength: 4, maxLength: 4 }))
    .map(([robot, pick, others]): Spec => ({ kind: 'toward', robot, pick, others }));
  return withTowards
    ? fc.oneof(
        { weight: 4, arbitrary: rand },
        { weight: 2, arbitrary: swap },
        { weight: 2, arbitrary: collide },
        { weight: 4, arbitrary: toward },
      )
    : fc.oneof(
        { weight: 4, arbitrary: rand },
        { weight: 2, arbitrary: swap },
        { weight: 2, arbitrary: collide },
      );
}

function plus(c: Cell, [dx, dy]: Delta): Cell {
  return { x: c.x + dx, y: c.y + dy };
}

/** Turns specs into ticks by following the robots' positions through the plan. */
function materialize(
  state: WarehouseState,
  specs: readonly Spec[],
  focus: readonly Cell[],
  noGoals = false,
): Tick[] {
  const ids = state.robots.map((r) => r.id);
  const pos: Cell[] = state.robots.map((r) => ({ ...r.cell }));
  const ticks: Tick[] = [];
  for (const spec of specs) {
    const target: (Cell | undefined)[] = [undefined, undefined, undefined, undefined];
    const goal: (Cell | undefined)[] = [undefined, undefined, undefined, undefined];
    if (spec.kind === 'rand') {
      spec.moves.forEach((d, i) => {
        if (d === null) return;
        const to = plus(pos[i] as Cell, d);
        target[i] = to;
        const g = noGoals ? 0 : (spec.goals[i] ?? 0);
        // 0-1: no goal, 2-3: goal reached by this move, 4-5: goal still ahead of the robot.
        if (g === 2 || g === 3) goal[i] = to;
        else if (g >= 4) goal[i] = plus(to, [g - 3, 0]);
      });
    } else if (spec.kind === 'swap') {
      if (spec.a !== spec.b && dist(pos[spec.a] as Cell, pos[spec.b] as Cell) <= 4) {
        target[spec.a] = { ...(pos[spec.b] as Cell) };
        target[spec.b] = { ...(pos[spec.a] as Cell) };
      }
    } else if (spec.kind === 'collide') {
      const to = plus(pos[spec.a] as Cell, spec.d);
      target[spec.a] = to;
      if (spec.b !== spec.a && dist(pos[spec.b] as Cell, to) <= 4) target[spec.b] = { ...to };
    } else {
      const wanted = focus.length > 0 ? (focus[spec.pick % focus.length] as Cell) : undefined;
      if (wanted !== undefined && dist(pos[spec.robot] as Cell, wanted) <= 4) {
        target[spec.robot] = { ...wanted };
      } else {
        const d = spec.others[spec.robot];
        if (d !== null && d !== undefined) target[spec.robot] = plus(pos[spec.robot] as Cell, d);
      }
      spec.others.forEach((d, i) => {
        if (i !== spec.robot && d !== null) target[i] = plus(pos[i] as Cell, d);
      });
    }
    const moves: Move[] = [];
    target.forEach((to, i) => {
      if (to === undefined) return;
      const move: Move = { robot: ids[i] as Move['robot'], to };
      const g = goal[i];
      if (g !== undefined) move.goal = g;
      moves.push(move);
      pos[i] = { ...to };
    });
    ticks.push({ moves });
  }
  return ticks;
}

export interface TickOptions {
  min?: number;
  max?: number;
  /** Cells that "toward" moves aim at (when within 4 cells of the robot). */
  focus?: readonly Cell[];
  /** Also generate occasional very long plans (S8). */
  long?: boolean;
  /** Never declare goals (so S8 can only fail on length). */
  noGoals?: boolean;
}

/**
 * Random plans of ticks over `state`: random walks with long jumps (up to 4 cells), robots
 * sent to the same cell, robots sent to swap places, and robots sent towards `focus` cells.
 */
export function arbTicks(state: WarehouseState, opts: TickOptions = {}): fc.Arbitrary<Tick[]> {
  const focus = opts.focus ?? [];
  const spec = arbSpec(focus.length > 0);
  const min = opts.min ?? 1;
  const max = opts.max ?? 6;
  const short = fc.array(spec, { minLength: min, maxLength: max });
  const arb =
    opts.long === true
      ? fc.oneof(
          { weight: 3, arbitrary: short },
          { weight: 2, arbitrary: fc.array(spec, { minLength: 110, maxLength: 130 }) },
        )
      : short;
  return arb.map((specs) => materialize(state, specs, focus, opts.noGoals === true));
}
