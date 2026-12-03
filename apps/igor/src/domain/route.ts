import { err, ok, type Result, type Rng } from 'leash';
import {
  createReservations,
  createScratch,
  findPath,
  parkForever,
  reservePath,
  type PlannerStats,
} from './astar';
import { gridOf } from './geometry';
import type { Cell, Move, Tick, WarehouseState } from './types';

export type { PlannerStats } from './astar';

/** One stretch of a robot's trip. */
export interface Leg {
  goal: Cell;
  /** Must end by actually moving onto the goal (pickups and deliveries happen on arrival). */
  arrival: boolean;
}

export interface RobotRequest {
  robot: string;
  legs: readonly Leg[];
}

export interface RouteFailure {
  robot: string;
  goal: Cell;
}

interface Timeline {
  positions: Cell[];
  /** goals[t] is the goal of the leg that the move from positions[t] to positions[t+1] is on. */
  goals: Cell[];
}

/**
 * Plan every request with A* over a space-time reservation table and merge the paths into ticks.
 * Robots are planned in warehouse order; robots without a request never move and block their
 * cell. Planned ticks move each robot at most one cell, so they have no vertex or swap
 * conflicts among the robots of `state`. Fails with the first robot that has no route.
 */
export function planTicks(args: {
  state: WarehouseState;
  requests: readonly RobotRequest[];
  forbidden: (c: Cell) => boolean;
  rng: Rng;
  /** Optional counters (benchmark and pinned expansion test). */
  stats?: PlannerStats;
}): Result<Tick[], RouteFailure> {
  const { state, requests, forbidden, rng, stats } = args;
  const grid = gridOf(state);
  const res = createReservations();
  const scratch = createScratch();
  const byRobot = new Map(requests.map((r) => [r.robot, r]));

  for (const r of state.robots) {
    const request = byRobot.get(r.id);
    if (request === undefined || request.legs.length === 0) parkForever(res, grid, r.cell);
  }

  const timelines = new Map<string, Timeline>();
  for (const robot of state.robots) {
    const request = byRobot.get(robot.id);
    if (request === undefined || request.legs.length === 0) continue;
    const positions: Cell[] = [{ x: robot.cell.x, y: robot.cell.y }];
    const goals: Cell[] = [];
    let here: Cell = { x: robot.cell.x, y: robot.cell.y };
    for (const [i, leg] of request.legs.entries()) {
      const path = findPath({
        grid,
        res,
        rng,
        start: here,
        goal: leg.goal,
        startTime: positions.length - 1,
        forbidden,
        mustMove: leg.arrival,
        parkAtGoal: i === request.legs.length - 1,
        scratch,
        ...(stats === undefined ? {} : { stats }),
      });
      if (path === undefined) return err({ robot: robot.id, goal: leg.goal });
      for (const c of path.slice(1)) {
        positions.push(c);
        goals.push(leg.goal);
      }
      here = path[path.length - 1] as Cell;
    }
    reservePath(res, grid, positions, 0, true);
    timelines.set(robot.id, { positions, goals });
  }

  const length = Math.max(0, ...[...timelines.values()].map((t) => t.positions.length - 1));
  const ticks: Tick[] = [];
  for (let t = 0; t < length; t++) {
    const moves: Move[] = [];
    for (const robot of state.robots) {
      const line = timelines.get(robot.id);
      const from = line?.positions[t];
      const to = line?.positions[t + 1];
      const goal = line?.goals[t];
      if (from === undefined || to === undefined || goal === undefined) continue;
      if (from.x === to.x && from.y === to.y) continue;
      moves.push({
        robot: robot.id as Move['robot'],
        to: { x: to.x, y: to.y },
        goal: { x: goal.x, y: goal.y },
      });
    }
    ticks.push({ moves });
  }
  return ok(ticks);
}
