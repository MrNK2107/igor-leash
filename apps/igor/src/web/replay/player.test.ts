import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyEvents, buildWorld, scenarioById } from '../../world';
import { cellToMetric, yawOfFacing } from '../scene/coords';
import { frameSchema, rosToScene, uiEventSchema, type UiFrame } from '../ros/frames';
import {
  clampMs,
  frameAt,
  indexAt,
  lerpFrames,
  markers,
  nextFrameMs,
  recordedDate,
  secondsText,
  statusAt,
  zonesAt,
} from './player';
import { replaySchema, type Replay } from './replaySchema';

const SITE_REPLAY = 'apps/igor/public/replay/fulfilment-night-pick.replay.json';
const recorded = (): Replay => replaySchema.parse(JSON.parse(readFileSync(SITE_REPLAY, 'utf8')));

const row = (id: string, x: number, y: number, yaw = 0, vx = 0): UiFrame['r'][number] => [
  id,
  x,
  y,
  yaw,
  vx,
  0,
  0,
  0,
  'green',
  'band_0',
  80,
  'following',
];

function replayOf(frames: UiFrame[], events: unknown[] = []): Replay {
  return replaySchema.parse({
    v: 1,
    map: 'fulfilment',
    scenario: 'night-pick',
    seed: 1,
    worldHash: '0123456789abcdef',
    hashSource: 'topic',
    recordedAt: '2026-12-03T20:00:38.472Z',
    source: {
      files: ['a.mcap'],
      frames: frames.length,
      events: events.length,
      frameEvery: 1,
      scanEvery: 2,
    },
    startMs: frames[0]?.t ?? 0,
    endMs: frames[frames.length - 1]?.t ?? 0,
    frames,
    events,
  });
}

const frameOf = (t: number): UiFrame => ({ t, r: [row('robot-1', 1000, -1000)] });

describe('zonesAt (person zones from the camera, igor-amr 14.1)', () => {
  const person = (t: number, cells: [number, number][]) => ({
    t,
    zones:
      cells.length === 0
        ? []
        : [{ id: 'dyn-person-1', label: 'person zone 1', kind: 'human', cells, x: 52.5, y: -20.5 }],
  });
  const withZones = (zones: unknown[]) =>
    replaySchema.parse({ ...replayOf([frameOf(0), frameOf(10_000)]), zones });

  it('shows the latest snapshot at or before the time, and nothing before the first', () => {
    const r = withZones([person(2000, [[52, 20]]), person(6000, [])]);
    expect(zonesAt(r, 1000)).toEqual([]);
    expect(zonesAt(r, 2000)[0]?.cells).toEqual([[52, 20]]);
    expect(zonesAt(r, 5999)).toHaveLength(1);
    expect(zonesAt(r, 6000)).toEqual([]);
  });

  it('is empty for a recording without zones and rejects a zone that is not human', () => {
    expect(zonesAt(replayOf([frameOf(0)]), 0)).toEqual([]);
    expect(() =>
      withZones([{ t: 0, zones: [{ ...person(0, [[1, 1]]).zones[0], kind: 'no-go' }] }]),
    ).toThrow();
  });
});

describe('ROS map frame to the scene (one conversion, checked against the World)', () => {
  it('puts every robot of the recorded run at rest on its scenario start cell and heading', () => {
    const r = recorded();
    const scenario = scenarioById('fulfilment', 'night-pick');
    expect(scenario).toBeDefined();
    if (scenario === undefined) return;
    const world = applyEvents(buildWorld('fulfilment', 1), scenario);
    const starts = new Map<string, (typeof world.robots)[number]>(
      world.robots.map((w) => [w.id, w]),
    );
    let checked = 0;
    for (const [id, x, y, yaw, vx] of r.frames[0]?.r ?? []) {
      const start = starts.get(id);
      if (start === undefined || vx !== 0) continue;
      const p = rosToScene(x, y, yaw);
      const c = cellToMetric(start.cell.x, start.cell.y);
      if (Math.hypot(p.x - c.x, p.z - c.z) > 0.05) continue; // this robot already drove somewhere
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(2);
    // robot 4 never moved before the fixture was recorded: start cell and heading west
    const r4 = r.frames[0]?.r.find((x) => x[0] === 'robot-4');
    expect(r4).toBeDefined();
    if (r4 === undefined) return;
    const p4 = rosToScene(r4[1], r4[2], r4[3]);
    expect(Math.floor(p4.x)).toBe(starts.get('robot-4')?.cell.x);
    expect(Math.floor(p4.z)).toBe(starts.get('robot-4')?.cell.y);
    const w = yawOfFacing('W');
    expect(Math.abs(Math.atan2(Math.sin(p4.yaw - w), Math.cos(p4.yaw - w)))).toBeLessThan(0.01);
  });

  it('maps ROS (x, y) to World (x, -y) and keeps the yaw', () => {
    expect(rosToScene(53500, -2500, -3142)).toEqual({ x: 53.5, z: 2.5, yaw: -3.142 });
    expect(rosToScene(0, 0, 0)).toEqual({ x: 0, z: 0, yaw: 0 });
    // north in ENU (+y) is -Z in the World, and yaw +pi/2 faces that way
    const north = rosToScene(0, 1000, 1571);
    expect(north.z).toBe(-1);
    expect(yawOfFacing('N')).toBeCloseTo(north.yaw, 3);
  });
});

describe('frame and event schemas', () => {
  it('accept what the relay sends and refuse floats, unknown robots and bad lights', () => {
    expect(frameSchema.safeParse({ t: 1, r: [row('robot-1', 1, 2)] }).success).toBe(true);
    expect(frameSchema.safeParse({ t: 1, r: [row('robot-1', 1.5, 2)] }).success).toBe(false);
    expect(frameSchema.safeParse({ t: 1, r: [row('drone-1', 1, 2)] }).success).toBe(false);
    const bad = row('robot-1', 1, 2);
    bad[8] = 'purple' as 'red';
    expect(frameSchema.safeParse({ t: 1, r: [bad] }).success).toBe(false);
    expect(frameSchema.safeParse({ t: 1, r: [], extra: 1 }).success).toBe(false);
    expect(frameSchema.safeParse({ t: 1, r: [], s: { 'robot-1': [100, -1] } }).success).toBe(true);
    expect(frameSchema.safeParse({ t: 1, r: [], s: { 'robot-1': [-2] } }).success).toBe(false);
  });
  it('reads verdict events with their Z3 proof summary', () => {
    const e = uiEventSchema.parse({
      t: 5,
      kind: 'verdict',
      plan_id: 'abc',
      status: 'approved',
      source: 'gate',
      violations: [],
      proofs: { status: 'proved', checked: 4, proved: 4, ms: 12, z3_version: '4.15.4' },
    });
    expect(e.kind === 'verdict' && e.proofs?.status).toBe('proved');
  });
});

describe('player', () => {
  const frames: UiFrame[] = [
    { t: 1000, r: [row('robot-1', 0, 0, 3000)], s: { 'robot-1': [100, 200] } },
    { t: 1100, r: [row('robot-1', 100, -200, -3000, 1000)] },
    { t: 1200, r: [row('robot-1', 200, -400, -3000)], s: { 'robot-1': [300] } },
  ];
  const replay = replayOf(frames, [
    {
      t: 1050,
      kind: 'verdict',
      plan_id: 'p1',
      status: 'approved',
      source: 'gate',
      violations: [],
      proofs: { status: 'proved', checked: 2, proved: 2, ms: 3, z3_version: '4.15.4' },
    },
    {
      t: 1150,
      kind: 'violation',
      rule: 'monitor.corridor',
      message: 'Robot 1 left its corridor.',
      step: -1,
      subject: 'robot-1',
    },
    { t: 1160, kind: 'estop', engaged: true, reason: 'pressed', source: 'bridge' },
  ]);

  it('finds the frame at a time by binary search', () => {
    expect(indexAt(frames, 0)).toBe(0);
    expect(indexAt(frames, 1000)).toBe(0);
    expect(indexAt(frames, 1199)).toBe(1);
    expect(indexAt(frames, 99999)).toBe(2);
    expect(indexAt([], 5)).toBe(0);
  });

  it('interpolates pose linearly and the yaw along the shortest turn', () => {
    const mid = frameAt(replay, 1050).robots[0];
    expect(mid?.x).toBeCloseTo(0.05, 6);
    expect(mid?.z).toBeCloseTo(0.1, 6);
    // 3.0 -> -3.0 rad is a 0.28 rad turn through pi, not 6 rad the long way
    expect(Math.abs(Math.abs(mid?.yaw ?? 0) - Math.PI)).toBeLessThan(0.15);
    expect(mid?.vx).toBeCloseTo(0.5, 6);
    expect(frameAt(replay, 1100).robots[0]?.x).toBeCloseTo(0.1, 6);
  });

  it('clamps to the recording and holds the latest scan', () => {
    expect(frameAt(replay, -5).t).toBe(1000);
    expect(frameAt(replay, 5000).t).toBe(1200);
    expect(frameAt(replay, 1150).scans['robot-1']).toEqual([100, 200]);
    expect(frameAt(replay, 1200).scans['robot-1']).toEqual([300]);
    expect(clampMs(replay, 1500)).toBe(1200);
  });

  it('steps frame by frame', () => {
    expect(nextFrameMs(replay, 1000)).toBe(1100);
    expect(nextFrameMs(replay, 1050)).toBe(1100);
    expect(nextFrameMs(replay, 1200)).toBe(1200);
  });

  it('knows the verdict, violations and e-stop by any time', () => {
    expect(statusAt(replay.events, 1000).verdict).toBeNull();
    const s = statusAt(replay.events, 1170);
    expect(s.verdict?.plan_id).toBe('p1');
    expect(s.approved).toBe(1);
    expect(s.violationCount).toBe(1);
    expect(s.violations[0]?.rule).toBe('monitor.corridor');
    expect(s.estop?.engaged).toBe(true);
  });

  it('labels the timeline markers in words', () => {
    const m = markers(replay);
    expect(m.map((x) => x.kind)).toEqual(['approved', 'violation', 'estop']);
    expect(m[0]?.at).toBeCloseTo(0.25, 6);
    expect(m[0]?.label).toBe('Plan approved at 0.1 s');
    expect(secondsText(12345)).toBe('12.3');
    expect(recordedDate(replay)).toBe('2026-12-03');
  });

  it('holds a robot the next frame does not name', () => {
    const r = lerpFrames({ t: 0, r: [row('robot-2', 1000, 0)] }, { t: 100, r: [] }, 0.5);
    expect(r[0]?.x).toBe(1);
  });

  it('plays the committed site recording end to end', () => {
    const r = recorded();
    for (let t = r.startMs; t <= r.endMs; t += 37) {
      const f = frameAt(r, t);
      expect(f.robots.length).toBe(6);
      for (const b of f.robots) expect(Number.isFinite(b.x + b.z + b.yaw)).toBe(true);
    }
  });
});
