// Shared test helpers for IGOR (not imported by runtime code).
import type { Cell, Robot, Tick, WarehouseState } from '../src/domain/types';
import { classicState as initialWorld } from './fixtures/classic';

export const cell = (x: number, y: number): Cell => ({ x, y });

/** The fixed warehouse with some robots moved or changed. */
export function worldWith(patches: Record<string, Partial<Robot>>, seed = 1): WarehouseState {
  const base = initialWorld(seed);
  return {
    ...base,
    robots: base.robots.map((r) => ({ ...r, ...(patches[r.id] ?? {}) })),
  };
}

/** A small open floor with no shelves, zones, aisles or places, for planner unit tests. */
export function openFloor(
  width: number,
  height: number,
  robots: readonly { id: string; at: Cell }[],
  shelves: readonly Cell[] = [],
): WarehouseState {
  return {
    width,
    height,
    shelves: [...shelves],
    aisles: [],
    packingStation: { x: width - 1, y: height - 1 },
    chargers: [],
    zones: [],
    places: [],
    robots: robots.map((r) => ({ id: r.id, cell: { ...r.at }, battery: 100, carrying: false })),
    tick: 0,
    delivered: 0,
    seed: 1,
  };
}

/**
 * Naive conflict finder for planner tests: positions of every robot at every tick, then a
 * plain double loop for shared cells and swaps. Returns a list of problems.
 */
export function conflictsOf(initial: WarehouseState, ticks: readonly Tick[]): string[] {
  const problems: string[] = [];
  let prev = initial.robots.map((r) => ({ id: r.id, cell: { ...r.cell } }));
  ticks.forEach((tick, t) => {
    const next = prev.map((r) => {
      const move = tick.moves.find((m) => m.robot === r.id);
      return { id: r.id, cell: move === undefined ? { ...r.cell } : { ...move.to } };
    });
    for (let a = 0; a < next.length; a++) {
      for (let b = a + 1; b < next.length; b++) {
        const na = next[a]!;
        const nb = next[b]!;
        const pa = prev[a]!;
        const pb = prev[b]!;
        if (na.cell.x === nb.cell.x && na.cell.y === nb.cell.y) {
          problems.push(`tick ${t + 1}: ${na.id} and ${nb.id} share a cell`);
        }
        if (
          pa.cell.x === nb.cell.x &&
          pa.cell.y === nb.cell.y &&
          pb.cell.x === na.cell.x &&
          pb.cell.y === na.cell.y &&
          !(pa.cell.x === pb.cell.x && pa.cell.y === pb.cell.y)
        ) {
          problems.push(`tick ${t + 1}: ${na.id} and ${nb.id} swap cells`);
        }
      }
    }
    prev = next;
  });
  return problems;
}
