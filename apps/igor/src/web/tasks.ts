import { aisleLabel, describeCell, placeLabel, robotLabel } from '../domain/describe';
import { sameCell } from '../domain/geometry';
import type { Cell, Tick, WarehouseState } from '../domain/types';

/**
 * The TASK board, pure: the legs of an approved plan (a leg ends where a move's `goal` is
 * reached), classified by what the robot did on it, with a status that follows the playback tick.
 */

export type TaskKind = 'pick' | 'deliver' | 'charge' | 'return' | 'go';
export type TaskStatus = 'queued' | 'active' | 'done';

export interface Task {
  /** `robot-2:3`: robot and its leg number, stable for the plan. */
  id: string;
  robot: string;
  /** "R2". */
  short: string;
  kind: TaskKind;
  /** Plain English: "Pick up a pallet at aisle H". */
  title: string;
  /** Tick (1-based) of the leg's first move. */
  startTick: number;
  /** Tick after which the robot stands on the goal. The leg is done from this tick on. */
  endTick: number;
  /** The tick the robot's previous leg ended (0 for its first leg): the leg is active from here. */
  readyTick: number;
}

interface Open {
  goal: Cell;
  start: number;
  end: number;
}

function shortRobot(id: string): string {
  const m = /^robot-(\d+)$/.exec(id);
  return m === null ? id : `R${m[1]}`;
}

function title(kind: TaskKind, state: WarehouseState, goal: Cell): string {
  switch (kind) {
    case 'pick': {
      const aisle = state.aisles.find((a) => sameCell(a.end, goal));
      return aisle === undefined
        ? 'Pick up a pallet'
        : `Pick up a pallet at ${aisleLabel(aisle.name)}`;
    }
    case 'deliver':
      return 'Deliver the pallet to the packing station';
    case 'charge': {
      const i = state.chargers.findIndex((c) => sameCell(c, goal));
      return i >= 0 ? `Charge at charger ${i + 1}` : 'Charge';
    }
    case 'return':
      return `Return to ${describeCell(state, goal)}`;
    case 'go': {
      const place = state.places.find((p) => p.cells.some((c) => sameCell(c, goal)));
      return place === undefined
        ? `Go to ${describeCell(state, goal)}`
        : `Go to ${placeLabel(place.name)}`;
    }
  }
}

/**
 * One task per leg of every robot. `frames[i]` is the world after tick i (frames[0] is before the
 * plan); `ticks[i - 1]` is the tick that produced frame i. A leg is what a robot does between two
 * arrivals, so it is classified by the pallet it picked up or put down on it, or by where it went.
 */
export function deriveTasks(frames: readonly WarehouseState[], ticks: readonly Tick[]): Task[] {
  const first = frames[0];
  if (first === undefined) return [];
  const byRobot = new Map<string, { open: Open | null; legs: Open[] }>();
  ticks.forEach((tick, i) => {
    const t = i + 1;
    for (const m of tick.moves) {
      if (m.goal === undefined) continue;
      let r = byRobot.get(m.robot);
      if (r === undefined) {
        r = { open: null, legs: [] };
        byRobot.set(m.robot, r);
      }
      if (r.open === null || !sameCell(r.open.goal, m.goal)) {
        r.open = { goal: m.goal, start: t, end: t };
        r.legs.push(r.open);
      }
      r.open.end = t;
      // arriving closes the leg: the next move starts a new one even towards the same goal
      if (sameCell(m.to, m.goal)) r.open = null;
    }
  });

  const out: Task[] = [];
  for (const [robot, { legs }] of byRobot) {
    let previousEnd = 0;
    let worked = false;
    legs.forEach((leg, n) => {
      const before = frames[Math.max(0, leg.start - 1)]?.robots.find((r) => r.id === robot);
      const after = frames[Math.min(frames.length - 1, leg.end)]?.robots.find(
        (r) => r.id === robot,
      );
      let kind: TaskKind;
      if (before !== undefined && after !== undefined && !before.carrying && after.carrying) {
        kind = 'pick';
      } else if (
        before !== undefined &&
        after !== undefined &&
        before.carrying &&
        !after.carrying
      ) {
        kind = 'deliver';
      } else if (first.chargers.some((c) => sameCell(c, leg.goal))) {
        kind = 'charge';
      } else {
        kind = worked ? 'return' : 'go';
      }
      if (kind === 'pick' || kind === 'deliver') worked = true;
      out.push({
        id: `${robot}:${n + 1}`,
        robot,
        short: shortRobot(robot),
        kind,
        title: title(kind, first, leg.goal),
        startTick: leg.start,
        endTick: leg.end,
        readyTick: previousEnd,
      });
      previousEnd = leg.end;
    });
  }
  // in the order the work starts, then by robot
  return out.sort(
    (a, b) => a.startTick - b.startTick || a.robot.localeCompare(b.robot, 'en', { numeric: true }),
  );
}

/**
 * `tick` is the integer playback tick. A task is done once its robot stands on the goal, active
 * from the end of the robot's previous task, and queued before that.
 */
export function statusAt(task: Task, tick: number): TaskStatus {
  if (tick >= task.endTick) return 'done';
  return tick >= task.readyTick ? 'active' : 'queued';
}

export interface TaskCounts {
  queued: number;
  active: number;
  done: number;
}

export function countTasks(tasks: readonly Task[], tick: number): TaskCounts {
  const c: TaskCounts = { queued: 0, active: 0, done: 0 };
  for (const t of tasks) c[statusAt(t, tick)]++;
  return c;
}

export interface OpenAisle {
  name: string;
  /** "aisle H". */
  label: string;
  pallets: number;
}

/** Aisles that still hold pallets, fullest first, then by name. */
export function openPallets(state: WarehouseState): OpenAisle[] {
  return state.aisles
    .filter((a) => a.pallets > 0)
    .map((a) => ({ name: a.name, label: aisleLabel(a.name), pallets: a.pallets }))
    .sort((a, b) => b.pallets - a.pallets || a.name.localeCompare(b.name, 'en', { numeric: true }));
}

export { robotLabel };
