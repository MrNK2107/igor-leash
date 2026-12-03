import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scenarioById, buildWorld } from '../../../apps/igor/src/world';
import { toWarehouseState } from '../../../apps/igor/src/domain';
import type { BridgeConfig } from '../src/config';
import { createBridge, type Bridge } from '../src/bridge';
import { TOPICS, TYPES } from '../src/messages';
import type { RosPort } from '../src/ros';
import { Secret } from '../src/secret';

/** The shared signing goldens written by `npm run ros:fixtures` (one copy, read by both sides). */
export interface Golden {
  key: string;
  plan: { canonical: string; planId: string; signature: string };
  heartbeat: {
    fields: { seq: number; session: string; stampMs: number };
    text: string;
    mac: string;
  };
  reset: {
    fields: { reason: string; seq: number; session: string; target: string };
    text: string;
    mac: string;
  };
}

export const golden: Golden = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../ros/igor_gate/test/golden.json', import.meta.url)),
    'utf8',
  ),
) as Golden;

/** Fixed test key (also igor_gate.testing.TEST_KEY); never a real fleet key. */
export const TEST_KEY = golden.key;
export const TEST_SESSION = '9f2c4a1b7e3d5c60';

export interface Published {
  topic: string;
  type: string;
  msg: unknown;
}

/** A fake rosbridge: records every publish and lets the test deliver messages. */
export class FakeRos implements RosPort {
  readonly published: Published[] = [];
  readonly subscriptions = new Map<string, { type: string; handlers: ((m: unknown) => void)[] }>();
  readonly #conn: ((up: boolean) => void)[] = [];
  closed = false;
  /** Called on every publish (lets a test answer like the gate would). */
  onPublish: ((p: Published) => void) | undefined;

  publish(topic: string, type: string, msg: unknown): void {
    const p = { topic, type, msg: JSON.parse(JSON.stringify(msg)) as unknown };
    this.published.push(p);
    this.onPublish?.(p);
  }

  subscribe(topic: string, type: string, onMessage: (msg: unknown) => void): void {
    const s = this.subscriptions.get(topic) ?? { type, handlers: [] };
    s.handlers.push(onMessage);
    this.subscriptions.set(topic, s);
  }

  onConnection(listener: (connected: boolean) => void): void {
    this.#conn.push(listener);
  }

  connect(up = true): void {
    for (const l of this.#conn) l(up);
  }

  emit(topic: string, msg: unknown): void {
    for (const h of this.subscriptions.get(topic)?.handlers ?? []) h(msg);
  }

  close(): void {
    this.closed = true;
  }

  on(topic: string): Published[] {
    return this.published.filter((p) => p.topic === topic);
  }
}

/** Manual timers: `advance(ms)` runs due callbacks in time order. */
export class FakeTimers {
  now = 0;
  #next = 1;
  readonly #tasks = new Map<number, { at: number; every?: number; fn: () => void }>();

  setInterval = (fn: () => void, ms: number): unknown => {
    const id = this.#next++;
    this.#tasks.set(id, { at: this.now + ms, every: ms, fn });
    return id;
  };
  clearInterval = (h: unknown): void => {
    this.#tasks.delete(h as number);
  };
  setTimeout = (fn: () => void, ms: number): unknown => {
    const id = this.#next++;
    this.#tasks.set(id, { at: this.now + ms, fn });
    return id;
  };
  clearTimeout = (h: unknown): void => {
    this.#tasks.delete(h as number);
  };

  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      let due: [number, { at: number; every?: number; fn: () => void }] | undefined;
      for (const entry of this.#tasks) {
        if (entry[1].at <= end && (due === undefined || entry[1].at < due[1].at)) due = entry;
      }
      if (due === undefined) break;
      const [id, task] = due;
      this.now = task.at;
      if (task.every === undefined) this.#tasks.delete(id);
      else task.at += task.every;
      task.fn();
    }
    this.now = end;
  }
}

export function testConfig(key = TEST_KEY): BridgeConfig {
  return {
    key: new Secret(key),
    rosbridgeUrl: 'ws://127.0.0.1:9090',
    port: 8787,
    mapId: 'fulfilment',
    scenarioId: 'night-pick',
    seed: 1,
  };
}

export function initialState() {
  const scenario = scenarioById('fulfilment', 'night-pick');
  if (scenario === undefined) throw new Error('night-pick missing');
  return toWarehouseState(buildWorld('fulfilment', 1), scenario, 1);
}

export const SIM_MS = 120_000;

export function clockMsg(ms: number) {
  return { clock: { sec: Math.floor(ms / 1000), nanosec: (ms % 1000) * 1_000_000 } };
}

export function batteryMsg(fraction: number, ms: number) {
  return {
    header: {
      stamp: { sec: Math.floor(ms / 1000), nanosec: (ms % 1000) * 1_000_000 },
      frame_id: '',
    },
    percentage: fraction,
  };
}

export interface Harness {
  ros: FakeRos;
  timers: FakeTimers;
  bridge: Bridge;
  logs: string[];
  worldHash: string;
}

/**
 * A bridge on a fake rosbridge, made ready the way a live ROS side would: connected, sim clock,
 * the gate's world hash (the bridge's own unless overridden), all three safety nodes active,
 * scenario batteries and odometry at the start cells.
 */
export function harness(
  opts: {
    gateHash?: string;
    battery?: Record<string, number>;
    lifecycle?: Record<string, string>;
    key?: string;
  } = {},
): Harness {
  const ros = new FakeRos();
  const timers = new FakeTimers();
  const logs: string[] = [];
  const config = testConfig(opts.key);
  const bridge = createBridge({
    config,
    port: ros,
    session: TEST_SESSION,
    log: (line) => logs.push(config.key.scrub(line)),
    timers,
  });
  const worldHash = String(bridge.state()['worldHash']);
  ros.connect(true);
  ros.emit(TOPICS.clock, clockMsg(SIM_MS));
  ros.emit(TOPICS.worldHash, { data: opts.gateHash ?? worldHash });
  ros.emit(TOPICS.lifecycle, {
    data: JSON.stringify({
      t: SIM_MS,
      nodes: opts.lifecycle ?? {
        leash_gate: 'active',
        igor_executor: 'active',
        igor_monitor: 'active',
      },
    }),
  });
  ros.emit(TOPICS.executorStatus, {
    data: JSON.stringify({ status: 'idle', plan_id: '', tick: 0 }),
  });
  for (const r of initialState().robots) {
    const fraction = opts.battery?.[r.id] ?? r.battery / 100;
    ros.emit(TOPICS.battery(r.id), batteryMsg(fraction, SIM_MS - 100));
    ros.emit(TOPICS.odom(r.id), {
      pose: { pose: { position: { x: r.cell.x + 0.5, y: -(r.cell.y + 0.5), z: 0 } } },
    });
  }
  return { ros, timers, bridge, logs, worldHash };
}

/** Answer every published plan like a gate would, with `status` (after the publish returns). */
export function gateAnswers(h: Harness, status: 'approved' | 'rejected' = 'approved'): void {
  h.ros.onPublish = (p) => {
    if (p.topic !== TOPICS.planRequest) return;
    const msg = p.msg as { plan_id: string };
    queueMicrotask(() =>
      h.ros.emit(TOPICS.verdict, {
        plan_id: msg.plan_id,
        status,
        source: 'gate',
        violations:
          status === 'approved'
            ? []
            : [{ rule: 'gate.proof', message: 'Z3 said no.', step: 3, subject: 'robot-1' }],
        proofs: { status: 'proved', checked: 42, proved: 42, ms: 12, z3_version: '4.15.4' },
      }),
    );
  };
}

export { TOPICS, TYPES };
