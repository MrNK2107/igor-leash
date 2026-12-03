import { describe, expect, it } from 'vitest';
import { buildWorld } from '../../world';
import { FOOTPRINT, LIDAR } from '../../world/safetyFields';
import { beamAngle, lidarObstacles, scan, type LidarObstacles } from './browserLidar';

const none = new Float64Array(0);
const empty: LidarObstacles = { boxes: new Float64Array(0), discs: new Float64Array(0) };
/** The beam closest to straight ahead (270 samples: two beams straddle 0). */
const centre = Array.from({ length: LIDAR.samples }, (_, i) => i).reduce((b, i) =>
  Math.abs(beamAngle(i)) < Math.abs(beamAngle(b)) ? i : b,
);

describe('browser lidar', () => {
  it('uses the shared lidar numbers: one range per sample', () => {
    const r = scan(empty, none, FOOTPRINT, { x: 0, z: 0, yaw: 0 });
    expect(r).toHaveLength(LIDAR.samples);
    expect(beamAngle(0)).toBeCloseTo(-LIDAR.fovRad / 2);
    expect(beamAngle(LIDAR.samples - 1)).toBeCloseTo(LIDAR.fovRad / 2);
  });

  it('returns rangeMax when nothing is hit', () => {
    const r = scan(empty, none, FOOTPRINT, { x: 5, z: 5, yaw: 1 });
    expect(Math.min(...r)).toBe(LIDAR.rangeMax);
  });

  it('measures a box face 2.5 m ahead of the lidar on the centre beam', () => {
    // robot at the origin facing east; the lidar sits LIDAR.mount[0] ahead of base_link
    const face = LIDAR.mount[0] + 2.5;
    const box: LidarObstacles = {
      boxes: new Float64Array([face, -2, face + 1, 2]),
      discs: new Float64Array(0),
    };
    const r = scan(box, none, FOOTPRINT, { x: 0, z: 0, yaw: 0 });
    expect(r[centre]).toBeCloseTo(2.5, 2);
    expect(Math.abs((r[centre] ?? 0) - 2.5)).toBeLessThanOrEqual(0.01);
  });

  it('turns with the robot: facing north, a box to the north is ahead', () => {
    const box: LidarObstacles = {
      boxes: new Float64Array([-2, -4.28, 2, -3.28]),
      discs: new Float64Array(0),
    };
    const r = scan(box, none, FOOTPRINT, { x: 0, z: 0, yaw: Math.PI / 2 });
    expect(r[centre]).toBeCloseTo(3, 2);
  });

  it('sees people as discs and other robots by their footprint', () => {
    const disc: LidarObstacles = {
      boxes: new Float64Array(0),
      discs: new Float64Array([LIDAR.mount[0] + 3.25, 0, 0.25]),
    };
    expect(scan(disc, none, FOOTPRINT, { x: 0, z: 0, yaw: 0 })[centre]).toBeCloseTo(3, 2);
    // another robot 4 m ahead, turned sideways: its long side faces us at 4 - width/2
    const other = new Float64Array([4, 0, Math.PI / 2]);
    const r = scan(empty, other, FOOTPRINT, { x: 0, z: 0, yaw: 0 });
    expect(r[centre]).toBeCloseTo(4 - FOOTPRINT.width / 2 - LIDAR.mount[0], 2);
  });

  it('sees the fulfilment racking from the main aisle', () => {
    const w = buildWorld('fulfilment', 1);
    const obs = lidarObstacles(w);
    expect(obs.boxes.length / 4).toBeGreaterThan(40);
    // robot 6 starts at (10, 34) in the main aisle, facing east; north of it is racking
    const r = scan(obs, none, FOOTPRINT, { x: 10.5, z: 34.5, yaw: Math.PI / 2 });
    expect(Math.min(...r)).toBeLessThan(LIDAR.rangeMax);
  });
});
