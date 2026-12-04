import { canonicalJson } from '../../../apps/igor/src/world';
import { igorDomain, type Tick, type WarehouseState } from '../../../apps/igor/src/domain';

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
  /** Robots holding a pallet when the plan starts, in state order. */
  carrying: string[];
  issuedAtMs: number;
  map: string;
  /** The packing station cell. */
  packing: [number, number];
  /** Every aisle end as `[x, y, pallets left]`, in state order. */
  pallets: [number, number, number][];
  robots: [string, number, number][];
  /** Rule ids the bridge's Leash ran on this plan (`igorDomain.rules`). */
  rules: string[];
  scenario: string;
  seq: number;
  session: string;
  ticks: BodyMove[][];
  v: 2;
  worldHash: string;
}

/** Rule ids Leash runs on every IGOR plan, in rule order (S1-S9). */
export const LEASH_RULE_IDS: readonly string[] = igorDomain.rules.map((r) => r.id);

/**
 * The canonical body of a verified plan (version 2): every robot of `state` in state order with
 * its start cell, and per tick the moves as `[robot, to_x, to_y, goal_x, goal_y]` (goal `-1, -1`
 * when absent), also in state order; plus the load Leash verified against (who carries, pallets
 * per aisle end, the packing station) and the rules it ran, so the gate can re-check S9 on the
 * same facts. Integers and ASCII only, so `canonicalJson` is the exact text the gate
 * re-serialises with `json.dumps(sort_keys=True, separators=(",", ":"))`.
 */
export function planBody(meta: BodyMeta, state: WarehouseState, ticks: readonly Tick[]): PlanBody {
  const order = new Map(state.robots.map((r, i) => [r.id, i]));
  return {
    carrying: state.robots.filter((r) => r.carrying).map((r) => r.id),
    issuedAtMs: meta.issuedAtMs,
    map: meta.mapId,
    packing: [state.packingStation.x, state.packingStation.y],
    pallets: state.aisles.map((a): [number, number, number] => [a.end.x, a.end.y, a.pallets]),
    robots: state.robots.map((r) => [r.id, r.cell.x, r.cell.y]),
    rules: [...LEASH_RULE_IDS],
    scenario: meta.scenarioId,
    seq: meta.seq,
    session: meta.session,
    ticks: ticks.map((t) =>
      [...t.moves]
        .sort((a, b) => (order.get(a.robot) ?? 99) - (order.get(b.robot) ?? 99))
        .map((m): BodyMove => [m.robot, m.to.x, m.to.y, m.goal?.x ?? -1, m.goal?.y ?? -1]),
    ),
    v: 2,
    worldHash: meta.worldHash,
  };
}

export function canonicalBody(body: PlanBody): string {
  return canonicalJson(body);
}
