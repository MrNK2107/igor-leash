import { describeCell } from '../domain/describe';
import type { Robot, WarehouseState } from '../domain/types';

/**
 * The FLEET list and the robot facts of the INSPECTOR, pure. Each robot has one accent colour
 * used everywhere it appears (floor ring and tag in the scene, dot in the panels), so a judge
 * can follow "R3" from the list to the floor.
 */

/** Fleet accents: none of them is a zone colour (no-go red, human blue, slow yellow). */
export const FLEET_COLOURS = [
  '#2dd4bf',
  '#a78bfa',
  '#f472b6',
  '#a3e635',
  '#67e8f9',
  '#fb923c',
] as const;

export function fleetColour(index: number): string {
  const n = FLEET_COLOURS.length;
  return FLEET_COLOURS[((index % n) + n) % n] ?? '#2dd4bf';
}

/** "robot-3" -> "R3". */
export function shortName(id: string): string {
  const m = /^robot-(\d+)$/.exec(id);
  return m === null ? id : `R${m[1]}`;
}

/**
 * What the browser's safety-field view saw for a robot (display only, igor-amr design 6): the
 * lidar return inside its protective ("stopped") or warning ("slowing") field, what it hit and
 * how far away. Nothing in the browser stops a robot; Leash already approved the plan.
 */
export interface FieldReport {
  state: 'slowing' | 'stopped';
  /** "robot-2", "Ana (picker)", "a rack or wall". */
  cause: string;
  /** Metres from the lidar to the return, rounded to 0.1 m. */
  distance: number;
}

export type Activity = 'moving' | 'charging' | 'waiting' | 'idle';

export interface FleetRow {
  id: string;
  short: string;
  colour: string;
  battery: number;
  carrying: boolean;
  cell: { x: number; y: number };
  activity: Activity;
  /** One short phrase: "to the packing station", "charging", "idle". */
  task: string;
}

interface PlaybackLike {
  frames: readonly WarehouseState[];
  position: number;
}

const sameCell = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  a.x === b.x && a.y === b.y;

/** A landmark name without its "(x, y)" suffix, for a short task phrase. */
function placeWords(state: WarehouseState, c: { x: number; y: number }): string {
  const text = describeCell(state, c);
  // a bare cell keeps its coordinates; a landmark drops them
  return text.startsWith('cell ') ? text : text.replace(/\s*\(\d+, \d+\)$/, '');
}

export function fleetRows(world: WarehouseState, playback: PlaybackLike | null): FleetRow[] {
  const last = playback?.frames[playback.frames.length - 1];
  const i =
    playback === null
      ? 0
      : Math.max(0, Math.min(playback.frames.length - 1, Math.floor(playback.position + 1e-9)));
  const now = playback?.frames[i] ?? world;
  const next = playback?.frames[i + 1];
  const done = playback === null || i >= playback.frames.length - 1;
  return now.robots.map((r: Robot, k) => {
    const goal = last?.robots.find((o) => o.id === r.id);
    const after = next?.robots.find((o) => o.id === r.id);
    const onCharger = now.chargers.some((c) => sameCell(c, r.cell));
    let activity: Activity = 'idle';
    let task = r.carrying ? 'holding a pallet' : 'idle';
    if (!done && after !== undefined && !sameCell(after.cell, r.cell)) {
      activity = 'moving';
      task =
        goal !== undefined && !sameCell(goal.cell, r.cell)
          ? `to ${placeWords(now, goal.cell)}`
          : 'moving';
    } else if (!done && goal !== undefined && !sameCell(goal.cell, r.cell)) {
      activity = 'waiting';
      task = `waiting, then to ${placeWords(now, goal.cell)}`;
    } else if (onCharger && after !== undefined && after.battery > r.battery) {
      activity = 'charging';
      task = 'charging';
    } else if (onCharger) {
      task = r.battery >= 100 ? 'charged, on charger' : 'on charger';
    }
    return {
      id: r.id,
      short: shortName(r.id),
      colour: fleetColour(k),
      battery: r.battery,
      carrying: r.carrying,
      cell: r.cell,
      activity,
      task,
    };
  });
}

/** A robot as ROS reported it (a recorded or live frame): what the FLEET row needs. */
export interface RosRobotLike {
  id: string;
  x: number;
  z: number;
  vx: number;
  lift: number;
  light: string;
  battery: number;
  status: string;
}

/**
 * FLEET rows from ROS: battery, cell and activity as Gazebo, the executor and the monitor
 * reported them. Rows keep the World's robot order, so every robot keeps its colour.
 */
export function rosFleetRows(world: WarehouseState, robots: readonly RosRobotLike[]): FleetRow[] {
  return world.robots.map((w: Robot, k) => {
    const r = robots.find((o) => o.id === w.id);
    const base = {
      id: w.id,
      short: shortName(w.id),
      colour: fleetColour(k),
    };
    if (r === undefined) {
      return {
        ...base,
        battery: w.battery,
        carrying: false,
        cell: w.cell,
        activity: 'idle',
        task: 'no odometry yet',
      };
    }
    const moving = Math.abs(r.vx) > 0.05;
    let activity: Activity = moving ? 'moving' : 'idle';
    let task = moving ? 'driving' : 'idle';
    if (r.status === 'stopped' || r.light === 'red') {
      activity = 'idle';
      task = 'stopped by the runtime monitor';
    } else if (r.status === 'holding') {
      activity = 'waiting';
      task = 'holding at a waypoint';
    } else if (r.status === 'following') {
      task = moving ? 'following its approved path' : 'on its approved path';
    } else if (r.light === 'blue') {
      activity = 'charging';
      task = 'charging';
    }
    return {
      ...base,
      battery: r.battery >= 0 ? r.battery : w.battery,
      carrying: r.lift > 0.03,
      cell: { x: Math.floor(r.x), y: Math.floor(r.z) },
      activity,
      task,
    };
  });
}
