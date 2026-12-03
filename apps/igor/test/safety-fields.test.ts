import { describe, expect, it } from 'vitest';
import { BANDS, fieldsHash, fieldsPayload, type Poly } from '../src/world';

// The test's own arithmetic (igor-amr requirement 3.2): half the 0.7 m chassis, 0.15 s reaction,
// braking at 1.5 m/s² (v²/3) and a 0.10 m margin. Deliberately not imported from the module.
const required = (v: number): number => 0.35 + v * 0.15 + (v * v) / 3 + 0.1;

const xs = (p: Poly) => p.points.map(([x]) => x);
const ys = (p: Poly) => p.points.map(([, y]) => y);

/** Ray-casting point-in-polygon, boundary counted as inside. */
function inside(p: Poly, x: number, y: number): boolean {
  const pts = p.points;
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i] as [number, number];
    const [xj, yj] = pts[j] as [number, number];
    const onEdge =
      Math.abs((xj - xi) * (y - yi) - (yj - yi) * (x - xi)) < 1e-9 &&
      x >= Math.min(xi, xj) - 1e-9 &&
      x <= Math.max(xi, xj) + 1e-9 &&
      y >= Math.min(yi, yj) - 1e-9 &&
      y <= Math.max(yi, yj) + 1e-9;
    if (onEdge) return true;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function signedArea(p: Poly): number {
  let a = 0;
  const pts = p.points;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i] as [number, number];
    const [x1, y1] = pts[(i + 1) % pts.length] as [number, number];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

describe('safety fields', () => {
  const forward = BANDS.filter((b) => b.vMin >= 0);
  const reverse = BANDS.filter((b) => b.vMax <= 0 && b.vMin < 0);

  it('has three forward bands and one reverse band', () => {
    expect(forward.map((b) => b.id)).toEqual(['band_0', 'band_1', 'band_2']);
    expect(reverse.map((b) => b.id)).toEqual(['reverse']);
  });

  it('forward bands are contiguous from 0 to 1.0 m/s', () => {
    const sorted = [...forward].sort((a, b) => a.vMin - b.vMin);
    expect(sorted[0]?.vMin).toBe(0);
    expect(sorted.at(-1)?.vMax).toBe(1.0);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i]?.vMin).toBe(sorted[i - 1]?.vMax);
    }
    // The reverse band joins the forward ones at 0.
    expect(reverse[0]?.vMax).toBe(0);
  });

  it('every protective field reaches the stopping distance at the band top speed', () => {
    for (const b of forward) {
      expect(Math.max(...xs(b.protective))).toBeGreaterThanOrEqual(required(b.vMax));
    }
    for (const b of reverse) {
      expect(-Math.min(...xs(b.protective))).toBeGreaterThanOrEqual(required(-b.vMin));
    }
  });

  it('every protective field covers the whole chassis plus a side margin', () => {
    for (const b of BANDS) {
      for (const [x, y] of [
        [0.35, 0.25],
        [0.35, -0.25],
        [-0.35, 0.25],
        [-0.35, -0.25],
      ] as const) {
        expect(inside(b.protective, x, y), `${b.id} (${x}, ${y})`).toBe(true);
      }
      expect(Math.min(...ys(b.protective))).toBeLessThanOrEqual(-0.35);
      expect(Math.max(...ys(b.protective))).toBeGreaterThanOrEqual(0.35);
    }
  });

  it('every warning field contains its protective field and reaches further', () => {
    for (const b of BANDS) {
      for (const [x, y] of b.protective.points) {
        expect(inside(b.warning, x, y), `${b.id} vertex (${x}, ${y})`).toBe(true);
      }
      const reach = (p: Poly) => Math.max(...xs(p).map(Math.abs));
      expect(reach(b.warning)).toBeGreaterThan(reach(b.protective));
    }
  });

  it('fields are counter-clockwise and grow with speed', () => {
    for (const b of BANDS) {
      expect(signedArea(b.protective)).toBeGreaterThan(0);
      expect(signedArea(b.warning)).toBeGreaterThan(0);
    }
    const reaches = forward.map((b) => Math.max(...xs(b.protective)));
    expect(reaches).toEqual([...reaches].sort((a, b) => a - b));
  });

  it('payload is integers only and the hash is pinned', () => {
    const json = JSON.stringify(fieldsPayload());
    expect(json).not.toMatch(/\d\.\d/);
    expect(fieldsHash()).toBe('33705d5b0f492b54');
  });
});
