/* global console */
// Gazebo recording -> browser replay (igor-amr design 10, task 23).
//
//   node scripts/mcap-to-replay.mjs <bag.mcap | bag dir>... [--out <replay.json>] [--mcap <copy.mcap>]
//   npm run replay:build      (= --latest: the bags of the last `npm run ros:demo`)
//
// Reads only the std_msgs/String channels /igor/ui/frame and /igor/ui/events (plus
// /igor/ui/world_hash if it was recorded) with @mcap/core's indexed reader, decodes each message
// with the small CDR string decoder, validates every frame and event with the browser's own zod
// schemas (apps/igor/src/web/ros/frames.ts) and writes
// { v: 1, map, scenario, seed, worldHash, hashSource, recordedAt, source, startMs, endMs, frames, events }.
// Every frame (10 Hz) is kept and scans are thinned until the file fits in 1.5 MB; a run too long
// for that keeps every 2nd frame (5 Hz, the player interpolates) before the lidar gets sparser. Several bags
// (the two launches of one demo run) are joined in order, each later one shifted to start 1 s
// after the previous one ends. With --mcap, the first bag is copied for "Open in Foxglove".
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McapIndexedReader } from '@mcap/core';
import { decodeCdrString } from './lib/cdr-string.mjs';

export const TOPICS = {
  frame: '/igor/ui/frame',
  events: '/igor/ui/events',
  worldHash: '/igor/ui/world_hash',
  zones: '/igor/ui/dynamic_zones',
};
export const MAX_REPLAY_BYTES = 1_500_000;
export const MAX_MCAP_BYTES = 20 * 1024 * 1024;
const GAP_MS = 1000;
const OUT_JSON = 'apps/igor/public/replay/fulfilment-night-pick.replay.json';
const OUT_MCAP = 'apps/igor/public/replay/fulfilment-night-pick.mcap';
const DISTRO = 'Ubuntu-24.04';

/** An @mcap/core readable over a Node file handle (only the byte ranges the index asks for). */
export async function fileReadable(path) {
  const fh = await open(path, 'r');
  const size = (await fh.stat()).size;
  return {
    readable: {
      size: async () => BigInt(size),
      read: async (offset, length) => {
        const n = Number(length);
        const buf = new Uint8Array(n);
        const { bytesRead } = await fh.read(buf, 0, n, Number(offset));
        if (bytesRead !== n) throw new Error(`short read at ${offset} in ${path}`);
        return buf;
      },
    },
    close: () => fh.close(),
  };
}

/** The String channels of one bag, decoded, in log-time order. */
export async function readBag(readable) {
  const reader = await McapIndexedReader.Initialize({ readable });
  const byTopic = new Map();
  for (const ch of reader.channelsById.values()) {
    if (!Object.values(TOPICS).includes(ch.topic)) continue;
    const schema = reader.schemasById.get(ch.schemaId);
    if (ch.messageEncoding !== 'cdr' || schema?.name !== 'std_msgs/msg/String') {
      throw new Error(
        `${ch.topic} is ${schema?.name ?? '?'} (${ch.messageEncoding}), expected std_msgs/msg/String in CDR`,
      );
    }
    byTopic.set(ch.id, ch.topic);
  }
  const out = { frames: [], events: [], hashes: [], zones: [], firstLogNs: null, undecodable: 0 };
  if (byTopic.size === 0) return out;
  for await (const m of reader.readMessages({ topics: [...new Set(byTopic.values())] })) {
    const topic = byTopic.get(m.channelId);
    if (out.firstLogNs === null || m.logTime < out.firstLogNs) out.firstLogNs = m.logTime;
    let text;
    try {
      text = decodeCdrString(m.data);
    } catch {
      out.undecodable++;
      continue;
    }
    if (topic === TOPICS.frame) out.frames.push(text);
    else if (topic === TOPICS.events) out.events.push(text);
    else if (topic === TOPICS.zones) out.zones.push(text);
    else out.hashes.push(text);
  }
  return out;
}

const parseJson = (text) => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
};

/**
 * Pure core: decoded bags + the world they ran on -> replay object.
 * `schemas` are the browser's zod schemas: { frameSchema, uiEventSchema, otherEventSchema }.
 */
export function buildReplay({ bags, world, schemas, files, maxBytes = MAX_REPLAY_BYTES }) {
  const frames = [];
  const events = [];
  const zones = [];
  const report = {
    badFrames: 0,
    badEvents: 0,
    badZones: 0,
    otherEvents: 0,
    duplicateFrames: 0,
    spawnFrames: 0,
    undecodable: 0,
  };
  let offset = 0;
  let hash = null;
  let firstLogNs = null;
  for (const bag of bags) {
    report.undecodable += bag.undecodable;
    if (bag.firstLogNs !== null && (firstLogNs === null || bag.firstLogNs < firstLogNs))
      firstLogNs = bag.firstLogNs;
    for (const h of bag.hashes) if (/^[0-9a-f]{16}$/.test(h.trim())) hash = h.trim();
    const mine = [];
    for (const text of bag.frames) {
      const j = parseJson(text);
      const f = j.ok ? schemas.frameSchema.safeParse(j.value) : { success: false };
      if (!f.success) {
        report.badFrames++;
        continue;
      }
      mine.push(f.data);
    }
    mine.sort((a, b) => a.t - b.t);
    // the robots spawn one by one after Gazebo starts: begin each launch when all are there
    const fleet = Math.max(0, ...mine.map((f) => f.r.length));
    const firstFull = mine.findIndex((f) => f.r.length === fleet);
    report.spawnFrames += Math.max(0, firstFull);
    if (firstFull > 0) mine.splice(0, firstFull);
    const shift = frames.length === 0 || mine.length === 0 ? 0 : offset + GAP_MS - mine[0].t;
    for (const f of mine) {
      const t = f.t + shift;
      const last = frames[frames.length - 1];
      if (last !== undefined && t <= last.t) {
        // two frames at one sim time: keep the later one
        if (t === last.t) {
          frames[frames.length - 1] = { ...f, t };
          report.duplicateFrames++;
        }
        continue;
      }
      frames.push({ ...f, t });
    }
    // Person zones (igor-amr 14.1): one snapshot per change of ids, cells or floor point.
    for (const text of bag.zones ?? []) {
      const j = parseJson(text);
      const z = j.ok ? schemas.dynamicZonesSchema.safeParse(j.value) : { success: false };
      if (!z.success) {
        report.badZones++;
        continue;
      }
      const snap = { ...z.data, t: z.data.t + shift };
      const prev = zones[zones.length - 1];
      const same = (a, b) =>
        JSON.stringify(a.zones.map((q) => [q.id, q.cells, q.x, q.y])) ===
        JSON.stringify(b.zones.map((q) => [q.id, q.cells, q.x, q.y]));
      if (prev !== undefined && (snap.t < prev.t || same(prev, snap))) continue;
      zones.push(snap);
    }
    for (const text of bag.events) {
      const j = parseJson(text);
      if (!j.ok) {
        report.badEvents++;
        continue;
      }
      const e = schemas.uiEventSchema.safeParse(j.value);
      if (e.success) {
        events.push({ ...e.data, t: e.data.t + shift });
      } else if (schemas.otherEventSchema.safeParse(j.value).success) {
        report.otherEvents++;
      } else {
        report.badEvents++;
      }
    }
    if (frames.length > 0) offset = frames[frames.length - 1].t;
  }
  if (frames.length === 0) throw new Error('no valid /igor/ui/frame messages in the recording');
  events.sort((a, b) => a.t - b.t);
  const hashSource = hash === null ? 'world.json' : 'topic';
  const worldHash = hash ?? world.worldHash;
  const recordedAt = new Date(Number((firstLogNs ?? 0n) / 1_000_000n)).toISOString();

  const scanFrames = frames.filter((f) => f.s !== undefined).length;
  // Fit in maxBytes: first thin the scans (1 in 2, then 1 in 4: 2.5 Hz, then 1.25 Hz lidar);
  // a run too long for that keeps every 2nd (then 4th) frame instead, so the robots stay
  // smooth (the player interpolates) and the lidar stays readable. Only then thin scans further.
  const plans = [
    [1, 2],
    [1, 4],
    [2, 2],
    [2, 4],
    [4, 2],
    [4, 4],
    [4, 8],
    [4, 16],
    [4, 32],
  ];
  for (const [frameEvery, scanEvery] of plans) {
    const thinned = thinFrames(frames, frameEvery, scanEvery);
    const replay = {
      v: 1,
      map: world.map,
      scenario: world.scenario,
      seed: world.seed,
      worldHash,
      hashSource,
      recordedAt,
      source: { files, frames: thinned.length, events: events.length, frameEvery, scanEvery },
      startMs: thinned[0].t,
      endMs: thinned[thinned.length - 1].t,
      frames: thinned,
      events,
      ...(zones.length > 0 ? { zones: zones.filter((z) => z.t >= thinned[0].t) } : {}),
    };
    const json = JSON.stringify(replay);
    if (json.length <= maxBytes) return { replay, json, report: { ...report, scanFrames } };
    if (scanFrames === 0 && frameEvery === 4) break;
  }
  throw new Error(`replay does not fit in ${maxBytes} bytes even with 1 in 4 frames`);
}

/**
 * Keeps every `frameEvery`-th frame (always the last one), carrying a scan from a dropped
 * neighbour in its group, then keeps every `scanEvery`-th scan of what is left.
 */
export function thinFrames(frames, frameEvery, scanEvery) {
  const kept = [];
  for (let i = 0; i < frames.length; i += frameEvery) {
    const group = frames.slice(i, i + frameEvery);
    const first = group[0];
    const s = group.find((f) => f.s !== undefined)?.s;
    const { s: _own, ...rest } = first;
    void _own;
    kept.push(s === undefined ? rest : { ...rest, s });
  }
  const last = frames[frames.length - 1];
  if (kept[kept.length - 1].t !== last.t) kept.push(last);
  let k = 0;
  return kept.map((f) => {
    if (f.s === undefined) return f;
    if (k++ % scanEvery === 0) return f;
    const { s: _drop, ...rest } = f;
    void _drop;
    return rest;
  });
}
/** All *.mcap files of a bag path (a file or a rosbag2 directory), in name order. */
export function mcapFiles(path) {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path)
    .filter((n) => n.endsWith('.mcap'))
    .sort()
    .map((n) => join(path, n));
}

/** The world the run used: the exporter's world.json (what the gate loaded and hashed). */
export function readWorldJson(path) {
  const j = JSON.parse(readFileSync(path, 'utf8'));
  for (const k of ['worldHash', 'map', 'scenario', 'seed']) {
    if (j[k] === undefined) throw new Error(`${path} has no ${k}`);
  }
  return { worldHash: j.worldHash, map: j.map, scenario: j.scenario, seed: j.seed };
}

function wsl(cmd) {
  return execFileSync('wsl', ['-d', DISTRO, '--', 'bash', '-c', cmd], { encoding: 'utf8' }).trim();
}

/**
 * The bags of the last `npm run ros:demo`: the paths named in docs/ros-demo-run.md (part a, then
 * part b), else the newest bag directory. On Windows they are read through \\wsl.localhost.
 */
export function latestBags(root) {
  const win = process.platform === 'win32';
  const home = win ? wsl('echo $HOME') : (process.env.HOME ?? '');
  const toLocal = (p) => {
    const abs = p.replace(/^\$HOME|^~/, home);
    return win ? `\\\\wsl.localhost\\${DISTRO}${abs.replaceAll('/', '\\')}` : abs;
  };
  const doc = join(root, 'docs/ros-demo-run.md');
  let result = 'unknown';
  if (existsSync(doc)) {
    const text = readFileSync(doc, 'utf8');
    result = /Result: \*\*([^*]+)\*\*/.exec(text)?.[1] ?? 'unknown';
    const named = [...text.matchAll(/part ([a-z]) bag `([^`]+)`/g)]
      .sort((x, y) => x[1].localeCompare(y[1]))
      .map((m) => toLocal(m[2]));
    const present = named.filter((p) => existsSync(p));
    if (present.length > 0) return { bags: present, from: 'docs/ros-demo-run.md', result };
  }
  const listing = win ? wsl('ls -t $HOME/.cache/igor/bags | head -1') : '';
  const newest = win ? listing : readdirSync(join(home, '.cache/igor/bags')).sort().pop();
  if (!newest) throw new Error('no bags under ~/.cache/igor/bags');
  return { bags: [toLocal(`$HOME/.cache/igor/bags/${newest}`)], from: 'newest bag', result };
}

async function main(argv) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const flag = (name) => {
    const i = argv.indexOf(name);
    return i < 0 ? undefined : argv[i + 1];
  };
  const out = resolve(root, flag('--out') ?? OUT_JSON);
  const mcapOut = argv.includes('--no-mcap')
    ? undefined
    : resolve(root, flag('--mcap') ?? OUT_MCAP);
  const worldPath = resolve(
    root,
    flag('--world') ?? 'ros/igor_gazebo/worlds/fulfilment.world.json',
  );
  const valued = new Set(['--out', '--mcap', '--world']);
  let inputs = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1] ?? ''));
  if (argv.includes('--latest')) {
    const found = latestBags(root);
    console.log(`bags from ${found.from} (last ros:demo result: ${found.result}):`);
    for (const b of found.bags) console.log(`  ${b}`);
    if (found.result === 'unknown' || /fail/i.test(found.result)) {
      console.log('warning: the last ros:demo run did not pass; the replay shows it as recorded.');
    }
    inputs = found.bags;
  }
  if (inputs.length === 0) {
    console.error(
      'usage: node scripts/mcap-to-replay.mjs <bag.mcap | bag dir>... [--out f] [--mcap f] | --latest',
    );
    process.exit(2);
  }
  const files = inputs.flatMap(mcapFiles);
  const bags = [];
  for (const f of files) {
    const h = await fileReadable(f);
    try {
      bags.push(await readBag(h.readable));
    } finally {
      await h.close();
    }
  }
  const { createTsLoader } = await import('./lib/load-ts.mjs');
  const loader = await createTsLoader();
  try {
    const schemas = await loader.load(resolve(root, 'apps/igor/src/web/ros/frames.ts'));
    const { replaySchema } = await loader.load(
      resolve(root, 'apps/igor/src/web/replay/replaySchema.ts'),
    );
    const { replay, json, report } = buildReplay({
      bags,
      world: readWorldJson(worldPath),
      schemas,
      files: files.map((f) => basename(f)),
    });
    const check = replaySchema.safeParse(replay);
    if (!check.success) throw new Error(`replay fails its own schema: ${check.error.message}`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, json);
    console.log(
      `wrote ${out}: ${json.length} bytes, ${replay.frames.length} frames, ${replay.events.length} events, ` +
        `${((replay.endMs - replay.startMs) / 1000).toFixed(1)} s sim, frames 1 in ${replay.source.frameEvery}, scans 1 in ${replay.source.scanEvery} ` +
        `(${report.scanFrames} recorded), world ${replay.worldHash} from ${replay.hashSource}, recorded ${replay.recordedAt}`,
    );
    const skipped = Object.entries(report).filter(([k, v]) => k !== 'scanFrames' && v > 0);
    if (skipped.length > 0)
      console.log(`skipped: ${skipped.map(([k, v]) => `${k} ${v}`).join(', ')}`);
    if (mcapOut !== undefined) {
      const first = files[0];
      const size = statSync(first).size;
      if (size > MAX_MCAP_BYTES) {
        console.log(`not copying ${first}: ${size} bytes is over ${MAX_MCAP_BYTES}`);
      } else {
        copyFileSync(first, mcapOut);
        console.log(`copied ${basename(first)} to ${mcapOut} (${size} bytes) for Foxglove`);
      }
    }
  } finally {
    await loader.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`mcap-to-replay: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
}
