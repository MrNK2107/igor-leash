import { describe, expect, it } from 'vitest';
import { BANDS, LIDAR } from '../../world/safetyFields';
import { beamAngle } from './browserLidar';
import { FIELD } from './fleet';
import { bandFor, FieldOverlay, fieldState, insidePoly, reach } from './safetyFields.view';

function rangesWithHitAt(x: number, y: number): Float32Array {
  // the beam pointing at (x, y) in base_link sees a return there
  const r = new Float32Array(LIDAR.samples).fill(LIDAR.rangeMax);
  const dx = x - LIDAR.mount[0];
  const dy = y - LIDAR.mount[1];
  const a = Math.atan2(dy, dx);
  let best = 0;
  for (let i = 0; i < LIDAR.samples; i++) {
    if (Math.abs(beamAngle(i) - a) < Math.abs(beamAngle(best) - a)) best = i;
  }
  r[best] = Math.hypot(dx, dy);
  return r;
}

describe('safety fields in the browser', () => {
  it('picks the band from the speed exactly as BANDS defines it', () => {
    for (const b of BANDS) {
      const mid = (b.vMin + b.vMax) / 2;
      expect(bandFor(mid).id).toBe(b.id);
    }
    expect(bandFor(0).id).toBe(BANDS[0]?.id);
    expect(bandFor(5).id).toBe(BANDS.filter((b) => b.vMin >= 0).at(-1)?.id);
    expect(bandFor(-0.2).vMax).toBeLessThanOrEqual(0);
  });

  it('marks a hit inside the protective field as stopped, inside the warning field as slowing', () => {
    const band = bandFor(1);
    const pr = reach(band.protective);
    const wr = reach(band.warning);
    expect(fieldState(rangesWithHitAt(pr - 0.05, 0), band)).toBe(FIELD.stopped);
    expect(fieldState(rangesWithHitAt((pr + wr) / 2, 0), band)).toBe(FIELD.slowing);
    expect(fieldState(rangesWithHitAt(wr + 1, 0), band)).toBe(FIELD.clear);
    expect(fieldState(new Float32Array(LIDAR.samples).fill(LIDAR.rangeMax), band)).toBe(
      FIELD.clear,
    );
  });

  it('point-in-polygon agrees with the field rectangles', () => {
    const p = bandFor(0.5).protective;
    expect(insidePoly(p, 0.4, 0)).toBe(true);
    expect(insidePoly(p, 5, 0)).toBe(false);
    expect(insidePoly(p, 0.4, 2)).toBe(false);
  });

  it('draws longer fields for a moving robot than for a waiting one', () => {
    const o = new FieldOverlay(2);
    o.update({ n: 2, x: [10, 20], z: [10, 10], yaw: [0, 0], speed: [0, 1] }, true);
    expect(o.group.visible).toBe(true);
    // two triangles per rectangle per robot
    expect(o.drawnTriangles('warning')).toBe(4);
    const xs = (from: number) =>
      Array.from({ length: 6 }, (_, k) => o.vertex('warning', from + k)[0]);
    const waitingReach = Math.max(...xs(0)) - 10;
    const movingReach = Math.max(...xs(6)) - 20;
    expect(waitingReach).toBeCloseTo(reach(bandFor(0).warning), 3);
    expect(movingReach).toBeCloseTo(reach(bandFor(1).warning), 3);
    expect(movingReach).toBeGreaterThan(waitingReach);
    o.dispose();
  });

  it('hides every field when the layer is off', () => {
    const o = new FieldOverlay(1);
    o.update({ n: 1, x: [1], z: [1], yaw: [0], speed: [1] }, false);
    expect(o.group.visible).toBe(false);
    o.update({ n: 1, x: [1], z: [1], yaw: [0], speed: [1] }, true);
    expect(o.group.visible).toBe(true);
    o.dispose();
  });
});
