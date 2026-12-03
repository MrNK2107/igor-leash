import { err, ok, type Domain, type Env, type Plan, type Result, type Violation } from 'leash';
import { apply } from './apply';
import {
  bindStep,
  resolveViolation,
  type Avoid,
  type Charge,
  type ClearAisle,
  type MoveRobots,
} from './bind';
import { CHARGE_WAIT_TICKS, MAX_PLAN_TICKS } from './constants';
import { describeCell } from './describe';
import { bfsDistance, cellKey, gridOf, isFree, manhattan } from './geometry';
import { planTicks, type Leg, type RobotRequest } from './route';
import type { Cell, Robot, Tick, WarehouseState, Zone } from './types';

type Compiled = ReturnType<Domain<WarehouseState, Tick>['compile']>;

interface Context {
  /** State at the start of the step being compiled (earlier steps already applied). */
  state: WarehouseState;
  env: Env;
  forbidden: (c: Cell) => boolean;
  avoided: readonly Zone[];
}

type StepResult = Result<Tick[], Violation[]>;

function noRoute(ctx: Context, step: number, robot: string, goal: Cell): Violation {
  const who = robot.replace('robot-', 'Robot ');
  const avoiding =
    ctx.avoided.length > 0
      ? ` while keeping out of the ${ctx.avoided.map((z) => z.label).join(' and the ')}`
      : '';
  return resolveViolation(
    step,
    `${who} cannot find a route to ${describeCell(ctx.state, goal)} within ${MAX_PLAN_TICKS} ticks${avoiding}.`,
    robot,
  );
}

function route(ctx: Context, step: number, requests: RobotRequest[]): StepResult {
  const planned = planTicks({
    state: ctx.state,
    requests,
    forbidden: ctx.forbidden,
    rng: ctx.env.rng,
  });
  return planned.ok
    ? ok(planned.value)
    : err([noRoute(ctx, step, planned.error.robot, planned.error.goal)]);
}

/** Distinct cells of a place for the robots, nearest first, skipping cells other robots stand on. */
function assignCells(
  state: WarehouseState,
  robots: readonly Robot[],
  cells: readonly Cell[],
): Cell[] | undefined {
  const grid = gridOf(state);
  const moving = new Set(robots.map((r) => r.id));
  const blocked = new Set(
    state.robots
      .filter((r) => !moving.has(r.id) && isFree(grid, r.cell))
      .map((r) => cellKey(grid, r.cell)),
  );
  const free = cells.filter((c) => isFree(grid, c) && !blocked.has(cellKey(grid, c)));
  if (free.length < robots.length) return undefined;
  const taken = new Set<number>();
  const out: Cell[] = [];
  for (const r of robots) {
    let best: Cell | undefined;
    for (const c of free) {
      if (taken.has(cellKey(grid, c))) continue;
      if (
        best === undefined ||
        manhattan(r.cell, c) < manhattan(r.cell, best) ||
        (manhattan(r.cell, c) === manhattan(r.cell, best) &&
          (c.y < best.y || (c.y === best.y && c.x < best.x)))
      ) {
        best = c;
      }
    }
    if (best === undefined) return undefined;
    taken.add(cellKey(grid, best));
    out.push(best);
  }
  return out;
}

function compileMove(ctx: Context, s: MoveRobots): StepResult {
  const cells = assignCells(ctx.state, s.robots, s.place.cells);
  if (cells === undefined) {
    const fit = s.place.cells.length;
    return err([
      resolveViolation(
        s.step,
        `${s.robots.length} robots cannot all fit at ${s.place.name}: it has room for ${fit} and other robots may be standing there.`,
        s.place.name,
      ),
    ]);
  }
  const requests = s.robots.map((r, i): RobotRequest => ({
    robot: r.id,
    legs: [{ goal: cells[i] as Cell, arrival: false, loaded: r.carrying }],
  }));
  return route(ctx, s.step, requests);
}

function compileClear(ctx: Context, s: ClearAisle): StepResult {
  const { state } = ctx;
  const pallets = s.aisle.pallets;
  if (pallets < 1) {
    return err([
      resolveViolation(s.step, `${s.aisle.name} has no pallets left to clear.`, s.aisle.name),
    ]);
  }
  const grid = gridOf(state);
  const ranked = state.robots
    .map((r, index) => ({ r, index, d: bfsDistance(grid, r.cell, [s.aisle.end]) }))
    .filter((e) => e.d < Number.POSITIVE_INFINITY)
    .sort((a, b) => a.d - b.d || a.index - b.index);
  const chosen = ranked.slice(0, Math.min(s.count, pallets)).map((e) => e.r);
  if (chosen.length === 0) {
    return err([resolveViolation(s.step, `No robot can reach ${s.aisle.name}.`, s.aisle.name)]);
  }
  const requests = chosen.map((r, j): RobotRequest => {
    const legs: Leg[] = [];
    if (r.carrying) legs.push({ goal: state.packingStation, arrival: true, loaded: true });
    for (let p = j; p < pallets; p += chosen.length) {
      legs.push(
        { goal: s.aisle.end, arrival: true },
        { goal: state.packingStation, arrival: true, loaded: true },
      );
    }
    legs.push({ goal: r.cell, arrival: false });
    return { robot: r.id, legs };
  });
  return route(ctx, s.step, requests);
}

function compileCharge(ctx: Context, s: Charge): StepResult {
  const { state } = ctx;
  // A robot parked on a charger blocks it (the planner can never reach that cell).
  const moving = new Set(s.robots.map((r) => r.id));
  const blocked = new Set<number>();
  for (const [k, c] of state.chargers.entries()) {
    if (state.robots.some((r) => !moving.has(r.id) && r.cell.x === c.x && r.cell.y === c.y)) {
      blocked.add(k);
    }
  }
  const free = state.chargers.length - blocked.size;
  if (s.robots.length > free) {
    return err([
      resolveViolation(
        s.step,
        blocked.size === 0
          ? `${s.robots.length} robots cannot charge at once: there are only ${state.chargers.length} chargers.`
          : `${s.robots.length} robots cannot charge at once: ${blocked.size} of the ${state.chargers.length} chargers ${blocked.size === 1 ? 'is' : 'are'} occupied by other robots, leaving ${free} free.`,
      ),
    ]);
  }
  const grid = gridOf(state);
  const taken = new Set<number>(blocked);
  const requests: RobotRequest[] = [];
  for (const r of s.robots) {
    let pick: { c: Cell; d: number; k: number } | undefined;
    for (const [k, c] of state.chargers.entries()) {
      if (taken.has(k)) continue;
      const d = bfsDistance(grid, r.cell, [c]);
      if (pick === undefined || d < pick.d) pick = { c, d, k };
    }
    if (pick === undefined || pick.d === Number.POSITIVE_INFINITY) {
      return err([
        resolveViolation(
          s.step,
          `${r.id.replace('robot-', 'Robot ')} cannot reach any free charger.`,
          r.id,
        ),
      ]);
    }
    taken.add(pick.k);
    requests.push({ robot: r.id, legs: [{ goal: pick.c, arrival: false, loaded: r.carrying }] });
  }
  const moved = route(ctx, s.step, requests);
  if (!moved.ok) return moved;
  // Robots that are on their charger charge while they wait (+5 per tick).
  return ok([
    ...moved.value,
    ...Array.from({ length: CHARGE_WAIT_TICKS }, (): Tick => ({ moves: [] })),
  ]);
}

/**
 * Bind every name, then plan the paths. The planner only knows shelves and the grid (plus the
 * zones named by `avoid`, which it routes around). Everything else is the verifier's job.
 */
export function compile(plan: Plan, state: WarehouseState, env: Env): Compiled {
  // `avoid` constrains the whole plan, so collect it first.
  const avoided: Zone[] = [];
  const problems: Violation[] = [];
  plan.steps.forEach((step, i) => {
    if (step.verb !== 'avoid') return;
    const bound = bindStep(step, i, state);
    if (!bound.ok) problems.push(...bound.error);
    else for (const z of (bound.value as Avoid).zones) if (!avoided.includes(z)) avoided.push(z);
  });
  if (problems.length > 0) return err(problems);

  const grid = gridOf(state);
  const keys = new Set<number>();
  for (const z of avoided) {
    for (const c of z.cells) if (isFree(grid, c)) keys.add(cellKey(grid, c));
  }
  const forbidden = (c: Cell): boolean => isFree(grid, c) && keys.has(cellKey(grid, c));

  const ticks: Tick[] = [];
  let current = state;
  for (const [i, step] of plan.steps.entries()) {
    const bound = bindStep(step, i, current);
    if (!bound.ok) return err(bound.error);
    const b = bound.value;
    if (b.verb === 'avoid') continue;
    const ctx: Context = { state: current, env, forbidden, avoided };
    const result =
      b.verb === 'move_robots'
        ? compileMove(ctx, b)
        : b.verb === 'clear_aisle'
          ? compileClear(ctx, b)
          : compileCharge(ctx, b);
    if (!result.ok) return err(result.error);
    for (const t of result.value) {
      current = apply(current, t);
      ticks.push(t);
    }
  }
  return ok(ticks);
}
