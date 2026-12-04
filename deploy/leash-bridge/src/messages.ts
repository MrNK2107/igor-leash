import { z } from 'zod';
import type { PlanBody } from './body';

/**
 * rosbridge v2 JSON shapes of the igor_interfaces messages the bridge sends, and zod schemas for
 * everything it reads (every inbound message is untrusted input and is validated here).
 */

export const TOPICS = {
  // published (the rosbridge allowlist admits only these four, igor-amr design 9)
  planRequest: '/igor/plan_request',
  heartbeat: '/igor/heartbeat',
  estopRequest: '/igor/estop_request',
  resetRequest: '/igor/reset_request',
  // read: mirrors produced by igor_ui_relay only
  worldHash: '/igor/ui/world_hash',
  clock: '/igor/ui/clock',
  verdict: '/igor/ui/verdict',
  violations: '/igor/ui/violations',
  executorStatus: '/igor/ui/executor_status',
  lifecycle: '/igor/ui/lifecycle',
  dynamicZones: '/igor/ui/dynamic_zones',
  estop: '/igor/ui/estop',
  battery: (robot: string) => `/igor/ui/${robot.replace('-', '_')}/battery`,
  odom: (robot: string) => `/igor/ui/${robot.replace('-', '_')}/odom`,
} as const;

export const TYPES = {
  plan: 'igor_interfaces/msg/Plan',
  heartbeat: 'igor_interfaces/msg/Heartbeat',
  estop: 'igor_interfaces/msg/EStop',
  reset: 'igor_interfaces/msg/ResetRequest',
  verdict: 'igor_interfaces/msg/Verdict',
  violation: 'igor_interfaces/msg/Violation',
  string: 'std_msgs/msg/String',
  clock: 'rosgraph_msgs/msg/Clock',
  battery: 'sensor_msgs/msg/BatteryState',
  odom: 'nav_msgs/msg/Odometry',
} as const;

export interface RosTime {
  sec: number;
  nanosec: number;
}

export function rosTime(ms: number): RosTime {
  const sec = Math.floor(ms / 1000);
  return { sec, nanosec: Math.round((ms - sec * 1000) * 1e6) };
}

export interface PlanMsg {
  plan_id: string;
  map_id: string;
  scenario_id: string;
  world_hash: string;
  session: string;
  seq: number;
  issued_at: number;
  robots: string[];
  start_x: number[];
  start_y: number[];
  steps: {
    tick: number;
    moves: {
      robot: string;
      to_x: number;
      to_y: number;
      has_goal: boolean;
      goal_x: number;
      goal_y: number;
    }[];
  }[];
  summary: string;
  canonical: string;
  signature: string;
}

/** The Plan message for a signed body: every informational field mirrors the body exactly. */
export function planMsg(
  body: PlanBody,
  canonical: string,
  id: string,
  signature: string,
  summary: string,
): PlanMsg {
  return {
    plan_id: id,
    map_id: body.map,
    scenario_id: body.scenario,
    world_hash: body.worldHash,
    session: body.session,
    seq: body.seq,
    issued_at: body.issuedAtMs / 1000,
    robots: body.robots.map((r) => r[0]),
    start_x: body.robots.map((r) => r[1]),
    start_y: body.robots.map((r) => r[2]),
    steps: body.ticks.map((moves, tick) => ({
      tick,
      moves: moves.map(([robot, toX, toY, gx, gy]) => ({
        robot,
        to_x: toX,
        to_y: toY,
        has_goal: !(gx === -1 && gy === -1),
        goal_x: gx,
        goal_y: gy,
      })),
    })),
    summary: summary.slice(0, 500),
    canonical,
    signature,
  };
}

// ---- inbound -------------------------------------------------------------------------------

const timeSchema = z.object({ sec: z.number().int(), nanosec: z.number().int().min(0) });

export const stringMsgSchema = z.object({ data: z.string().max(65536) });

export const clockMsgSchema = z.object({ clock: timeSchema });

export const violationMsgSchema = z.object({
  rule: z.string().max(64),
  message: z.string().max(1000),
  step: z.number().int(),
  subject: z.string().max(64),
});
export type ViolationMsg = z.infer<typeof violationMsgSchema>;

export const verdictMsgSchema = z.object({
  plan_id: z.string().max(32),
  status: z.enum(['approved', 'rejected']),
  source: z.string().max(16),
  violations: z.array(violationMsgSchema).max(200),
  proofs: z
    .object({
      status: z.string().max(32),
      checked: z.number().int().min(0),
      proved: z.number().int().min(0),
      ms: z.number().int().min(0),
      z3_version: z.string().max(32),
    })
    .optional(),
});
export type VerdictMsg = z.infer<typeof verdictMsgSchema>;

export const batteryMsgSchema = z.object({
  header: z.object({ stamp: timeSchema }),
  percentage: z.number(),
});

export const odomMsgSchema = z.object({
  pose: z.object({
    pose: z.object({ position: z.object({ x: z.number(), y: z.number() }) }),
  }),
});

export const estopMsgSchema = z.object({
  engaged: z.boolean(),
  reason: z.string().max(500),
  source: z.string().max(64),
});

/** `/igor/executor_status` JSON (igor_executor/node.py). */
export const executorStatusSchema = z.object({
  status: z.enum(['idle', 'running', 'done', 'holding']),
  plan_id: z.string().max(32),
  tick: z.number().int().min(0),
});
export type ExecutorStatus = z.infer<typeof executorStatusSchema>;

export function timeMs(t: RosTime): number {
  return t.sec * 1000 + Math.floor(t.nanosec / 1e6);
}
