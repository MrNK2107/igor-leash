import { describe, expect, it } from 'vitest';
import { buildWorld } from '../../world';
import {
  cameraBasis,
  framePerspective,
  sceneBounds,
  topDownZoom,
  VIEW,
  viewDirection,
  workBounds,
  type Vec3,
} from './camera';
import { cellToMetric, yawOfDirection, yawOfFacing } from './coords';

const world = buildWorld('fulfilment', 1);
const box = sceneBounds(world);

describe('scene coordinates', () => {
  it('puts cell centres at x + 0.5, y + 0.5 metres', () => {
    expect(cellToMetric(0, 0)).toEqual({ x: 0.5, z: 0.5 });
    expect(cellToMetric(69, 49)).toEqual({ x: 69.5, z: 49.5 });
  });

  it('turns floor directions and compass facings into the same yaw', () => {
    expect(yawOfDirection(1, 0)).toBeCloseTo(yawOfFacing('E'));
    expect(yawOfDirection(0, -1)).toBeCloseTo(yawOfFacing('N'));
    expect(yawOfDirection(0, 1)).toBeCloseTo(yawOfFacing('S'));
    expect(Math.abs(yawOfDirection(-1, 0))).toBeCloseTo(Math.PI);
  });
});

describe('camera framing', () => {
  it('frames the whole building and the yard trailers', () => {
    expect(box.min[0]).toBeLessThanOrEqual(0);
    expect(box.max[0]).toBeGreaterThan(world.size.width + 10);
    expect(box.max[2]).toBeGreaterThanOrEqual(world.size.depth);
    expect(box.max[1]).toBeGreaterThanOrEqual(8);
  });

  it('keeps every corner of the box inside the frustum, wide and narrow canvases', () => {
    const tanV = Math.tan((VIEW.fovDeg * Math.PI) / 360);
    for (const aspect of [0.6, 1, 1.4, 1.78, 2.4]) {
      const f = framePerspective(box, aspect);
      const dir = viewDirection(VIEW.azimuth, VIEW.elevation);
      const { right, up, forward } = cameraBasis(dir);
      for (let i = 0; i < 8; i++) {
        const p: Vec3 = [
          i & 1 ? box.max[0] : box.min[0],
          i & 2 ? box.max[1] : box.min[1],
          i & 4 ? box.max[2] : box.min[2],
        ];
        const rel = [p[0] - f.position[0], p[1] - f.position[1], p[2] - f.position[2]];
        const d = (a: Vec3) => rel[0]! * a[0] + rel[1]! * a[1] + rel[2]! * a[2];
        const depth = d(forward);
        expect(depth).toBeGreaterThan(0);
        expect(Math.abs(d(right)) / depth).toBeLessThanOrEqual(tanV * aspect + 1e-9);
        expect(Math.abs(d(up)) / depth).toBeLessThanOrEqual(tanV + 1e-9);
      }
    }
  });

  it('backs off for narrow canvases and looks from the south-east, above the roof line', () => {
    const wide = framePerspective(box, 1.78);
    const narrow = framePerspective(box, 0.8);
    expect(narrow.distance).toBeGreaterThan(wide.distance);
    expect(wide.position[0]).toBeGreaterThan(wide.target[0]);
    expect(wide.position[2]).toBeGreaterThan(world.size.depth);
    expect(wide.position[1]).toBeGreaterThan(30);
  });

  it('fits the top-down view in both directions', () => {
    const z = topDownZoom(box, 1200, 700);
    expect((box.max[0] - box.min[0]) * z).toBeLessThanOrEqual(1200);
    expect((box.max[2] - box.min[2]) * z).toBeLessThanOrEqual(700);
  });
});

describe('default framing on the working floor', () => {
  it('comes closer than the whole-site framing, from the same direction', () => {
    for (const aspect of [1, 1.6, 2.2]) {
      const work = framePerspective(workBounds(world), aspect);
      const all = framePerspective(box, aspect);
      expect(work.distance).toBeLessThan(all.distance);
    }
  });
});
