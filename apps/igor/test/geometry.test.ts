import { describe, expect, it } from 'vitest';
import {
  bfsDistance,
  distanceField,
  fieldDistance,
  gridOf,
  inGrid,
  isFree,
  manhattan,
  sweptCells,
  zonesAt,
} from '../src/domain/geometry';
import { classicState as initialWorld } from './fixtures/classic';

describe('sweptCells', () => {
  it('is empty when the cell does not change', () => {
    expect(sweptCells({ x: 3, y: 4 }, { x: 3, y: 4 })).toEqual([]);
  });

  it('sweeps x first, then y, excluding the start and including the end', () => {
    expect(sweptCells({ x: 1, y: 1 }, { x: 3, y: 0 })).toEqual([
      { x: 2, y: 1 },
      { x: 3, y: 1 },
      { x: 3, y: 0 },
    ]);
  });

  it('works for negative directions and off-grid targets', () => {
    expect(sweptCells({ x: 0, y: 0 }, { x: -2, y: -1 })).toEqual([
      { x: -1, y: 0 },
      { x: -2, y: 0 },
      { x: -2, y: -1 },
    ]);
  });

  it('has as many cells as the Manhattan distance', () => {
    const a = { x: 2, y: 9 };
    const b = { x: 6, y: 7 };
    expect(sweptCells(a, b)).toHaveLength(manhattan(a, b));
  });

  it('refuses absurd distances instead of looping for ever', () => {
    expect(() => sweptCells({ x: 0, y: 0 }, { x: 1_000_000_000, y: 0 })).toThrow(RangeError);
  });
});

describe('grid helpers', () => {
  const state = initialWorld(1);
  const grid = gridOf(state);

  it('knows the bounds and shelves', () => {
    expect(inGrid(grid, { x: 0, y: 0 })).toBe(true);
    expect(inGrid(grid, { x: 19, y: 13 })).toBe(true);
    expect(inGrid(grid, { x: 20, y: 0 })).toBe(false);
    expect(inGrid(grid, { x: 0, y: -1 })).toBe(false);
    expect(isFree(grid, { x: 1, y: 3 })).toBe(false);
    expect(isFree(grid, { x: 2, y: 3 })).toBe(true);
  });

  it('caches the grid per shelves array', () => {
    expect(gridOf({ ...state, robots: [] } as typeof state)).toBe(grid);
  });

  it('finds zones by cell and ignores off-grid cells', () => {
    expect(zonesAt(state, { x: 4, y: 9 }).map((z) => z.name)).toEqual(['loading-dock']);
    expect(zonesAt(state, { x: 14, y: 0 }).map((z) => z.name)).toEqual(['forklift-lane']);
    expect(zonesAt(state, { x: 0, y: 0 })).toEqual([]);
    expect(zonesAt(state, { x: 20, y: 0 })).toEqual([]);
  });
});

describe('bfsDistance and distanceField', () => {
  const state = initialWorld(1);
  const grid = gridOf(state);

  it('is 0 at a target and walks around shelves', () => {
    expect(bfsDistance(grid, { x: 0, y: 0 }, [{ x: 0, y: 0 }])).toBe(0);
    // (2,2) to (2,9) goes straight down aisle-1.
    expect(bfsDistance(grid, { x: 2, y: 2 }, [{ x: 2, y: 9 }])).toBe(7);
    // (0,5) to (2,5): the shelf column at x=1 is in the way, so go up and around (or down).
    expect(bfsDistance(grid, { x: 0, y: 5 }, [{ x: 2, y: 5 }])).toBeGreaterThan(2);
  });

  it('picks the nearest of several targets', () => {
    const d = bfsDistance(grid, { x: 1, y: 1 }, state.chargers);
    expect(d).toBe(2);
  });

  it('is Infinity from a shelf, off the grid, or with no usable targets', () => {
    expect(bfsDistance(grid, { x: 1, y: 3 }, state.chargers)).toBe(Infinity);
    expect(bfsDistance(grid, { x: -1, y: 0 }, state.chargers)).toBe(Infinity);
    expect(bfsDistance(grid, { x: 0, y: 0 }, [{ x: 1, y: 3 }])).toBe(Infinity);
    expect(bfsDistance(grid, { x: 0, y: 0 }, [])).toBe(Infinity);
  });

  it('distanceField agrees with bfsDistance on every cell', () => {
    const field = distanceField(grid, state.chargers);
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        expect(fieldDistance(grid, field, { x, y })).toBe(
          bfsDistance(grid, { x, y }, state.chargers),
        );
      }
    }
  });

  it('fieldDistance is Infinity off the grid', () => {
    const field = distanceField(grid, state.chargers);
    expect(fieldDistance(grid, field, { x: -3, y: 2 })).toBe(Infinity);
  });
});
