import { canonicalJson } from '../../../apps/igor/src/world';
import type { Tick, WarehouseState } from '../../../apps/igor/src/domain';

/** Metadata of one signed plan (igor-ros2 design 4). */
export interface BodyMeta {
  mapId: string;
  scenarioId: string;
  worldHash: string;
  session: string;
  seq: number;
  /** Sim time in integer milliseconds (keeps the body integer-only). */
  issuedAtMs: number;
}

export type BodyMove = [robot: string, toX: number, toY: number, goalX: number, goalY: number];

export interface PlanBody {
  issuedAtMs: number;
  map: string;
  robots: [string, number, number][];
  scenario: string;
  seq: number;
  session: string;
  ticks: BodyMove[][];
  v: 1;
  worldHash: string;
}

/**
 * The canonical body of a verified plan: every robot of `state` in state order with its start
 * cell, and per tick the moves as `[robot, to_x, to_y, goal_x, goal_y]` (goal `-1, -1` when
 * absent), also in state order. Integers and ASCII only, so `canonicalJson` is the exact text
 * the gate re-serialises with `json.dumps(sort_keys=True, separators=(",", ":"))`.
 */
export function planBody(meta: BodyMeta, state: WarehouseState, ticks: readonly Tick[]): PlanBody {
  const order = new Map(state.robots.map((r, i) => [r.id, i]));
  return {
    issuedAtMs: meta.issuedAtMs,
    map: meta.mapId,
    robots: state.robots.map((r) => [r.id, r.cell.x, r.cell.y]),
    scenario: meta.scenarioId,
    seq: meta.seq,
    session: meta.session,
    ticks: ticks.map((t) =>
      [...t.moves]
        .sort((a, b) => (order.get(a.robot) ?? 99) - (order.get(b.robot) ?? 99))
        .map((m): BodyMove => [m.robot, m.to.x, m.to.y, m.goal?.x ?? -1, m.goal?.y ?? -1]),
    ),
    v: 1,
    worldHash: meta.worldHash,
  };
}

export function canonicalBody(body: PlanBody): string {
  return canonicalJson(body);
}
