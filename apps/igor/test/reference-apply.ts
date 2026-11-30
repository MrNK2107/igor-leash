import type { Tick, WarehouseState } from '../src/domain/types';

/**
 * Independent reference simulator for IGOR (rule-audit concern 9). It never imports
 * `src/domain/apply.ts` or its helpers (only types). Semantics come from the IGOR spec
 * requirement 3 and the steering text:
 * - a robot with a move to another cell jumps there and pays 1 battery per cell of Manhattan
 *   distance, never below 0;
 * - a robot without a move, or a move onto its own cell, waits; waiting on a charger gives +5
 *   battery, capped at 100;
 * - on ARRIVAL (a real move whose `goal` equals its target) at the end cell of an aisle that
 *   still has pallets, an empty robot takes one pallet; a loaded robot arriving at the packing
 *   station delivers (delivered + 1); robots are handled in state order.
 */
export interface RefRobot {
  id: string;
  x: number;
  y: number;
  battery: number;
  carrying: boolean;
}
export interface RefState {
  robots: RefRobot[];
  pallets: number[];
  delivered: number;
}

export function refStart(s: WarehouseState): RefState {
  return {
    robots: s.robots.map((r) => ({
      id: r.id,
      x: r.cell.x,
      y: r.cell.y,
      battery: r.battery,
      carrying: r.carrying,
    })),
    pallets: s.aisles.map((a) => a.pallets),
    delivered: s.delivered,
  };
}

export function refStep(world: WarehouseState, cur: RefState, tick: Tick): RefState {
  const pallets = [...cur.pallets];
  let delivered = cur.delivered;
  const robots = cur.robots.map((r): RefRobot => {
    const mv = tick.moves.find((m) => m.robot === r.id);
    if (mv === undefined || (mv.to.x === r.x && mv.to.y === r.y)) {
      const charging = world.chargers.some((c) => c.x === r.x && c.y === r.y);
      return { ...r, battery: charging ? Math.min(100, r.battery + 5) : r.battery };
    }
    const cost = Math.abs(mv.to.x - r.x) + Math.abs(mv.to.y - r.y);
    const out: RefRobot = {
      ...r,
      x: mv.to.x,
      y: mv.to.y,
      battery: Math.max(0, r.battery - cost),
    };
    const arrived = mv.goal !== undefined && mv.goal.x === mv.to.x && mv.goal.y === mv.to.y;
    if (!arrived) return out;
    if (!r.carrying) {
      for (let i = 0; i < world.aisles.length; i++) {
        const a = world.aisles[i]!;
        if (a.end.x === mv.to.x && a.end.y === mv.to.y && (pallets[i] ?? 0) > 0) {
          pallets[i] = (pallets[i] ?? 0) - 1;
          out.carrying = true;
          break;
        }
      }
    } else if (world.packingStation.x === mv.to.x && world.packingStation.y === mv.to.y) {
      out.carrying = false;
      delivered++;
    }
    return out;
  });
  return { robots, pallets, delivered };
}

/** States after each tick (not including the start). */
export function refRun(world: WarehouseState, ticks: readonly Tick[]): RefState[] {
  const out: RefState[] = [];
  let cur = refStart(world);
  for (const t of ticks) {
    cur = refStep(world, cur, t);
    out.push(cur);
  }
  return out;
}
