import { describe, expect, it } from 'vitest';
import { BUSY_MESSAGE, GATE_TIMEOUT_MS } from '../src/bridge';
import type { PlanMsg } from '../src/messages';
import { hmacHex, planId } from '../src/sign';
import { Secret } from '../src/secret';
import { gateAnswers, harness, SIM_MS, TEST_KEY, TOPICS } from './fakes';

const base = { map: 'fulfilment', scenario: 'night-pick', seed: 1 };
const CLEAR =
  'Clear aisle H with two robots, keep off the racking walkway and the packing crossing';
const S1 = 'Send robot 1 to dock door 3';
const S7 = 'Send robot 5 to staging lane 6';

describe('POST /plan flow (fake rosbridge)', () => {
  it('a Leash rejection returns the violations and publishes nothing to ROS', async () => {
    const h = harness();
    const before = h.ros.published.filter((p) => p.topic !== TOPICS.heartbeat).length;
    const r = await h.bridge.submit({ ...base, phrase: S1 });
    expect(r.status).toBe(200);
    expect(r.body['status']).toBe('rejected');
    expect(r.body['source']).toBe('leash');
    const rules = (r.body['violations'] as { rule: string }[]).map((v) => v.rule);
    expect(rules).toContain('S1');
    expect(r.body['rules']).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9']);
    expect(h.ros.published.filter((p) => p.topic !== TOPICS.heartbeat)).toHaveLength(before);
    expect(h.ros.on(TOPICS.planRequest)).toHaveLength(0);
  });

  it('an approved plan publishes exactly one signed Plan and returns the gate verdict', async () => {
    const h = harness();
    gateAnswers(h, 'approved');
    const r = await h.bridge.submit({ ...base, phrase: CLEAR });
    expect(r.body['status']).toBe('approved');
    expect(r.body['source']).toBe('gate');
    const plans = h.ros.on(TOPICS.planRequest);
    expect(plans).toHaveLength(1);
    const msg = plans[0]?.msg as PlanMsg;
    expect(plans[0]?.type).toBe('igor_interfaces/msg/Plan');
    // The gate's checks, mirrored: signature, plan id, every field equal to the signed body.
    expect(msg.signature).toBe(hmacHex(new Secret(TEST_KEY), msg.canonical));
    expect(msg.plan_id).toBe(planId(msg.canonical));
    expect(r.body['planId']).toBe(msg.plan_id);
    const doc = JSON.parse(msg.canonical) as Record<string, unknown>;
    expect(Object.keys(doc).sort()).toEqual(
      [
        'carrying',
        'issuedAtMs',
        'map',
        'packing',
        'pallets',
        'robots',
        'rules',
        'scenario',
        'seq',
        'session',
        'ticks',
        'v',
        'worldHash',
      ].sort(),
    );
    expect(doc['v']).toBe(2);
    // Body v2: the rules Leash ran (S1-S9, so the gate can refuse a narrower Leash) and the
    // load it verified against (the gate re-checks S9 on it).
    const all = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9'];
    expect(doc['rules']).toEqual(all);
    expect(r.body['rules']).toEqual(all);
    expect(doc['carrying']).toEqual([]);
    expect(Array.isArray(doc['pallets']) && (doc['pallets'] as unknown[]).length).toBeGreaterThan(
      0,
    );
    expect(doc['issuedAtMs']).toBe(SIM_MS);
    expect(msg.issued_at).toBe(SIM_MS / 1000);
    expect(doc['worldHash']).toBe(h.worldHash);
    expect(msg.robots).toEqual(['robot-1', 'robot-2', 'robot-3', 'robot-4', 'robot-5', 'robot-6']);
    expect(msg.steps.length).toBe((doc['ticks'] as unknown[]).length);
    expect(msg.steps.every((s, i) => s.tick === i)).toBe(true);
    expect(msg.canonical).not.toMatch(/\s/);
    // The log carries the body but never the signature or the key.
    expect(h.logs.join('\n')).not.toContain(msg.signature);
    expect(h.logs.join('\n')).not.toContain(TEST_KEY);
  });

  it('refuses to sign when the gate runs another world, naming both hashes', async () => {
    const h = harness({ gateHash: '0123456789abcdef' });
    const r = await h.bridge.submit({ ...base, phrase: CLEAR });
    expect(r.status).toBe(409);
    expect(String(r.body['reason'])).toContain('0123456789abcdef');
    expect(String(r.body['reason'])).toContain(h.worldHash);
    expect(h.ros.on(TOPICS.planRequest)).toHaveLength(0);
  });

  it('refuses while the executor is running and while a plan awaits its verdict', async () => {
    const h = harness();
    h.ros.emit(TOPICS.executorStatus, {
      data: JSON.stringify({ status: 'running', plan_id: 'aaaa', tick: 2 }),
    });
    const r = await h.bridge.submit({ ...base, phrase: CLEAR });
    expect(r.body).toEqual({ status: 'refused', reason: BUSY_MESSAGE });

    const h2 = harness();
    const first = h2.bridge.submit({ ...base, phrase: CLEAR }); // no gate answer yet
    const second = await h2.bridge.submit({ ...base, phrase: CLEAR });
    expect(second.body['reason']).toBe(BUSY_MESSAGE);
    h2.timers.advance(GATE_TIMEOUT_MS + 1);
    const timedOut = await first;
    expect(timedOut.status).toBe(504);
    expect(timedOut.body['reason']).toBe('The gate did not answer within 5 s.');
    expect(h2.ros.on(TOPICS.planRequest)).toHaveLength(1); // never retried
  });

  it('applies an approved plan to the fleet only when the executor reports done', async () => {
    const h = harness();
    gateAnswers(h, 'approved');
    const before = h.bridge.state()['fleetTick'];
    const r = await h.bridge.submit({ ...base, phrase: CLEAR });
    expect(r.body['status']).toBe('approved');
    expect(h.bridge.state()['busy']).toBe(true);
    expect(h.bridge.state()['fleetTick']).toBe(before);
    const id = String(r.body['planId']);
    h.ros.emit(TOPICS.executorStatus, {
      data: JSON.stringify({ status: 'running', plan_id: id, tick: 1 }),
    });
    expect((await h.bridge.submit({ ...base, phrase: CLEAR })).body['reason']).toBe(BUSY_MESSAGE);
    h.ros.emit(TOPICS.executorStatus, {
      data: JSON.stringify({ status: 'done', plan_id: id, tick: 9 }),
    });
    expect(h.bridge.state()['busy']).toBe(false);
    expect(h.bridge.state()['fleetTick']).toBe(Number(before) + Number(r.body['ticks']));
  });

  it('increments seq per signed plan within one session', async () => {
    const h = harness();
    gateAnswers(h, 'rejected');
    await h.bridge.submit({ ...base, phrase: CLEAR });
    await h.bridge.submit({ ...base, phrase: CLEAR });
    const seqs = h.ros.on(TOPICS.planRequest).map((p) => (p.msg as PlanMsg).seq);
    expect(seqs).toEqual([1, 2]);
    expect(new Set(h.ros.on(TOPICS.planRequest).map((p) => (p.msg as PlanMsg).session)).size).toBe(
      1,
    );
  });

  it('validates the request body and the map it is for', async () => {
    const h = harness();
    expect((await h.bridge.submit({ ...base })).status).toBe(400);
    expect((await h.bridge.submit({ ...base, phrase: 'x', plan: {} })).status).toBe(400);
    expect((await h.bridge.submit({ ...base, phrase: 'open the pod bay doors' })).status).toBe(400);
    expect(
      (await h.bridge.submit({ ...base, scenario: 'blocked-aisle', phrase: CLEAR })).status,
    ).toBe(409);
    expect((await h.bridge.submit({ ...base, phrase: CLEAR, extra: 1 })).status).toBe(400);
  });
});

describe('battery from Gazebo feeds S7 (igor-amr task 18)', () => {
  it('0.734 becomes 73 % and float32 0.6399999857 becomes 64 % in the fleet state', () => {
    const h = harness({ battery: { 'robot-3': 0.734, 'robot-4': 0.6399999857 } });
    const robots = h.bridge.state()['robots'] as { id: string; battery: number }[];
    expect(robots.find((r) => r.id === 'robot-3')?.battery).toBe(73);
    expect(robots.find((r) => r.id === 'robot-4')?.battery).toBe(64);
  });

  it('the verdict follows the Gazebo battery, not the scenario value', async () => {
    const low = harness();
    const rejected = await low.bridge.submit({ ...base, phrase: S7 });
    expect((rejected.body['violations'] as { rule: string }[]).map((v) => v.rule)).toContain('S7');

    const full = harness({ battery: { 'robot-5': 0.98 } });
    gateAnswers(full, 'approved');
    const approved = await full.bridge.submit({ ...base, phrase: S7 });
    expect(approved.body['status']).toBe('approved');
  });

  it('refuses when a battery reading is older than 2 s, naming the robot', async () => {
    const h = harness();
    h.ros.emit(TOPICS.clock, { clock: { sec: SIM_MS / 1000 + 3, nanosec: 0 } });
    h.ros.emit(TOPICS.lifecycle, {
      data: JSON.stringify({
        t: SIM_MS + 3000,
        nodes: { leash_gate: 'active', igor_executor: 'active', igor_monitor: 'active' },
      }),
    });
    const r = await h.bridge.submit({ ...base, phrase: CLEAR });
    expect(r.status).toBe(503);
    expect(r.body['reason']).toBe('Battery data for Robot 1 is older than 2 s.');
  });
});

describe('lifecycle (igor-amr task 18)', () => {
  it('refuses unless gate, executor and monitor are active, naming the node', async () => {
    const h = harness({
      lifecycle: { leash_gate: 'inactive', igor_executor: 'active', igor_monitor: 'active' },
    });
    const r = await h.bridge.submit({ ...base, phrase: CLEAR });
    expect(r.body['reason']).toBe('The gate is not active (state: inactive).');
    const h2 = harness({ lifecycle: { leash_gate: 'active', igor_executor: 'active' } });
    expect((await h2.bridge.submit({ ...base, phrase: CLEAR })).body['reason']).toBe(
      'The monitor is not active (state: unknown).',
    );
  });
});

describe('heartbeat (igor-amr task 18)', () => {
  it('publishes a signed heartbeat at 10 Hz with increasing seq on sim time', () => {
    const h = harness();
    h.timers.advance(2000);
    const beats = h.ros.on(TOPICS.heartbeat).map((p) => p.msg as Record<string, unknown>);
    expect(beats.length).toBeGreaterThanOrEqual(19);
    expect(beats.length).toBeLessThanOrEqual(21);
    const seqs = beats.map((b) => b['seq'] as number);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
    expect(beats.every((b) => b['stamp_ms'] === SIM_MS)).toBe(true);
    expect(JSON.stringify(beats)).not.toContain(TEST_KEY);
  });

  it('stops on close', () => {
    const h = harness();
    h.bridge.close();
    h.timers.advance(1000);
    expect(h.ros.on(TOPICS.heartbeat)).toHaveLength(0);
    expect(h.ros.closed).toBe(true);
  });
});

describe('e-stop and reset (igor-amr task 18)', () => {
  it('POST /estop publishes an engage on /igor/estop_request; plans are refused while engaged', async () => {
    const h = harness();
    const r = h.bridge.estop({ reason: 'person in aisle C' });
    expect(r).toEqual({ status: 200, body: { status: 'engaged', reason: 'person in aisle C' } });
    const [msg] = h.ros.on(TOPICS.estopRequest).map((p) => p.msg as Record<string, unknown>);
    expect(msg?.['engaged']).toBe(true);
    expect(msg?.['source']).toBe('leash-bridge');
    h.ros.emit(TOPICS.estop, {
      engaged: true,
      reason: 'person in aisle C',
      source: 'leash-bridge',
    });
    const plan = await h.bridge.submit({ ...base, phrase: CLEAR });
    expect(String(plan.body['reason'])).toMatch(/^The e-stop is engaged/);
  });

  it('POST /reset without a reason is a 400 and publishes nothing', () => {
    const h = harness();
    for (const body of [{ target: 'fleet' }, { target: 'fleet', reason: '  ' }, {}]) {
      expect(h.bridge.reset(body).status).toBe(400);
    }
    expect(h.bridge.reset({ target: 'everything', reason: 'aisle clear' }).status).toBe(400);
    expect(h.ros.on(TOPICS.resetRequest)).toHaveLength(0);
  });

  it('POST /reset with a reason publishes a signed ResetRequest with growing seq', () => {
    const h = harness();
    expect(h.bridge.reset({ target: 'fleet', reason: 'aisle cleared' }).status).toBe(202);
    expect(h.bridge.reset({ target: 'robot_2', reason: 'bumper checked' }).status).toBe(202);
    const msgs = h.ros.on(TOPICS.resetRequest).map((p) => p.msg as Record<string, unknown>);
    expect(msgs.map((m) => m['seq'])).toEqual([1, 2]);
    expect(msgs.every((m) => /^[0-9a-f]{64}$/.test(String(m['mac'])))).toBe(true);
    expect(msgs[0]?.['session']).toBe('9f2c4a1b7e3d5c60');
  });
});

describe('dynamic person zones (igor-amr 14.1)', () => {
  const zoneMsg = (cells: [number, number][], expiresMs: number) => ({
    data: JSON.stringify({
      t: SIM_MS,
      zones: [
        {
          id: 'dyn-person-1',
          label: 'person zone 1',
          kind: 'no-go', // ignored: a dynamic zone is always human
          cells,
          x: 52.5,
          y: -20.5,
          seenBy: 'robot_1/camera_optical_link',
          expiresMs,
        },
      ],
    }),
  });

  it('S6 rejects a plan through a person zone, and approves it once the zone is gone', async () => {
    // Where the plan goes: take its route from an approved run on an identical bridge.
    const probe = harness();
    gateAnswers(probe, 'approved');
    const ok = await probe.bridge.submit({ ...base, phrase: CLEAR });
    expect(ok.body['status']).toBe('approved');
    const route = ok.body['route'] as [string, number, number][][];
    const [robot, x, y] = route[Math.floor(route.length / 2)]?.[0] ?? ['', -1, -1];
    expect(robot).not.toBe('');

    const h = harness();
    gateAnswers(h, 'approved');
    h.ros.emit(TOPICS.dynamicZones, zoneMsg([[x, y]], SIM_MS + 3000));
    expect(h.bridge.state()['dynamicZones']).toMatchObject([{ id: 'dyn-person-1', cells: 1 }]);
    const r = await h.bridge.submit({ ...base, phrase: CLEAR });
    expect(r.body['status']).toBe('rejected');
    expect(r.body['source']).toBe('leash');
    const violations = r.body['violations'] as { rule: string; message: string }[];
    const s6 = violations.find((v) => v.rule === 'S6');
    expect(s6?.message).toContain('person zone 1');
    expect(s6?.message).toContain('human zone');
    expect(h.ros.on(TOPICS.planRequest)).toHaveLength(0);

    // The person left and the zone expired (an empty list, as igor_perception publishes).
    h.ros.emit(TOPICS.dynamicZones, { data: JSON.stringify({ t: SIM_MS + 6000, zones: [] }) });
    expect(h.bridge.state()['dynamicZones']).toEqual([]);
    const again = await h.bridge.submit({ ...base, phrase: CLEAR });
    expect(again.body['status']).toBe('approved');
  });

  it('a zone past its expiry on the sim clock no longer counts, even if never cleared', async () => {
    const h = harness();
    gateAnswers(h, 'approved');
    h.ros.emit(TOPICS.dynamicZones, zoneMsg([[0, 0]], SIM_MS - 1));
    expect(h.bridge.state()['dynamicZones']).toEqual([]);
  });

  it('never relaxes anything: a malformed message keeps the last zones, and a zone adds only', async () => {
    const h = harness();
    h.ros.emit(TOPICS.dynamicZones, zoneMsg([[10, 10]], SIM_MS + 5000));
    h.ros.emit(TOPICS.dynamicZones, { data: '{"zones":"nope"}' });
    h.ros.emit(TOPICS.dynamicZones, { data: 'not json' });
    expect(h.bridge.state()['dynamicZones']).toHaveLength(1);
    expect(h.logs.filter((l) => l.includes('malformed dynamic zones'))).toHaveLength(2);
    // A phrase that Leash rejected before still gets rejected with the zone present (S1).
    const r = await h.bridge.submit({ ...base, phrase: S1 });
    expect((r.body['violations'] as { rule: string }[]).map((v) => v.rule)).toContain('S1');
  });
});
