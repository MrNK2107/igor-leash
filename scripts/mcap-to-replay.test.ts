import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as schemas from '../apps/igor/src/web/ros/frames';
import { replaySchema } from '../apps/igor/src/web/replay/replaySchema';
import { applyEvents, buildWorld, scenarioById, worldHash } from '../apps/igor/src/world';
import { encodeCdrString } from './lib/cdr-string.mjs';
import {
  buildReplay,
  fileReadable,
  MAX_REPLAY_BYTES,
  readBag,
  readWorldJson,
  thinFrames,
} from './mcap-to-replay.mjs';

const TINY = 'scripts/fixtures/tiny.mcap';
const WORLD = 'ros/igor_gazebo/worlds/fulfilment.world.json';

interface Bag {
  frames: string[];
  events: string[];
  hashes: string[];
  firstLogNs: bigint | null;
  undecodable: number;
}

async function tinyBag(): Promise<Bag> {
  const h = await fileReadable(TINY);
  try {
    return (await readBag(h.readable)) as Bag;
  } finally {
    await h.close();
  }
}

const row = (id: string, x: number) => [id, x, -2500, 0, 0, 0, 0, 0, 'off', '', 50, 'idle'];

describe('mcap-to-replay on the recorded fixture', () => {
  it('the fixture is a small recording of the real relay', () => {
    expect(existsSync(TINY)).toBe(true);
    expect(statSync(TINY).size).toBeLessThanOrEqual(50 * 1024);
  });

  it('reads only the String channels and decodes every message', async () => {
    const bag = await tinyBag();
    // run 48 owns and re-records the fixture, so the counts are read, not pinned
    expect(bag.frames.length).toBeGreaterThanOrEqual(10);
    expect(bag.frames.length).toBeLessThanOrEqual(400);
    expect(bag.undecodable).toBe(0);
    expect(bag.firstLogNs).not.toBeNull();
    expect(JSON.parse(bag.frames[0] ?? '{}')).toHaveProperty('r');
  });

  it('builds a replay that passes the browser schema, keeping every frame and every 2nd scan', async () => {
    const bag = await tinyBag();
    const { replay, json, report } = buildReplay({
      bags: [bag],
      world: readWorldJson(WORLD),
      schemas,
      files: ['tiny.mcap'],
    });
    const parsed = replaySchema.parse(JSON.parse(json));
    expect(parsed.frames.length).toBe(
      bag.frames.length - report.duplicateFrames - report.spawnFrames,
    );
    expect(parsed.events.length + report.otherEvents).toBe(bag.events.length);
    expect(parsed.frames.every((f) => f.r.length === 6)).toBe(true);
    expect(json.length).toBeLessThanOrEqual(MAX_REPLAY_BYTES);
    expect(report.badFrames).toBe(0);
    const scans = parsed.frames.filter((f) => f.s !== undefined).length;
    expect(scans).toBe(Math.ceil(report.scanFrames / 2));
    expect([parsed.source.frameEvery, parsed.source.scanEvery]).toEqual([1, 2]);
    expect(replay.recordedAt.startsWith('2026-12-0')).toBe(true);
    expect(parsed.hashSource).toBe('world.json');
  });

  it('the exported world.json hash is the browser World hash, so the refusal check is meaningful', () => {
    const w = readWorldJson(WORLD);
    const scenario = scenarioById('fulfilment', w.scenario);
    expect(scenario).toBeDefined();
    if (scenario === undefined) return;
    expect(worldHash(applyEvents(buildWorld('fulfilment', w.seed), scenario))).toBe(w.worldHash);
  });

  it('the committed site replay is the converter output for a real bag', () => {
    const json = readFileSync('apps/igor/public/replay/fulfilment-night-pick.replay.json', 'utf8');
    expect(json.length).toBeLessThanOrEqual(MAX_REPLAY_BYTES);
    const r = replaySchema.parse(JSON.parse(json));
    expect(r.map).toBe('fulfilment');
    expect(r.worldHash).toBe(readWorldJson(WORLD).worldHash);
    const mcap = statSync('apps/igor/public/replay/fulfilment-night-pick.mcap').size;
    expect(mcap).toBeLessThanOrEqual(20 * 1024 * 1024);
  });
});

describe('buildReplay', () => {
  const world = {
    worldHash: '0123456789abcdef',
    map: 'fulfilment',
    scenario: 'night-pick',
    seed: 1,
  };
  const bag = (frames: unknown[], events: unknown[] = [], hashes: string[] = []): Bag => ({
    frames: frames.map((f) => (typeof f === 'string' ? f : JSON.stringify(f))),
    events: events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))),
    hashes,
    firstLogNs: 1_796_328_038_472_455_685n,
    undecodable: 0,
  });

  it('prefers a recorded world hash and skips malformed frames and events', () => {
    const { replay, report } = buildReplay({
      bags: [
        bag(
          [
            { t: 100, r: [row('robot-1', 500)] },
            'not json',
            { t: 200, r: [['robot-x']] },
            { t: 300, r: [] },
          ],
          [
            { t: 150, kind: 'estop', engaged: true, reason: 'test', source: 'bridge' },
            { t: 160, kind: 'lifecycle', nodes: {} },
            { t: 170, kind: 'verdict' },
          ],
          ['fedcba9876543210'],
        ),
      ],
      world,
      schemas,
      files: ['a.mcap'],
    });
    expect(replay.worldHash).toBe('fedcba9876543210');
    expect(replay.hashSource).toBe('topic');
    expect(replay.frames.map((f) => f.t)).toEqual([100, 300]);
    expect(report).toMatchObject({ badFrames: 2, badEvents: 1, otherEvents: 1 });
    expect(replay.events).toHaveLength(1);
  });

  it('joins two launches in order, the second starting 1 s after the first ends', () => {
    const { replay } = buildReplay({
      bags: [
        bag([
          { t: 1000, r: [] },
          { t: 2000, r: [] },
        ]),
        bag(
          [
            { t: 50, r: [] },
            { t: 150, r: [] },
          ],
          [{ t: 100, kind: 'violation', rule: 'monitor.teleop', message: 'm' }],
        ),
      ],
      world,
      schemas,
      files: ['a.mcap', 'b.mcap'],
    });
    expect(replay.frames.map((f) => f.t)).toEqual([1000, 2000, 3000, 3100]);
    expect(replay.events[0]?.t).toBe(3050);
    expect(replay.startMs).toBe(1000);
    expect(replay.endMs).toBe(3100);
  });

  it('thins scans first, then frames, until the file fits, always keeping the last frame', () => {
    const scan = Array.from({ length: 90 }, (_, i) => 100 + i);
    const frames = Array.from({ length: 200 }, (_, i) => ({
      t: i * 100,
      r: [row('robot-1', i * 10)],
      ...(i % 2 === 1 ? { s: { 'robot-1': scan, 'robot-2': scan } } : {}),
    }));
    const full = buildReplay({ bags: [bag(frames)], world, schemas, files: ['a.mcap'] });
    expect(full.replay.frames).toHaveLength(200);
    expect([full.replay.source.frameEvery, full.replay.source.scanEvery]).toEqual([1, 2]);
    const small = buildReplay({
      bags: [bag(frames)],
      world,
      schemas,
      files: ['a.mcap'],
      maxBytes: Math.floor(full.json.length / 3),
    });
    expect(small.json.length).toBeLessThanOrEqual(full.json.length / 3);
    expect(small.replay.source.frameEvery).toBeGreaterThan(1);
    expect(small.replay.endMs).toBe(19900);
    // a dropped neighbour's scan is carried by the kept frame, so the lidar does not vanish
    expect(small.replay.frames.some((f) => f.s !== undefined)).toBe(true);
    expect(replaySchema.safeParse(small.replay).success).toBe(true);
  });

  it('thinFrames keeps every n-th frame and the last one', () => {
    const fs = [0, 1, 2, 3, 4].map((i) => ({
      t: i,
      r: [] as unknown[],
      ...(i === 1 ? { s: { 'robot-1': [5] } } : {}),
    }));
    const out = thinFrames(fs, 2, 1) as { t: number; s?: unknown }[];
    expect(out.map((f) => f.t)).toEqual([0, 2, 4]);
    expect(out[0]?.s).toEqual({ 'robot-1': [5] });
  });
  it('refuses a recording without frames', () => {
    expect(() => buildReplay({ bags: [bag([])], world, schemas, files: ['a.mcap'] })).toThrow(
      /no valid/,
    );
  });

  it('decodes CDR frames end to end through the shared encoder', () => {
    const text = JSON.stringify({ t: 1, r: [row('robot-2', 1500)] });
    expect(new TextDecoder().decode(encodeCdrString(text).subarray(8, 8 + text.length))).toBe(text);
  });
});
