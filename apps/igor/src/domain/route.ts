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
  /**
   * The robot carries a pallet for the whole leg, so it may not reverse direction (S9). A leg
   * that ends in a pickup is not loaded (the robot turns before it raises the deck), and the
   * leg that ends in a delivery is (it lowers the deck on arrival).
   */
  loaded?: boolean;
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

/** True when a path (cell per tick, waits included) sets off back the way it last came. */
function reverses(behind: Cell | undefined, path: readonly Cell[]): boolean {
  let last: { dx: number; dy: number } | undefined =
    behind === undefined || path[0] === undefined
      ? undefined
      : { dx: path[0].x - behind.x, dy: path[0].y - behind.y };
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Cell;
    const b = path[i] as Cell;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx === 0 && dy === 0) continue;
    if (last !== undefined && dx === -last.dx && dy === -last.dy) return true;
    last = { dx, dy };
  }
  return false;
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
      // S9 compares consecutive moves made while carrying: the heading carries over only from
      // a previous leg that was loaded too (after a pickup the robot may set off any way).
      let behind: Cell | undefined;
      const prevLoaded = i > 0 && request.legs[i - 1]?.loaded === true;
      for (let j = positions.length - 2; prevLoaded && j >= 0 && behind === undefined; j--) {
        const c = positions[j] as Cell;
        if (c.x !== here.x || c.y !== here.y) behind = c;
      }
      const request0 = {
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
      };
      // A loaded leg first tries the plain search: when its shortest route never reverses, the
      // plan (and the rng draws behind it) is exactly what it was before S9. Only a route that
      // would reverse is searched again with the heading in the search state.
      let path = findPath(request0);
      if (leg.loaded === true && path !== undefined && reverses(behind, path)) {
        path = findPath({ ...request0, loaded: behind === undefined ? {} : { behind } });
      }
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
