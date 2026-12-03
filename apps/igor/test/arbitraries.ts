// Test-only generators for IGOR property tests. Not imported by any runtime code.
// Parameterised by a base state, so the same generators run on the classic fixture
// (`classicArbitraries.ts`) and on every generated map (`generatedBases.ts`).
import * as fc from 'fast-check';
import type { Cell, Move, Tick, WarehouseState, ZoneKind } from '../src/domain/types';

export type Focus =
  | 'any'
  | ZoneKind
  | 'cluster'
  /** Robots start within 8 cells of a random anchor (big maps: classic robot density). */
  | 'region'
  | 'charger'
  | 'inside-human'
  /** Robot 1 starts in a pocket sealed by extra shelf cells: no route to any charger (S7). */
  | 'walled'
  /** A second human zone, disjoint from the existing ones, near them (S6). */
  | 'two-human';

function dist(a: Cell, b: Cell): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** Everything the generators know about one base layout. */
export interface Arbs {
  base: WarehouseState;
  /** Every in-grid cell that is not a shelf (written independently of src geometry). */
  freeCells: readonly Cell[];
  /** Free cells within `radius` of any cell of the zones of this kind. */
  cellsNearZones(kind: ZoneKind, radius: number): Cell[];
  /** Cells inside the zones of this kind. */
  cellsInZones(kind: ZoneKind): Cell[];
  /**
   * Random warehouses on the base layout: every robot on a distinct free cell, random
   * batteries, carrying flags and pallet counts. `focus` biases where the robots start so that
   * the rule under test sees violations often enough. `walled` and `two-human` change the
   * layout itself.
   */
  arbWorld(focus?: Focus): fc.Arbitrary<WarehouseState>;
}

export interface ArbsOptions {
  /**
   * Cells of the extra human zone for `two-human` worlds. Default: a 1-4 by 1-4 rectangle of
   * free cells anchored within 3 cells of an existing human zone, outside every human zone.
   */
  secondHumanZone?: (a: Arbs) => fc.Arbitrary<Cell[]>;
  /**
   * How many of the base's robots a world keeps (`robot-1` .. `robot-k`). Default: all of
   * them, always (the classic fixture's four).
   */
  robotCount?: fc.Arbitrary<number>;
}

const cache = new WeakMap<WarehouseState, Arbs>();

/** Generators bound to `base` (memoised per base object). */
export function arbsFor(base: WarehouseState, opts: ArbsOptions = {}): Arbs {
  const hit = cache.get(base);
  if (hit !== undefined) return hit;
  const made = makeArbs(base, opts);
  cache.set(base, made);
  return made;
}

function makeArbs(BASE: WarehouseState, opts: ArbsOptions): Arbs {
  const WIDTH = BASE.width;
  const HEIGHT = BASE.height;
  const N = BASE.robots.length;
  const SHELF_KEYS = new Set(BASE.shelves.map((s) => s.y * WIDTH + s.x));

  const FREE_CELLS: readonly Cell[] = (() => {
    const out: Cell[] = [];
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) if (!SHELF_KEYS.has(y * WIDTH + x)) out.push({ x, y });
    }
    return out;
  })();

  function cellsNearZones(kind: ZoneKind, radius: number): Cell[] {
    const zoneCells = BASE.zones.filter((z) => z.kind === kind).flatMap((z) => z.cells);
    return FREE_CELLS.filter((c) => zoneCells.some((z) => dist(c, z) <= radius));
  }

  function cellsInZones(kind: ZoneKind): Cell[] {
    return BASE.zones.filter((z) => z.kind === kind).flatMap((z) => z.cells);
  }

  const POOLS: Record<ZoneKind, Cell[]> = {
    'no-go': cellsNearZones('no-go', 3),
    human: cellsNearZones('human', 3),
    slow: cellsNearZones('slow', 3),
  };

  const COUNT = opts.robotCount;
  /** Start cells for the robots that take part (all N, or a drawn count when configured). */
  function arbRobotCells(pool: readonly Cell[]): fc.Arbitrary<Cell[]> {
    if (COUNT === undefined) return fc.shuffledSubarray([...pool], { minLength: N, maxLength: N });
    return COUNT.chain((k) =>
      fc.shuffledSubarray([...pool], { minLength: Math.min(k, pool.length), maxLength: k }),
    );
  }

  function arbPositions(focus: Exclude<Focus, 'walled' | 'two-human'>): fc.Arbitrary<Cell[]> {
    const anywhere = arbRobotCells(FREE_CELLS);
    if (focus === 'any') return anywhere;
    if (focus === 'inside-human') return arbRobotCells(cellsInZones('human'));
    if (focus === 'region') {
      // Anywhere on the map, at a robot density close to the classic 20 x 14 floor's: all the
      // robots start within 8 cells of one random free cell.
      return fc.integer({ min: 0, max: FREE_CELLS.length - 1 }).chain((i) => {
        const anchor = FREE_CELLS[i] as Cell;
        const pool = FREE_CELLS.filter((c) => dist(c, anchor) <= 8);
        return pool.length >= N ? arbRobotCells(pool) : anywhere;
      });
    }
    if (focus === 'cluster') {
      return fc.integer({ min: 0, max: FREE_CELLS.length - 1 }).chain((i) => {
        const anchor = FREE_CELLS[i] as Cell;
        const pool = FREE_CELLS.filter((c) => dist(c, anchor) <= 2);
        return pool.length >= N ? arbRobotCells(pool) : anywhere;
      });
    }
    if (focus === 'charger') {
      const pool = FREE_CELLS.filter((c) => BASE.chargers.some((ch) => dist(c, ch) <= 4));
      return fc.oneof(
        { weight: 3, arbitrary: arbRobotCells(pool) },
        { weight: 1, arbitrary: anywhere },
      );
    }
    return fc.oneof(
      { weight: 4, arbitrary: arbRobotCells(POOLS[focus]) },
      { weight: 1, arbitrary: anywhere },
    );
  }

  const arbBattery = fc.oneof(
    { weight: 3, arbitrary: fc.integer({ min: 0, max: 100 }) },
    { weight: 2, arbitrary: fc.constant(100) },
    { weight: 2, arbitrary: fc.integer({ min: 0, max: 25 }) },
  );

  function fillWorld(
    base: WarehouseState,
    cells: readonly Cell[],
    stats: readonly (readonly [number, boolean])[],
    pallets: readonly number[],
    seed: number,
  ): WarehouseState {
    return {
      ...base,
      seed,
      aisles: base.aisles.map((a, i) => ({ ...a, pallets: pallets[i] ?? 0 })),
      robots: base.robots.slice(0, cells.length).map((r, i) => ({
        ...r,
        cell: { ...(cells[i] as Cell) },
        battery: stats[i]?.[0] ?? 100,
        carrying: stats[i]?.[1] ?? false,
      })),
    };
  }

  const arbStats = fc.array(fc.tuple(arbBattery, fc.boolean()), { minLength: N, maxLength: N });
  const arbPallets = fc.array(fc.integer({ min: 0, max: 3 }), {
    minLength: BASE.aisles.length,
    maxLength: BASE.aisles.length,
  });

  const inGridRect = (x0: number, y0: number, x1: number, y1: number): Cell[] => {
    const out: Cell[] = [];
    for (let y = Math.max(0, y0); y <= Math.min(HEIGHT - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(WIDTH - 1, x1); x++) out.push({ x, y });
    }
    return out;
  };
  const keyOf = (c: Cell): number => c.y * WIDTH + c.x;

  /**
   * Worlds where robot 1 starts inside a pocket (1-3 by 1-3 free cells) whose whole border is
   * shelf cells, so from its start it can never reach a charger. Built from the real types: the
   * border cells are added to `shelves`. The other robots start anywhere free.
   */
  function arbWalledWorld(): fc.Arbitrary<WarehouseState> {
    const chargerKeys = new Set(BASE.chargers.map(keyOf));
    const pocketArb = fc
      .tuple(
        fc.integer({ min: 0, max: FREE_CELLS.length - 1 }),
        fc.integer({ min: 1, max: 3 }),
        fc.integer({ min: 1, max: 3 }),
      )
      .map(([i, w, h]) => {
        const o = FREE_CELLS[i] as Cell;
        const pocket = inGridRect(o.x, o.y, o.x + w - 1, o.y + h - 1);
        const pocketKeys = new Set(pocket.map(keyOf));
        const ring = inGridRect(o.x - 1, o.y - 1, o.x + w, o.y + h).filter(
          (c) => !pocketKeys.has(keyOf(c)),
        );
        return { pocket, ring };
      })
      .filter(
        ({ pocket, ring }) =>
          pocket.every((c) => !SHELF_KEYS.has(keyOf(c)) && !chargerKeys.has(keyOf(c))) &&
          ring.every((c) => !chargerKeys.has(keyOf(c))),
      );
    return fc
      .tuple(pocketArb, fc.nat(), arbStats, arbPallets, fc.nat({ max: 1000 }))
      .chain(([{ pocket, ring }, pick, stats, pallets, seed]) => {
        const shelfKeys = new Set([...SHELF_KEYS, ...ring.map(keyOf)]);
        const base: WarehouseState = {
          ...BASE,
          shelves: [
            ...BASE.shelves,
            ...ring.filter((c) => !SHELF_KEYS.has(keyOf(c))).map((c) => ({ ...c })),
          ],
        };
        const first = pocket[pick % pocket.length] as Cell;
        const others = FREE_CELLS.filter(
          (c) => !shelfKeys.has(keyOf(c)) && keyOf(c) !== keyOf(first),
        );
        const rest =
          COUNT === undefined
            ? fc.shuffledSubarray(others, { minLength: N - 1, maxLength: N - 1 })
            : COUNT.chain((k) =>
                fc.shuffledSubarray(others, { minLength: k - 1, maxLength: k - 1 }),
              );
        return rest.map((r) => fillWorld(base, [first, ...r], stats, pallets, seed));
      });
  }

  /** Default second human zone: a small free rectangle next to the existing human zones. */
  function defaultSecondZone(): fc.Arbitrary<Cell[]> {
    const humanKeys = new Set(cellsInZones('human').map(keyOf));
    const anchors = cellsNearZones('human', 3).filter((c) => !humanKeys.has(keyOf(c)));
    return fc
      .tuple(
        fc.constantFrom(...anchors),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 4 }),
      )
      .map(([a, w, h]) =>
        inGridRect(a.x, a.y, a.x + w - 1, a.y + h - 1).filter(
          (c) => !SHELF_KEYS.has(keyOf(c)) && !humanKeys.has(keyOf(c)),
        ),
      )
      .filter((cells) => cells.length > 0);
  }

  /**
   * Worlds with one extra human zone, disjoint from the existing ones and close to them.
   * Robots start in or around any human zone.
   */
  function arbTwoHumanWorld(): fc.Arbitrary<WarehouseState> {
    const zoneArb =
      opts.secondHumanZone === undefined ? defaultSecondZone() : opts.secondHumanZone(kit);
    return fc
      .tuple(zoneArb, arbStats, arbPallets, fc.nat({ max: 1000 }))
      .chain(([cells, stats, pallets, seed]) => {
        const base: WarehouseState = {
          ...BASE,
          zones: [
            ...BASE.zones,
            {
              name: 'pick-zone',
              label: 'pick zone',
              kind: 'human',
              cells: cells.map((c) => ({ ...c })),
            },
          ],
        };
        const human = base.zones.filter((z) => z.kind === 'human').flatMap((z) => z.cells);
        const near = FREE_CELLS.filter((c) => human.some((h) => dist(c, h) <= 3));
        const positions = fc.oneof(
          { weight: 3, arbitrary: arbRobotCells(near) },
          {
            weight: 3,
            arbitrary: arbRobotCells(FREE_CELLS.filter((c) => human.some((h) => dist(c, h) === 0))),
          },
          { weight: 1, arbitrary: arbRobotCells(FREE_CELLS) },
        );
        return positions.map((p) => fillWorld(base, p, stats, pallets, seed));
      });
  }

  function arbWorld(focus: Focus = 'any'): fc.Arbitrary<WarehouseState> {
    if (focus === 'walled') return arbWalledWorld();
    if (focus === 'two-human') return arbTwoHumanWorld();
    return fc
      .tuple(arbPositions(focus), arbStats, arbPallets, fc.nat({ max: 1000 }))
      .map(([cells, stats, pallets, seed]) => fillWorld(BASE, cells, stats, pallets, seed));
  }

  const kit: Arbs = { base: BASE, freeCells: FREE_CELLS, cellsNearZones, cellsInZones, arbWorld };
  return kit;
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

function arbSpec(withTowards: boolean, n: number): fc.Arbitrary<Spec> {
  const index = fc.integer({ min: 0, max: n - 1 });
  const rand = fc
    .tuple(
      fc.array(arbMaybeDelta, { minLength: n, maxLength: n }),
      fc.array(fc.integer({ min: 0, max: 5 }), { minLength: n, maxLength: n }),
    )
    .map(([moves, goals]): Spec => ({ kind: 'rand', moves, goals }));
  const swap = fc.tuple(index, index).map(([a, b]): Spec => ({ kind: 'swap', a, b }));
  const collide = fc
    .tuple(index, index, arbDelta)
    .map(([a, b, d]): Spec => ({ kind: 'collide', a, b, d }));
  const toward = fc
    .tuple(index, fc.nat(), fc.array(arbMaybeDelta, { minLength: n, maxLength: n }))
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
    const target: (Cell | undefined)[] = ids.map(() => undefined);
    const goal: (Cell | undefined)[] = ids.map(() => undefined);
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
  /**
   * Only waits and single-cell moves, each robot on its own (S9: loaded robots within the speed
   * cap, so the reversal branch decides). Goals are drawn as in random walks, so pickups and
   * deliveries still happen.
   */
  unitSteps?: boolean;
}

const arbUnitDelta = fc.option(fc.constantFrom<Delta>([1, 0], [-1, 0], [0, 1], [0, -1]), {
  freq: 3,
  nil: null,
});

function arbUnitSpec(n: number): fc.Arbitrary<Spec> {
  return fc
    .tuple(
      fc.array(arbUnitDelta, { minLength: n, maxLength: n }),
      fc.array(fc.integer({ min: 0, max: 5 }), { minLength: n, maxLength: n }),
    )
    .map(([moves, goals]): Spec => ({ kind: 'rand', moves, goals }));
}

/**
 * Random plans of ticks over `state`: random walks with long jumps (up to 4 cells), robots
 * sent to the same cell, robots sent to swap places, and robots sent towards `focus` cells.
 * One move slot per robot of `state`.
 */
export function arbTicks(state: WarehouseState, opts: TickOptions = {}): fc.Arbitrary<Tick[]> {
  const focus = opts.focus ?? [];
  const spec =
    opts.unitSteps === true
      ? arbUnitSpec(state.robots.length)
      : arbSpec(focus.length > 0, state.robots.length);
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
