import { describe, expect, it } from 'vitest';
import { centroid, fitDistance, outlineSegments, worldX, worldZ } from './layout';

const dims = { width: 20, height: 14 };

describe('scene layout helpers', () => {
  it('centres the floor on the origin', () => {
    expect(worldX(dims, 0)).toBe(-9.5);
    expect(worldX(dims, 19)).toBe(9.5);
    expect(worldZ(dims, 0)).toBe(-6.5);
    expect(worldZ(dims, 13)).toBe(6.5);
  });

  it('outlines only the outside of a cell set', () => {
    const cells = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ];
    // a 2x1 block has 6 outer edges, 6 segments of 6 numbers
    expect(outlineSegments(dims, cells)).toHaveLength(6 * 6);
  });

  it('finds the centre of a zone', () => {
    const [x, z] = centroid(dims, [
      { x: 4, y: 9 },
      { x: 5, y: 13 },
    ]);
    expect(x).toBeCloseTo(worldX(dims, 4.5));
    expect(z).toBeCloseTo(worldZ(dims, 11));
  });

  it('backs the camera off for narrow canvases so the whole floor still fits', () => {
    const wide = fitDistance(dims, 1.8, 38, 0.9);
    const narrow = fitDistance(dims, 0.8, 38, 0.9);
    expect(narrow).toBeGreaterThan(wide);
    expect(wide).toBeGreaterThan(10);
  });
});
