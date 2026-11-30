import { describe, expect, it } from 'vitest';
import {
  BASE_ELEVATION,
  centroid,
  fitDistance,
  fitElevation,
  outlineSegments,
  worldX,
  worldZ,
} from './layout';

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

  it('fits every floor corner inside both fields of view, for wide and narrow canvases', () => {
    const fov = 38;
    const tanV = Math.tan((fov * Math.PI) / 360);
    for (const aspect of [0.5, 0.8, 1.2, 1.6, 2.4]) {
      const e = fitElevation(dims, aspect);
      const dist = fitDistance(dims, aspect, fov, e);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const x = (sx * dims.width) / 2;
          const z = (sz * dims.height) / 2;
          const depth = dist - z * Math.cos(e);
          const up = -z * Math.sin(e);
          expect(Math.abs(x) / depth).toBeLessThan(tanV * aspect);
          expect(Math.abs(up) / depth).toBeLessThan(tanV);
        }
      }
    }
  });

  it('keeps the base viewing angle on wide canvases and looks down more steeply on narrow ones', () => {
    expect(fitElevation(dims, 2)).toBeCloseTo(BASE_ELEVATION, 1);
    expect(fitElevation(dims, 1.2)).toBeGreaterThan(fitElevation(dims, 2));
    expect(fitElevation(dims, 0.3)).toBeLessThanOrEqual((72 * Math.PI) / 180);
  });
});
