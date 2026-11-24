import { CHARGE_PER_TICK, MAX_BATTERY } from './constants';
import { manhattan, sameCell } from './geometry';
import type { Aisle, Move, Robot, Tick, WarehouseState } from './types';

/**
 * Pure transition for one tick. Does not modify `state` or `tick`.
 *
 * - A listed robot jumps to `to` (cells in between are the rules' business) and pays 1 battery
 *   per cell, never going below 0.
 * - A robot with no move, or a move onto its own cell, waits; waiting on a charger gives +5.
 * - Arriving (reaching the end `goal` of its path by a real move) at a non-empty aisle end picks
 *   a pallet up; arriving at the packing station while carrying delivers it. Walking over them
 *   on the way elsewhere does nothing.
 * - Robots are processed in state order, so two robots arriving at the same aisle end in one
 *   tick take pallets in that order.
 *
 * Throws on a move for an unknown robot or two moves for one robot; `verify` turns that into a
 * rejection.
 */
export function apply(state: WarehouseState, tick: Tick): WarehouseState {
  const moves = new Map<string, Move>();
  for (const m of tick.moves) {
    if (!state.robots.some((r) => r.id === m.robot)) {
      throw new Error(`There is no robot called ${m.robot}.`);
    }
    if (moves.has(m.robot)) throw new Error(`${m.robot} has two moves in one tick.`);
    moves.set(m.robot, m);
  }

  let aisles: readonly Aisle[] = state.aisles;
  let delivered = state.delivered;

  const robots: Robot[] = state.robots.map((r) => {
    const move = moves.get(r.id);
    if (move === undefined || sameCell(move.to, r.cell)) {
      const onCharger = state.chargers.some((c) => sameCell(c, r.cell));
      return onCharger
        ? { ...r, cell: { ...r.cell }, battery: Math.min(MAX_BATTERY, r.battery + CHARGE_PER_TICK) }
        : { ...r, cell: { ...r.cell } };
    }
    const moved: Robot = {
      ...r,
      cell: { x: move.to.x, y: move.to.y },
      battery: Math.max(0, r.battery - manhattan(r.cell, move.to)),
    };
    // Only reaching the end of the declared path counts as an arrival: a robot that just walks
    // over an aisle end or the packing station on its way somewhere else neither picks up nor
    // delivers.
    const arrived = move.goal !== undefined && sameCell(move.goal, move.to);
    if (!arrived) return moved;
    if (!r.carrying) {
      const idx = aisles.findIndex((a) => sameCell(a.end, move.to) && a.pallets > 0);
      if (idx >= 0) {
        aisles = aisles.map((a, i) => (i === idx ? { ...a, pallets: a.pallets - 1 } : a));
        moved.carrying = true;
      }
    } else if (sameCell(state.packingStation, move.to)) {
      moved.carrying = false;
      delivered += 1;
    }
    return moved;
  });

  return {
    ...state,
    aisles: aisles === state.aisles ? state.aisles : [...aisles],
    robots,
    delivered,
    tick: state.tick + 1,
  };
}

/** Plain-English description of one tick for traces and logs. */
export function describeTick(tick: Tick): string {
  if (tick.moves.length === 0) return 'All robots wait.';
  return tick.moves
    .map((m) => `Robot ${m.robot.replace('robot-', '')} moves to (${m.to.x}, ${m.to.y})`)
    .join('; ');
}
