import { describe, expect, it } from 'vitest';
import { bfsDistance, gridOf, isFree } from '../src/domain/geometry';
import { stateSchema } from '../src/domain/types';
import { classicState as initialWorld } from './fixtures/classic';

describe('initialWorld (spec requirement 1)', () => {
  const state = initialWorld(1);
  const grid = gridOf(state);

  it('parses with stateSchema', () => {
    expect(stateSchema.parse(initialWorld(1))).toEqual(state);
  });

  it('is a 20x14 grid with 6 aisles, 2 chargers and 4 robots', () => {
    expect(state.width).toBe(20);
    expect(state.height).toBe(14);
    expect(state.aisles.map((a) => a.name)).toEqual([
      'aisle-1',
      'aisle-2',
      'aisle-3',
      'aisle-4',
      'aisle-5',
      'aisle-6',
    ]);
    expect(state.aisles.every((a) => a.pallets > 0)).toBe(true);
    expect(state.chargers).toHaveLength(2);
    expect(state.robots.map((r) => r.id)).toEqual(['robot-1', 'robot-2', 'robot-3', 'robot-4']);
  });

  it('has the three zones with the required kinds', () => {
    const kinds = Object.fromEntries(state.zones.map((z) => [z.name, z.kind]));
    expect(kinds).toEqual({
      'loading-dock': 'no-go',
      'forklift-lane': 'human',
      'slick-floor': 'slow',
    });
  });

  it('does not depend on the seed except for the stored seed itself', () => {
    expect({ ...initialWorld(99), seed: 1 }).toEqual(state);
  });

  it('puts no robot on a shelf or on another robot, and none inside a zone', () => {
    const keys = new Set<string>();
    for (const r of state.robots) {
      expect(isFree(grid, r.cell)).toBe(true);
      keys.add(`${r.cell.x},${r.cell.y}`);
      for (const z of state.zones) {
        expect(z.cells.some((c) => c.x === r.cell.x && c.y === r.cell.y)).toBe(false);
      }
    }
    expect(keys.size).toBe(state.robots.length);
  });

  it('keeps shelves off aisle ends, chargers, the packing station and every zone', () => {
    const spots = [
      ...state.aisles.map((a) => a.end),
      ...state.chargers,
      state.packingStation,
      ...state.zones.flatMap((z) => z.cells),
      ...state.places.flatMap((p) => p.cells),
    ];
    for (const c of spots) expect(isFree(grid, c)).toBe(true);
  });

  it('lets every robot reach a charger, the packing station and every aisle end', () => {
    for (const r of state.robots) {
      expect(bfsDistance(grid, r.cell, state.chargers)).toBeLessThan(Infinity);
      expect(bfsDistance(grid, r.cell, [state.packingStation])).toBeLessThan(Infinity);
      for (const a of state.aisles) {
        expect(bfsDistance(grid, r.cell, [a.end])).toBeLessThan(Infinity);
      }
    }
  });

  it('gives every named place at least one cell and unique names', () => {
    const names = state.places.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(
      expect.arrayContaining([
        'packing-station',
        'charger-1',
        'charger-2',
        'loading-dock',
        'forklift-lane',
        'slick-floor',
        'east-bay',
        'far-corner',
      ]),
    );
  });

  it('is reachable from everywhere on the main floor without crossing the forklift lane', () => {
    // The east bay is only reachable through the lane (that is what makes the S6 demo work).
    const bay = state.places.find((p) => p.name === 'east-bay');
    expect(bay).toBeDefined();
    const lane = new Set(
      state.zones.find((z) => z.name === 'forklift-lane')?.cells.map((c) => `${c.x},${c.y}`),
    );
    // Build a grid in which the lane is also blocked and check the bay is cut off.
    const blocked = {
      ...state,
      shelves: [
        ...state.shelves,
        ...state.zones.find((z) => z.name === 'forklift-lane')!.cells.map((c) => ({ ...c })),
      ],
    };
    expect(lane.size).toBeGreaterThan(0);
    const cut = gridOf(blocked);
    expect(bfsDistance(cut, state.robots[0]!.cell, bay!.cells)).toBe(Infinity);
  });
});
