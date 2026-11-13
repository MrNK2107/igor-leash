import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { arbGridCell, arbRng, arbSubset } from './arbitraries';

describe('generator helpers', () => {
  it('arbGridCell stays inside the grid and covers its corners', () => {
    const cells = fc.sample(arbGridCell(3, 2), { numRuns: 500, seed: 3 });
    for (const c of cells) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThan(3);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThan(2);
    }
    expect(new Set(cells.map((c) => `${c.x},${c.y}`)).size).toBe(6);
  });

  it('arbGridCell rejects an empty grid', () => {
    expect(() => arbGridCell(0, 5)).toThrow(RangeError);
    expect(() => arbGridCell(2.5, 5)).toThrow(RangeError);
  });

  it('arbSubset yields ordered subsets of the items, honouring length bounds', () => {
    const items = ['a', 'b', 'c', 'd'];
    for (const s of fc.sample(arbSubset(items, { minLength: 1, maxLength: 3 }), {
      numRuns: 200,
      seed: 4,
    })) {
      expect(s.length).toBeGreaterThanOrEqual(1);
      expect(s.length).toBeLessThanOrEqual(3);
      expect(s.map((x) => items.indexOf(x))).toEqual(
        s.map((x) => items.indexOf(x)).sort((a, b) => a - b),
      );
      expect(new Set(s).size).toBe(s.length);
    }
  });

  it('arbRng is deterministic by seed and yields working generators', () => {
    const draw = (seed: number) =>
      fc.sample(arbRng, { numRuns: 20, seed }).map((r) => [r.next(), r.int(1, 6)]);
    expect(draw(11)).toEqual(draw(11));
    expect(draw(11)).not.toEqual(draw(12));
    for (const [f, i] of draw(5)) {
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      expect(i).toBeGreaterThanOrEqual(1);
      expect(i).toBeLessThanOrEqual(6);
    }
  });
});
