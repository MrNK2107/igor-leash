// Fixed planner requests on the generated `fulfilment` map, shared by `planner.bench.ts` (timing)
// and `planner-expansions.test.ts` (pinned expansion counts). Design igor-world §3.1.
import { toWarehouseState } from '../src/domain/fromWorld';
import { bfsDistance, cellKey, gridOf, isFree } from '../src/domain/geometry';
import type { Leg, RobotRequest } from '../src/domain/route';
import type { Cell, WarehouseState } from '../src/domain/types';
import { buildWorld, scenarioById, type MapId } from '../src/world/index';

export interface PlannerCase {
  name: string;
  state: WarehouseState;
  requests: RobotRequest[];
  seed: number;
}

export function stateFor(mapId: MapId, scenarioId: string): WarehouseState {
  const scenario = scenarioById(mapId, scenarioId);
  if (scenario === undefined) throw new Error(`no scenario ${mapId}/${scenarioId}`);
  return toWarehouseState(buildWorld(mapId, 1), scenario, 1);
}

/** Every robot to a different place, rotating through the places so most trips are long. */
function farPlaces(state: WarehouseState, offset: number): RobotRequest[] {
  const grid = gridOf(state);
  const starts = new Set(state.robots.map((r) => cellKey(grid, r.cell)));
  const places = [...state.places].sort((a, b) => (a.name < b.name ? -1 : 1));
  const taken = new Set<number>();
  return state.robots.map((r, j): RobotRequest => {
    for (let i = 0; i < places.length; i++) {
      const place = places[(offset + j * 3 + i) % places.length];
      const goal = place?.cells.find((c) => {
        if (!isFree(grid, c)) return false;
        const k = cellKey(grid, c);
        return !taken.has(k) && !starts.has(k);
      });
      if (goal !== undefined) {
        taken.add(cellKey(grid, goal));
        return { robot: r.id, legs: [{ goal, arrival: false }] };
      }
    }
    throw new Error(`no free place cell for ${r.id}`);
  });
}

/** The three robots nearest an aisle take its pallets to packing and come back (as compileClear). */
function clearAisle(state: WarehouseState, aisleName: string, count: number): RobotRequest[] {
  const aisle = state.aisles.find((a) => a.name === aisleName);
  if (aisle === undefined) throw new Error(`no aisle ${aisleName}`);
  const grid = gridOf(state);
  const chosen = state.robots
    .map((r, index) => ({ r, index, d: bfsDistance(grid, r.cell, [aisle.end]) }))
    .filter((e) => e.d < Number.POSITIVE_INFINITY)
    .sort((a, b) => a.d - b.d || a.index - b.index)
    .slice(0, Math.min(count, aisle.pallets))
    .map((e) => e.r);
  return chosen.map((r, j): RobotRequest => {
    const legs: Leg[] = [];
    for (let p = j; p < aisle.pallets; p += chosen.length) {
      legs.push({ goal: aisle.end, arrival: true }, { goal: state.packingStation, arrival: true });
    }
    legs.push({ goal: r.cell, arrival: false });
    return { robot: r.id, legs };
  });
}

/** Every robot to the nearest charger still free (as compileCharge). */
function chargeAll(state: WarehouseState): RobotRequest[] {
  const grid = gridOf(state);
  const taken = new Set<number>();
  return state.robots.map((r): RobotRequest => {
    let pick: { c: Cell; d: number; k: number } | undefined;
    for (const [k, c] of state.chargers.entries()) {
      if (taken.has(k)) continue;
      const d = bfsDistance(grid, r.cell, [c]);
      if (pick === undefined || d < pick.d) pick = { c, d, k };
    }
    if (pick === undefined) throw new Error(`no charger for ${r.id}`);
    taken.add(pick.k);
    return { robot: r.id, legs: [{ goal: pick.c, arrival: false }] };
  });
}

/** 20 requests on `fulfilment`: 8 × six robots to far places, 8 × clear an aisle with 3, 4 × charge all. */
export function plannerCases(): PlannerCase[] {
  const night = stateFor('fulfilment', 'night-pick');
  const blocked = stateFor('fulfilment', 'blocked-aisle');
  const out: PlannerCase[] = [];
  for (let i = 0; i < 8; i++) {
    const state = i % 2 === 0 ? night : blocked;
    out.push({ name: `far-places-${i}`, state, requests: farPlaces(state, i * 5), seed: 100 + i });
  }
  for (const [i, aisle] of night.aisles.map((a) => a.name).entries()) {
    const state = i % 2 === 0 ? night : blocked;
    out.push({
      name: `clear-${aisle}`,
      state,
      requests: clearAisle(state, aisle, 3),
      seed: 200 + i,
    });
  }
  for (let i = 0; i < 4; i++) {
    const state = i < 2 ? night : blocked;
    out.push({ name: `charge-all-${i}`, state, requests: chargeAll(state), seed: 300 + i });
  }
  return out;
}
