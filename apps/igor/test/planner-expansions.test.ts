import { createRng } from 'leash';
import { describe, expect, it } from 'vitest';
import { planTicks, type PlannerStats } from '../src/domain/route';
import { plannerCases } from './plannerRequests';

/**
 * Deterministic A* expansion counts of the benchmark requests (igor-world requirement 4.5), so a
 * heuristic or search regression fails here without depending on timing. If a planner change
 * moves these on purpose, re-run `npm run bench:planner` and update both.
 * Re-pinned in run 43b after the fulfilment start poses moved (scenarios.ts); the planner did not
 * change. `ticks` is the plan length, or `no route` (a leg past MAX_PLAN_TICKS, which S8 would reject).
 */
const PINNED: Record<string, { ticks: number | 'no route'; expansions: number }> = {
  'far-places-0': { ticks: 58, expansions: 178 },
  'far-places-1': { ticks: 43, expansions: 208 },
  'far-places-2': { ticks: 73, expansions: 218 },
  'far-places-3': { ticks: 90, expansions: 273 },
  'far-places-4': { ticks: 73, expansions: 251 },
  'far-places-5': { ticks: 92, expansions: 319 },
  'far-places-6': { ticks: 68, expansions: 185 },
  'far-places-7': { ticks: 42, expansions: 164 },
  'clear-aisle-a': { ticks: 'no route', expansions: 64 },
  'clear-aisle-b': { ticks: 'no route', expansions: 59 },
  'clear-aisle-c': { ticks: 'no route', expansions: 238 },
  'clear-aisle-d': { ticks: 'no route', expansions: 220 },
  'clear-aisle-e': { ticks: 'no route', expansions: 311 },
  'clear-aisle-f': { ticks: 'no route', expansions: 180 },
  'clear-aisle-g': { ticks: 'no route', expansions: 154 },
  'clear-aisle-h': { ticks: 74, expansions: 150 },
  'charge-all-0': { ticks: 81, expansions: 177 },
  'charge-all-1': { ticks: 81, expansions: 178 },
  'charge-all-2': { ticks: 83, expansions: 181 },
  'charge-all-3': { ticks: 83, expansions: 181 },
};

describe('planner expansion counts on fulfilment (pinned)', () => {
  const cases = plannerCases();

  it('covers the 20 benchmark requests', () => {
    expect(cases.map((c) => c.name)).toEqual(Object.keys(PINNED));
  });

  it.each(cases.map((c) => [c.name, c] as const))('%s', (name, c) => {
    const stats: PlannerStats = { expansions: 0, searches: 0 };
    const r = planTicks({
      state: c.state,
      requests: c.requests,
      forbidden: () => false,
      rng: createRng(c.seed),
      stats,
    });
    expect({ ticks: r.ok ? r.value.length : 'no route', expansions: stats.expansions }).toEqual(
      PINNED[name],
    );
  });

  it('rejects an unreachable goal from the distance field, without a search', () => {
    const c = cases[0];
    if (c === undefined) throw new Error('no cases');
    const robot = c.state.robots[0];
    if (robot === undefined) throw new Error('no robot');
    // Wall the robot in with shelves on its four neighbours.
    const { x, y } = robot.cell;
    const walls = [
      { x: x + 1, y },
      { x: x - 1, y },
      { x, y: y + 1 },
      { x, y: y - 1 },
    ];
    const state = { ...c.state, shelves: [...c.state.shelves, ...walls] };
    const stats: PlannerStats = { expansions: 0, searches: 0 };
    const r = planTicks({
      state,
      requests: [{ robot: robot.id, legs: [{ goal: state.packingStation, arrival: true }] }],
      forbidden: () => false,
      rng: createRng(1),
      stats,
    });
    expect(r.ok).toBe(false);
    expect(stats).toEqual({ expansions: 0, searches: 0 });
  });
});
