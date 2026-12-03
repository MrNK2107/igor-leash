import { describe, expect, it } from 'vitest';
import type { WarehouseState } from '../domain/types';
import { buildTracks, newPose, sampleTrack, shortestTurn, TURN_FRACTION } from './motion';

/** Frames for one robot visiting the given cells, one per tick. */
function frames(cells: [number, number][]): WarehouseState[] {
  return cells.map(
    ([x, y]) =>
      ({
        width: 10,
        height: 10,
        shelves: [],
        zones: [],
        chargers: [],
        aisles: [],
        packingStation: { x: 0, y: 0 },
        places: [],
        robots: [{ id: 'robot-1', cell: { x, y }, battery: 90, carrying: false }],
      }) as unknown as WarehouseState,
  );
}

const EAST = 0;
const NORTH = Math.PI / 2;
const SOUTH = -Math.PI / 2;

describe('robot heading between ticks', () => {
  it('follows the direction of travel (+X east, +y south)', () => {
    const [t] = buildTracks(
      frames([
        [1, 1],
        [2, 1],
        [2, 0],
        [2, 1],
        [1, 1],
      ]),
      () => EAST,
    );
    expect(t).toBeDefined();
    if (t === undefined) return;
    expect(t.yaws[1]).toBeCloseTo(EAST);
    expect(t.yaws[2]).toBeCloseTo(NORTH);
    expect(t.yaws[3]).toBeCloseTo(SOUTH);
    expect(Math.abs(t.yaws[4] ?? 0)).toBeCloseTo(Math.PI);
    // after the turn phase the pose faces the move and has left the start cell
    const p = sampleTrack(t, 1.65, false, newPose());
    expect(p.yaw).toBeCloseTo(NORTH);
    expect(p.y).toBeLessThan(1);
    expect(p.speed).toBeCloseTo(1);
  });

  it('turns along the shortest arc', () => {
    expect(shortestTurn(Math.PI * 0.9, -Math.PI * 0.9)).toBeCloseTo(Math.PI * 0.2);
    expect(shortestTurn(0, -Math.PI / 2)).toBeCloseTo(-Math.PI / 2);
    // facing west (pi), next move north: a quarter turn clockwise, never three quarters
    const [t] = buildTracks(
      frames([
        [3, 3],
        [3, 2],
      ]),
      () => Math.PI,
    );
    if (t === undefined) throw new Error('no track');
    const mid = sampleTrack(t, TURN_FRACTION / 2, false, newPose());
    expect(mid.yaw).toBeGreaterThan(NORTH);
    expect(mid.yaw).toBeLessThan(Math.PI);
    expect(mid.x).toBe(3);
    expect(mid.y).toBe(3);
    expect(mid.speed).toBe(0);
  });

  it('keeps the heading while waiting', () => {
    const [t] = buildTracks(
      frames([
        [1, 1],
        [1, 2],
        [1, 2],
        [1, 2],
      ]),
      () => EAST,
    );
    if (t === undefined) throw new Error('no track');
    expect(t.yaws[2]).toBeCloseTo(SOUTH);
    expect(t.yaws[3]).toBeCloseTo(SOUTH);
    const p = sampleTrack(t, 2.5, false, newPose());
    expect(p.yaw).toBeCloseTo(SOUTH);
    expect(p.speed).toBe(0);
    expect(p.y).toBe(2);
  });

  it('starts from the initial heading and drives straight when no turn is needed', () => {
    const [t] = buildTracks(
      frames([
        [0, 0],
        [1, 0],
      ]),
      () => EAST,
    );
    if (t === undefined) throw new Error('no track');
    const p = sampleTrack(t, 0.5, false, newPose());
    expect(p.x).toBeCloseTo(0.5);
    expect(p.yaw).toBeCloseTo(EAST);
  });

  it('jumps from tick to tick with reduced motion', () => {
    const [t] = buildTracks(
      frames([
        [1, 1],
        [2, 1],
        [2, 0],
      ]),
      () => NORTH,
    );
    if (t === undefined) throw new Error('no track');
    const p = sampleTrack(t, 1.6, true, newPose());
    expect(p.x).toBe(2);
    expect(p.y).toBe(1);
    expect(p.yaw).toBeCloseTo(EAST);
    expect(sampleTrack(t, 0.99, true, newPose()).x).toBe(1);
  });
});
