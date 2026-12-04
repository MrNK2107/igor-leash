import { z } from 'zod';
import { verify, type Violation } from 'leash';
import { applyEvents, buildWorld, scenarioById, worldHash } from '../../../apps/igor/src/world';
import { igorDomain, toWarehouseState } from '../../../apps/igor/src/domain';
import { scriptsFor } from '../../../apps/igor/src/scripted/scripts';
import { applyBattery, batteryPercent, type BatteryReading } from './battery';
import { canonicalBody, LEASH_RULE_IDS, planBody } from './body';
import type { BridgeConfig } from './config';
import { Fleet } from './fleet';
import { startHeartbeat, type Timers } from './heartbeat';
import { dynamicZonesSchema, liveZones, withDynamicZones, type DynamicZones } from './dynamic';
import { checkLifecycle, parseLifecycle, type LifecycleReport } from './lifecycle';
import {
  batteryMsgSchema,
  clockMsgSchema,
  estopMsgSchema,
  executorStatusSchema,
  odomMsgSchema,
  planMsg,
  rosTime,
  stringMsgSchema,
  timeMs,
  TOPICS,
  TYPES,
  verdictMsgSchema,
  violationMsgSchema,
  type ExecutorStatus,
  type VerdictMsg,
  type ViolationMsg,
} from './messages';
import { estopBodySchema, resetBodySchema, resetMsg } from './reset';
import type { RosPort } from './ros';
import { hmacHex, planId } from './sign';

export const GATE_TIMEOUT_MS = 5000;
export const BUSY_MESSAGE = 'A plan is still running.';

/** `POST /plan` body (igor-ros2 design 8): either a Leash `Plan` or a scripted phrase. */
export const planRequestSchema = z
  .object({
    map: z.string().max(64),
    scenario: z.string().max(64),
    seed: z.number().int(),
    plan: z.unknown().optional(),
    phrase: z.string().min(1).max(280).optional(),
  })
  .strict()
  .refine((b) => (b.plan === undefined) !== (b.phrase === undefined), {
    message: 'send exactly one of "plan" or "phrase"',
  });

export interface Reply {
  status: number;
  body: Record<string, unknown>;
}

export interface BridgeDeps {
  config: BridgeConfig;
  port: RosPort;
  /** 16 hex characters, random per bridge start. */
  session: string;
  log: (line: string) => void;
  timers: Timers & {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

export interface Bridge {
  submit(body: unknown): Promise<Reply>;
  estop(body: unknown): Reply;
  reset(body: unknown): Reply;
  state(): Record<string, unknown>;
  health(): Record<string, unknown>;
  close(): void;
}

const normalizePhrase = (s: string) =>
  s
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

const refused = (reason: string, status = 409): Reply => ({
  status,
  body: { status: 'refused', reason },
});

const leashViolation = (v: Violation) => ({
  rule: v.rule,
  message: v.message,
  step: v.step ?? -1,
  subject: v.subject ?? '',
});

/**
 * The leash-bridge core: verify with Leash on the bridge's fleet state (battery from Gazebo),
 * sign approved plans, publish them on `/igor/plan_request`, wait for the gate's verdict, keep
 * the heartbeat going, and relay e-stop and signed resets. Everything ROS is behind `RosPort`.
 */
export function createBridge(deps: BridgeDeps): Bridge {
  const { config, port, session, log, timers } = deps;
  const scenario = scenarioById(config.mapId, config.scenarioId);
  if (scenario === undefined) throw new Error('config: unknown scenario');
  const world = buildWorld(config.mapId, config.seed);
  const ownHash = worldHash(applyEvents(world, scenario));
  const fleet = new Fleet(toWarehouseState(world, scenario, config.seed));
  const scripts = scriptsFor(config.mapId);

  let connected = false;
  let gateHash: string | undefined;
  let simMs: number | undefined;
  let executor: ExecutorStatus | undefined;
  let lifecycle: LifecycleReport | undefined;
  let dynamicZones: DynamicZones | undefined;
  let estop = { engaged: false, reason: '', source: '' };
  let seq = 0;
  let resetSeq = 0;
  let inFlight = false;
  const violations: ViolationMsg[] = [];
  const batteries = new Map<string, BatteryReading>();
  const odom = new Map<string, { x: number; y: number }>();
  const waiters = new Map<string, (v: VerdictMsg) => void>();

  const parse = <T>(schema: z.ZodType<T>, msg: unknown, what: string): T | undefined => {
    const r = schema.safeParse(msg);
    if (!r.success) log(`dropped a malformed ${what} message`);
    return r.success ? r.data : undefined;
  };
  const parseJson = (msg: unknown): unknown => {
    const s = parse(stringMsgSchema, msg, 'String');
    if (s === undefined) return undefined;
    try {
      return JSON.parse(s.data);
    } catch {
      return undefined;
    }
  };

  port.onConnection((up) => {
    connected = up;
  });
  port.subscribe(TOPICS.worldHash, TYPES.string, (m) => {
    gateHash = parse(stringMsgSchema, m, 'world hash')?.data;
  });
  port.subscribe(TOPICS.clock, TYPES.clock, (m) => {
    const c = parse(clockMsgSchema, m, 'clock');
    if (c !== undefined) simMs = timeMs(c.clock);
  });
  port.subscribe(TOPICS.verdict, TYPES.verdict, (m) => {
    const v = parse(verdictMsgSchema, m, 'verdict');
    if (v !== undefined && v.source === 'gate') waiters.get(v.plan_id)?.(v);
  });
  port.subscribe(TOPICS.violations, TYPES.violation, (m) => {
    const v = parse(violationMsgSchema, m, 'violation');
    if (v === undefined) return;
    violations.push(v);
    if (violations.length > 20) violations.shift();
  });
  port.subscribe(TOPICS.executorStatus, TYPES.string, (m) => {
    const parsed = executorStatusSchema.safeParse(parseJson(m));
    if (!parsed.success) return log('dropped a malformed executor status');
    executor = parsed.data;
    const note = fleet.onExecutor(executor.status, executor.plan_id);
    if (note !== undefined) log(note);
  });
  port.subscribe(TOPICS.lifecycle, TYPES.string, (m) => {
    const s = parse(stringMsgSchema, m, 'lifecycle');
    if (s !== undefined) lifecycle = parseLifecycle(s.data);
  });
  // Person zones from igor_perception (igor-amr 14.1): they only ever add `human` cells before
  // `verify`; a malformed message is dropped and the last good one stays.
  port.subscribe(TOPICS.dynamicZones, TYPES.string, (m) => {
    const parsed = dynamicZonesSchema.safeParse(parseJson(m));
    if (!parsed.success) return log('dropped a malformed dynamic zones message');
    dynamicZones = parsed.data;
  });
  port.subscribe(TOPICS.estop, TYPES.estop, (m) => {
    const e = parse(estopMsgSchema, m, 'e-stop');
    if (e !== undefined) estop = e;
  });
  for (const r of fleet.state.robots) {
    port.subscribe(TOPICS.battery(r.id), TYPES.battery, (m) => {
      const b = parse(batteryMsgSchema, m, 'battery');
      if (b !== undefined) {
        batteries.set(r.id, { percentage: b.percentage, stampMs: timeMs(b.header.stamp) });
      }
    });
    port.subscribe(TOPICS.odom(r.id), TYPES.odom, (m) => {
      const o = parse(odomMsgSchema, m, 'odometry');
      if (o !== undefined) odom.set(r.id, o.pose.pose.position);
    });
  }

  const heartbeat = startHeartbeat({
    port,
    key: config.key,
    session,
    simNowMs: () => simMs,
    timers,
  });

  const busy = () =>
    inFlight || executor?.status === 'running' || fleet.pendingPlanId !== undefined;

  function resolvePlan(body: z.infer<typeof planRequestSchema>): unknown {
    if (body.plan !== undefined) return body.plan;
    const wanted = normalizePhrase(body.phrase ?? '');
    return scripts.find((s) => s.phrases.some((p) => normalizePhrase(p) === wanted))?.plan;
  }

  function awaitVerdict(id: string): Promise<VerdictMsg | undefined> {
    return new Promise((resolve) => {
      const handle = timers.setTimeout(() => {
        waiters.delete(id);
        resolve(undefined);
      }, GATE_TIMEOUT_MS);
      waiters.set(id, (v) => {
        timers.clearTimeout(handle);
        waiters.delete(id);
        resolve(v);
      });
    });
  }

  async function submit(raw: unknown): Promise<Reply> {
    const parsed = planRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return refused(
        `The request is not valid: ${parsed.error.issues[0]?.message ?? 'bad body'}.`,
        400,
      );
    }
    const req = parsed.data;
    if (
      req.map !== config.mapId ||
      req.scenario !== config.scenarioId ||
      req.seed !== config.seed
    ) {
      return refused(
        `The bridge runs ${config.mapId}/${config.scenarioId} seed ${config.seed}, not ${req.map}/${req.scenario} seed ${req.seed}.`,
      );
    }
    const plan = resolvePlan(req);
    if (plan === undefined) return refused('That phrase is not one of the scripted commands.', 400);
    if (busy()) return refused(BUSY_MESSAGE);
    if (!connected) return refused('rosbridge is not connected.', 503);
    if (estop.engaged) return refused(`The e-stop is engaged (${estop.reason}). Reset it first.`);
    if (simMs === undefined) return refused('No simulation clock from ROS yet.', 503);
    const life = checkLifecycle(lifecycle, simMs);
    if (!life.ok) return refused(life.error, 503);
    if (
      fleet.unsynced !== undefined &&
      fleet.syncFromOdom(odom) !== 'robot cells re-read from odometry'
    ) {
      return refused(`The fleet position is uncertain: ${fleet.unsynced}`);
    }
    const withBattery = applyBattery(fleet.state, batteries, simMs);
    if (!withBattery.ok) return refused(withBattery.error, 503);
    const zones = liveZones(dynamicZones, simMs, fleet.state.width, fleet.state.height);
    const state = withDynamicZones(withBattery.value, zones);

    const verdict = verify(igorDomain, state, plan, { seed: config.seed });
    if (verdict.status === 'rejected') {
      // Nothing reaches ROS: the rosbridge allowlist admits plan requests only, and an unsigned
      // rejection has nothing to tell the gate. The operator gets the violations here.
      log(`leash rejected: ${verdict.violations.map((v) => v.rule).join(', ')}`);
      return {
        status: 200,
        body: {
          status: 'rejected',
          source: 'leash',
          violations: verdict.violations.map(leashViolation),
          rules: [...LEASH_RULE_IDS],
        },
      };
    }

    if (gateHash === undefined)
      return refused('The gate has not published its world hash yet.', 503);
    if (gateHash !== ownHash) {
      return refused(
        `World mismatch: the gate runs world ${gateHash} but the bridge verified against ${ownHash}, so nothing was signed.`,
      );
    }
    seq += 1;
    const body = planBody(
      {
        mapId: config.mapId,
        scenarioId: config.scenarioId,
        worldHash: ownHash,
        session,
        seq,
        issuedAtMs: Math.floor(simMs),
      },
      state,
      verdict.verified.actions,
    );
    const canonical = canonicalBody(body);
    const id = planId(canonical);
    const signature = hmacHex(config.key, canonical);
    log(`signed plan ${id} seq ${seq}: ${canonical}`);
    inFlight = true;
    try {
      const pending = awaitVerdict(id);
      port.publish(
        TOPICS.planRequest,
        TYPES.plan,
        planMsg(body, canonical, id, signature, verdict.verified.plan.summary),
      );
      const gate = await pending;
      if (gate === undefined) {
        log(`gate timeout on plan ${id}`);
        return {
          status: 504,
          body: { status: 'error', planId: id, reason: 'The gate did not answer within 5 s.' },
        };
      }
      if (gate.status === 'approved') fleet.approved(id, verdict.verified);
      log(`gate ${gate.status} plan ${id}`);
      return {
        status: 200,
        body: {
          status: gate.status,
          source: 'gate',
          planId: id,
          violations: gate.violations,
          proofs: gate.proofs ?? null,
          // The rules this bridge's Leash ran before signing (also in the signed body, so the
          // gate's recorded verdict carries them too): the console shows S1-S9, never a guess.
          rules: [...LEASH_RULE_IDS],
          ticks: verdict.verified.actions.length,
          // What the robots were sent to do, for the operator and the demo driver.
          starts: state.robots.map((r) => [r.id, r.cell.x, r.cell.y]),
          route: verdict.verified.actions.map((t) => t.moves.map((m) => [m.robot, m.to.x, m.to.y])),
        },
      };
    } finally {
      inFlight = false;
    }
  }

  function engage(raw: unknown): Reply {
    const parsed = estopBodySchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return refused(
        `The request is not valid: ${parsed.error.issues[0]?.message ?? 'bad body'}.`,
        400,
      );
    }
    const reason = parsed.data.reason ?? 'E-STOP pressed in the console';
    port.publish(TOPICS.estopRequest, TYPES.estop, {
      engaged: true,
      reason,
      source: 'leash-bridge',
      stamp: rosTime(simMs ?? 0),
    });
    log(`e-stop engaged: ${reason}`);
    return { status: 200, body: { status: 'engaged', reason } };
  }

  function reset(raw: unknown): Reply {
    const parsed = resetBodySchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0] === undefined ? '' : `${String(issue.path[0])} `;
      return refused(`The reset is not valid: ${field}${issue?.message ?? 'bad body'}.`, 400);
    }
    resetSeq += 1;
    port.publish(
      TOPICS.resetRequest,
      TYPES.reset,
      resetMsg(config.key, parsed.data, session, resetSeq),
    );
    log(`reset requested for ${parsed.data.target}: ${parsed.data.reason}`);
    return { status: 202, body: { status: 'sent', target: parsed.data.target, seq: resetSeq } };
  }

  const batteryOf = (id: string): number | null => {
    const b = batteries.get(id);
    return b === undefined || !Number.isFinite(b.percentage) ? null : batteryPercent(b.percentage);
  };

  return {
    submit,
    estop: engage,
    reset,
    state: () => ({
      map: config.mapId,
      scenario: config.scenarioId,
      seed: config.seed,
      worldHash: ownHash,
      gateWorldHash: gateHash ?? null,
      connected,
      simMs: simMs ?? null,
      busy: busy(),
      executor: executor ?? null,
      estop,
      lifecycle: lifecycle?.nodes ?? null,
      robots: fleet.state.robots.map((r) => ({
        id: r.id,
        cell: r.cell,
        battery: batteryOf(r.id),
      })),
      dynamicZones: liveZones(dynamicZones, simMs ?? 0, fleet.state.width, fleet.state.height).map(
        (z) => ({
          id: z.id,
          label: z.label,
          cells: z.cells.length,
          x: z.x,
          y: z.y,
          expiresMs: z.expiresMs,
        }),
      ),
      violations,
      fleetTick: fleet.state.tick,
      delivered: fleet.state.delivered,
    }),
    health: () => ({ ok: true, connected, worldHash: ownHash, gateWorldHash: gateHash ?? null }),
    close: () => {
      heartbeat.stop();
      port.close();
    },
  };
}
