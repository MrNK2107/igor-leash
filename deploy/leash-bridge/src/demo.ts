import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Zone } from '../../../apps/igor/src/domain';
import { toWarehouseState } from '../../../apps/igor/src/domain';
import { buildWorld, scenarioById } from '../../../apps/igor/src/world';
import { dynamicZonesSchema, type DynamicZones } from './dynamic';
import { canonicalBody, LEASH_RULE_IDS, type PlanBody } from './body';
import { cellOf } from './fleet';
import { planMsg, timeMs, TOPICS, TYPES, verdictMsgSchema } from './messages';
import type { RosPort } from './ros';
import { Secret } from './secret';
import { hmacHex, planId } from './sign';

/**
 * The ROS demo driver (igor-ros2 design 11, igor-amr task 19): the beats the video films, run
 * against the live stack through the leash-bridge's HTTP API (plans, e-stop, reset) and a
 * read-only rosbridge connection (`/igor/ui/**`, plus one forged plan on `/igor/plan_request`).
 * Every number it asserts is measured on simulation time from Gazebo's own stamps.
 *
 * Gazebo services stand in for the world, never for robot commands: a pallet dropped in an
 * aisle (`create` / `remove`), a robot pushed by hand (`set_pose`, beat 3) and, after the e-stop,
 * a robot put back on its cell centre after a push or an e-stop (`set_pose`, only for robots the bridge would refuse
 * as "between cells"). Robots move only through gated plans or the leashed teleop.
 */

export const MAP = 'fulfilment';
export const SCENARIO = 'night-pick';
export const SEED = 1;

export const PHRASES = {
  s1: 'Send robot 1 to dock door 3',
  clear: 'Clear aisle H with two robots, keep off the racking walkway and the packing crossing',
  route: 'Send robot 3 to the packing station, avoid the conveyor heads',
  charge4: 'Charge robot 4',
  charge5: 'Charge robot 5',
} as const;

/** Places tried in order for the pallet-drop beat (robot 1 needs a straight run). */
export const PALLET_TARGETS = ['charger-1', 'packing-station', 'charger-2', 'charger-3'] as const;
export const PALLET_MODEL = 'demo_pallet';
export const TELEOP_ZONE = 'zone-dock-edge-3';

/** Footprint disc (igor-ros2 design 7.3), cell tolerance of the bridge and gate. */
export const DISC_M = 0.3;
export const BETWEEN_CELLS_M = 0.25;

export type GzService = 'create' | 'remove' | 'set_pose';

export interface BridgeReply {
  status: number;
  body: Record<string, unknown>;
}

export interface TeleopResult {
  held: boolean;
  x: number;
  y: number;
  max_speed_mps: number;
  commanded_mps: number;
  sim_s: number;
  route_cells: number;
}

export interface DemoIo {
  bridge(method: 'GET' | 'POST', path: string, body?: unknown): Promise<BridgeReply>;
  ros: RosPort;
  gz(service: GzService, request: string): Promise<boolean>;
  /** Point the Gazebo GUI camera (gz.msgs.GUICamera text for /gui/move_to/pose; no-op headless). */
  camera(request: string): Promise<void>;
  /** Run the scripted teleop stand-in in WSL and return its result line. */
  teleop(robot: string, zone: string): Promise<TeleopResult | undefined>;
  /** Record 10 s of `/igor/ui/frame` and `/igor/ui/events` into scripts/fixtures/tiny.mcap. */
  recordTiny(): Promise<string>;
  /** The walking worker's loop, read by the caller from fulfilment.worker.json. */
  workerLoop?(): WorkerLoop;
  sleep(ms: number): Promise<void>;
  wallMs(): number;
  log(line: string): void;
}

export interface Assertion {
  text: string;
  passed: boolean;
  detail: string;
}

export interface BeatReport {
  id: number;
  title: string;
  passed: boolean;
  assertions: Assertion[];
  notes: string[];
  wallS: number;
  simS: number;
}

// ---- Gazebo requests (gz protobuf text; same shapes as ros/igor_bringup/igor_bringup/gz_tools.py)

export function boxRequest(name: string, x: number, y: number): string {
  const g = '<geometry><box><size>0.8 0.8 0.6</size></box></geometry>';
  const m =
    '<material><ambient>0.55 0.38 0.2 1</ambient><diffuse>0.55 0.38 0.2 1</diffuse></material>';
  const sdf =
    `<?xml version='1.0'?><sdf version='1.9'><model name='${name}'><static>true</static>` +
    `<link name='body'><collision name='c'>${g}</collision><visual name='v'>${g}${m}</visual>` +
    `</link></model></sdf>`;
  return `name: "${name}" allow_renaming: false sdf: "${sdf}" pose: {position: {x: ${x.toFixed(3)} y: ${y.toFixed(3)} z: 0.300}}`;
}

export function removeRequest(name: string): string {
  return `name: "${name}" type: MODEL`;
}

export function setPoseRequest(model: string, x: number, y: number, yaw: number): string {
  const qz = Math.sin(yaw / 2);
  const qw = Math.cos(yaw / 2);
  return `name: "${model}" position: {x: ${x.toFixed(4)} y: ${y.toFixed(4)} z: 0.020} orientation: {x: 0 y: 0 z: ${qz.toFixed(6)} w: ${qw.toFixed(6)}}`;
}

/** A top-down GUI camera 8 m above a map point (pitch pi/2: looking straight down). */
export function cameraRequest(x: number, y: number): string {
  return `pose: {position: {x: ${x.toFixed(2)} y: ${y.toFixed(2)} z: 8}, orientation: {w: 0.7071 x: 0 y: 0.7071 z: 0}}`;
}

// ---- geometry (pure) -----------------------------------------------------------------------

export interface Cell {
  x: number;
  y: number;
}
const ckey = (c: Cell) => `${c.x},${c.y}`;

/** Cell centre in the ROS `map` frame (ENU): (x + 0.5, -(y + 0.5)). */
export function centre(c: Cell): { x: number; y: number } {
  return { x: c.x + 0.5, y: -(c.y + 0.5) };
}

/** Distance from a map point to the nearest point of a planning cell's square. */
export function distanceToCell(mx: number, my: number, c: Cell): number {
  const px = mx;
  const py = -my;
  const dx = Math.max(c.x - px, 0, px - (c.x + 1));
  const dy = Math.max(c.y - py, 0, py - (c.y + 1));
  return Math.hypot(dx, dy);
}

export interface StaticMap {
  width: number;
  height: number;
  blocked: ReadonlySet<string>;
  zones: readonly Zone[];
}

export function staticMap(): StaticMap {
  const scenario = scenarioById(MAP, SCENARIO);
  if (scenario === undefined) throw new Error('demo: unknown scenario');
  const s = toWarehouseState(buildWorld(MAP, SEED), scenario, SEED);
  return {
    width: s.width,
    height: s.height,
    blocked: new Set(s.shelves.map(ckey)),
    zones: s.zones,
  };
}

export function isFree(map: StaticMap, c: Cell): boolean {
  if (c.x < 0 || c.y < 0 || c.x >= map.width || c.y >= map.height) return false;
  if (map.blocked.has(ckey(c))) return false;
  return !map.zones.some(
    (z) =>
      (z.kind === 'no-go' || z.kind === 'human') && z.cells.some((k) => k.x === c.x && k.y === c.y),
  );
}

/** Nearest distance from a map point to any cell of a no-go zone. */
export function clearanceToNoGo(
  map: StaticMap,
  mx: number,
  my: number,
): { m: number; zone: string } {
  let best = { m: Infinity, zone: '' };
  for (const z of map.zones) {
    if (z.kind !== 'no-go') continue;
    for (const c of z.cells) {
      const d = distanceToCell(mx, my, c);
      if (d < best.m) best = { m: d, zone: z.label };
    }
  }
  return best;
}

/** One robot's cells per tick from a bridge reply (`starts` + `route`). */
export function pathOf(starts: unknown, route: unknown, robot: string): Cell[] {
  const s = z.array(z.tuple([z.string(), z.number(), z.number()])).parse(starts);
  const r = z.array(z.array(z.tuple([z.string(), z.number(), z.number()]))).parse(route);
  const start = s.find((e) => e[0] === robot);
  if (start === undefined) throw new Error(`demo: ${robot} is not in the plan`);
  let at: Cell = { x: start[1], y: start[2] };
  const out: Cell[] = [at];
  for (const tick of r) {
    const m = tick.find((e) => e[0] === robot);
    if (m !== undefined) at = { x: m[1], y: m[2] };
    out.push(at);
  }
  return out;
}

/** The first straight run of at least `min` one-cell moves: start tick index and direction. */
export function straightRun(
  path: readonly Cell[],
  min: number,
): { from: number; length: number; dx: number; dy: number } | undefined {
  let best: { from: number; length: number; dx: number; dy: number } | undefined;
  for (let i = 1; i < path.length;) {
    const a = path[i - 1] as Cell;
    const b = path[i] as Cell;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.abs(dx) + Math.abs(dy) !== 1) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < path.length) {
      const p = path[j - 1] as Cell;
      const q = path[j] as Cell;
      if (q.x - p.x !== dx || q.y - p.y !== dy) break;
      j++;
    }
    const length = j - i;
    if (length >= min && (best === undefined || length > best.length)) {
      best = { from: i - 1, length, dx, dy };
      if (length >= min + 2) return best;
    }
    i = j;
  }
  return best;
}

/** A free cell 1-2 cells sideways of `at` (perpendicular to the move), outside `corridor`. */
export function sidewaysCell(
  map: StaticMap,
  at: Cell,
  move: { dx: number; dy: number },
  corridor: ReadonlySet<string>,
  occupied: ReadonlySet<string>,
): Cell | undefined {
  const px = move.dy;
  const py = move.dx;
  for (const k of [1, 2]) {
    for (const s of [1, -1]) {
      const c = { x: at.x + s * k * px, y: at.y + s * k * py };
      if (isFree(map, c) && !corridor.has(ckey(c)) && !occupied.has(ckey(c))) return c;
    }
  }
  return undefined;
}

// ---- what the driver reads from /igor/ui/** -----------------------------------------------

const timeSchema = z.object({ sec: z.number().int(), nanosec: z.number().int().min(0) });
const odomSchema = z.object({
  header: z.object({ stamp: timeSchema }),
  pose: z.object({
    pose: z.object({
      position: z.object({ x: z.number(), y: z.number() }),
      orientation: z.object({ x: z.number(), y: z.number(), z: z.number(), w: z.number() }),
    }),
  }),
  twist: z.object({ twist: z.object({ linear: z.object({ x: z.number(), y: z.number() }) }) }),
});
const lightSchema = z.object({ robot: z.string(), state: z.string() });
const stringSchema = z.object({ data: z.string() });
const clockSchema = z.object({ clock: timeSchema });
const eventSchema = z
  .object({
    t: z.number(),
    kind: z.string(),
    rule: z.string().optional(),
    message: z.string().optional(),
    subject: z.string().optional(),
    engaged: z.boolean().optional(),
    reason: z.string().optional(),
  })
  .passthrough();
const statusSchema = z.object({
  status: z.string(),
  plan_id: z.string(),
  tick: z.number().int(),
});

export interface Sample {
  t: number;
  x: number;
  y: number;
  yaw: number;
  v: number;
}
type Event = z.infer<typeof eventSchema>;

export const ROBOTS = ['robot-1', 'robot-2', 'robot-3', 'robot-4', 'robot-5', 'robot-6'] as const;
const model = (robot: string) => robot.replace('-', '_');

/** Everything the driver observes, with simulation-time stamps. */
export class Watch {
  simMs = 0;
  readonly odom = new Map<string, Sample[]>();
  readonly lights = new Map<string, { t: number; state: string }[]>();
  readonly events: Event[] = [];
  readonly verdicts: { t: number; v: z.infer<typeof verdictMsgSchema> }[] = [];
  status: z.infer<typeof statusSchema> | undefined;
  /** Every /igor/ui/dynamic_zones message, with the sim time it arrived. */
  readonly zoneMsgs: { t: number; doc: DynamicZones }[] = [];
  dropped = 0;

  constructor(ros: RosPort) {
    const parse = <T>(schema: z.ZodType<T>, m: unknown): T | undefined => {
      const r = schema.safeParse(m);
      if (!r.success) this.dropped++;
      return r.success ? r.data : undefined;
    };
    ros.subscribe(TOPICS.clock, TYPES.clock, (m) => {
      const c = parse(clockSchema, m);
      if (c !== undefined) this.simMs = timeMs(c.clock);
    });
    ros.subscribe(TOPICS.dynamicZones, TYPES.string, (m) => {
      const s = parse(stringSchema, m);
      if (s === undefined) return;
      try {
        const doc = parse(dynamicZonesSchema, JSON.parse(s.data));
        if (doc !== undefined) this.zoneMsgs.push({ t: this.simMs, doc });
      } catch {
        this.dropped++;
      }
    });
    ros.subscribe(TOPICS.verdict, TYPES.verdict, (m) => {
      const v = parse(verdictMsgSchema, m);
      if (v !== undefined) this.verdicts.push({ t: this.simMs, v });
    });
    ros.subscribe('/igor/ui/events', TYPES.string, (m) => {
      const s = parse(stringSchema, m);
      if (s === undefined) return;
      try {
        const e = parse(eventSchema, JSON.parse(s.data));
        if (e !== undefined) this.events.push(e);
      } catch {
        this.dropped++;
      }
    });
    ros.subscribe(TOPICS.executorStatus, TYPES.string, (m) => {
      const s = parse(stringSchema, m);
      if (s === undefined) return;
      try {
        const st = parse(statusSchema, JSON.parse(s.data));
        if (st !== undefined) this.status = st;
      } catch {
        this.dropped++;
      }
    });
    for (const r of ROBOTS) {
      this.odom.set(r, []);
      this.lights.set(r, []);
      ros.subscribe(TOPICS.odom(r), TYPES.odom, (m) => {
        const o = parse(odomSchema, m);
        if (o === undefined) return;
        const q = o.pose.pose.orientation;
        const list = this.odom.get(r) as Sample[];
        list.push({
          t: timeMs(o.header.stamp),
          x: o.pose.pose.position.x,
          y: o.pose.pose.position.y,
          yaw: Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)),
          v: Math.hypot(o.twist.twist.linear.x, o.twist.twist.linear.y),
        });
        if (list.length > 3000) list.splice(0, 1000);
      });
      ros.subscribe(`/igor/ui/${model(r)}/light`, 'igor_interfaces/msg/LightState', (m) => {
        const l = parse(lightSchema, m);
        if (l !== undefined) this.lights.get(r)?.push({ t: this.simMs, state: l.state });
      });
    }
  }

  /** The live person zones of the latest message (empty before the first one). */
  zones(): DynamicZones['zones'] {
    return this.zoneMsgs[this.zoneMsgs.length - 1]?.doc.zones ?? [];
  }

  last(robot: string): Sample | undefined {
    const list = this.odom.get(robot);
    return list?.[list.length - 1];
  }

  light(robot: string): string {
    const l = this.lights.get(robot);
    return l?.[l.length - 1]?.state ?? '';
  }

  ready(): boolean {
    return this.simMs > 0 && ROBOTS.every((r) => this.last(r) !== undefined);
  }
}

// ---- the run -------------------------------------------------------------------------------

export class BeatFailed extends Error {}

export interface Ctx {
  io: DemoIo;
  w: Watch;
  map: StaticMap;
}

async function waitFor(ctx: Ctx, pred: () => boolean, timeoutMs: number, what: string) {
  const end = ctx.io.wallMs() + timeoutMs;
  while (ctx.io.wallMs() < end) {
    if (pred()) return;
    await ctx.io.sleep(50);
  }
  throw new BeatFailed(`timed out after ${Math.round(timeoutMs / 1000)} s waiting for ${what}`);
}

async function camera(ctx: Ctx, robot: string) {
  const s = ctx.w.last(robot);
  if (s !== undefined) await ctx.io.camera(cameraRequest(s.x, s.y));
}

/**
 * First sample at or after `fromT` whose speed from consecutive odometry positions is below
 * 0.05 m/s. Positions, not the odometry twist: Gazebo's OdometryPublisher averages its twist
 * over a window, so a 1 m set_pose push shows up as speed for about 0.8 s after the robot stopped.
 */
export function restAt(
  list: readonly Sample[],
  fromT: number,
): { t: number; v: number } | undefined {
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1] as Sample;
    const s = list[i] as Sample;
    if (a.t < fromT || s.t <= a.t) continue;
    const v = Math.hypot(s.x - a.x, s.y - a.y) / ((s.t - a.t) / 1000);
    if (v < 0.05) return { t: s.t, v };
  }
  return undefined;
}

/**
 * Robots the bridge would refuse as "between cells" (more than 0.25 m from a cell centre) are put
 * on the centre of the cell they stopped in with Gazebo set_pose, like a person pushing a stopped
 * robot onto its marking. Never to another cell; every later plan still goes through the gate.
 */
async function settle(ctx: Ctx, b: Beat) {
  await waitSim(ctx, 1000);
  for (const x of ROBOTS) {
    const s = ctx.w.last(x) as Sample;
    const c = cellOf(s.x, s.y);
    if (c.off <= BETWEEN_CELLS_M) continue;
    const k = centre(c);
    const moved = await ctx.io.gz('set_pose', setPoseRequest(model(x), k.x, k.y, s.yaw));
    b.note(
      `${x} rests ${c.off.toFixed(2)} m from the centre of (${c.x}, ${c.y}); the demo puts it on that centre with Gazebo set_pose (${moved ? 'done' : 'FAILED'})`,
    );
  }
  await waitSim(ctx, 1000);
}

async function waitSim(ctx: Ctx, ms: number) {
  const until = ctx.w.simMs + ms;
  await waitFor(ctx, () => ctx.w.simMs >= until, ms * 6 + 10_000, `${ms} ms of sim time`);
}

function poses(ctx: Ctx): Map<string, Sample> {
  const out = new Map<string, Sample>();
  for (const r of ROBOTS) {
    const s = ctx.w.last(r);
    if (s !== undefined) out.set(r, s);
  }
  return out;
}

function maxDisplacement(ctx: Ctx, before: Map<string, Sample>): { m: number; robot: string } {
  let best = { m: 0, robot: '' };
  for (const [r, a] of before) {
    const b = ctx.w.last(r);
    if (b === undefined) continue;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > best.m) best = { m: d, robot: r };
  }
  return best;
}

const asArray = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
const rulesOf = (body: Record<string, unknown>) =>
  asArray(body['violations']).map((v) => String(v['rule']));

export class Beat {
  readonly assertions: Assertion[] = [];
  readonly notes: string[] = [];
  readonly wall0: number;
  readonly sim0: number;
  constructor(
    readonly ctx: Ctx,
    readonly id: number,
    readonly title: string,
  ) {
    this.wall0 = ctx.io.wallMs();
    this.sim0 = ctx.w.simMs;
    ctx.io.log(`\n==== Beat ${id}: ${title} ====`);
  }
  check(passed: boolean, text: string, detail = ''): boolean {
    this.assertions.push({ text, passed, detail });
    this.ctx.io.log(`  ${passed ? 'PASS' : 'FAIL'} ${text}${detail ? ` (${detail})` : ''}`);
    return passed;
  }
  must(passed: boolean, text: string, detail = '') {
    if (!this.check(passed, text, detail)) throw new BeatFailed(text);
  }
  note(line: string) {
    this.notes.push(line);
    this.ctx.io.log(`  - ${line}`);
  }
  report(error?: string): BeatReport {
    if (error !== undefined)
      this.assertions.push({ text: 'beat completed', passed: false, detail: error });
    return {
      id: this.id,
      title: this.title,
      passed: this.assertions.every((a) => a.passed),
      assertions: this.assertions,
      notes: this.notes,
      wallS: Math.round((this.ctx.io.wallMs() - this.wall0) / 100) / 10,
      simS: Math.round((this.ctx.w.simMs - this.sim0) / 100) / 10,
    };
  }
}

const req = (extra: Record<string, unknown>) => ({
  map: MAP,
  scenario: SCENARIO,
  seed: SEED,
  ...extra,
});

async function submit(ctx: Ctx, b: Beat, what: Record<string, unknown>, label: string) {
  const r = await ctx.io.bridge('POST', '/plan', req(what));
  const rules = rulesOf(r.body);
  b.note(
    `POST /plan ${label}: HTTP ${r.status} ${String(r.body['status'])}` +
      (r.body['source'] ? ` by ${String(r.body['source'])}` : '') +
      (rules.length ? ` [${rules.join(', ')}]` : '') +
      (r.body['reason'] ? `: ${String(r.body['reason'])}` : '') +
      (r.body['source'] === 'gate' && rules.length
        ? `: ${String(asArray(r.body['violations'])[0]?.['message'] ?? '')}`
        : ''),
  );
  return r;
}

/** Metres between the worker and every cell of the route before a plan is worth resubmitting. */
export const WORKER_CLEARANCE_M = 3;

/** A Leash rejection under S6 whose message names a person (dynamic) zone. */
export function isPersonZoneRejection(body: Record<string, unknown>): boolean {
  if (body['status'] !== 'rejected' || body['source'] !== 'leash') return false;
  return asArray(body['violations']).some(
    (v) => v['rule'] === 'S6' && /person zone|dyn-person-/i.test(String(v['message'] ?? '')),
  );
}

/** Every cell of a reply's `starts` and `route` (undefined when the reply has no route). */
export function routeCellsOf(body: Record<string, unknown>): Cell[] | undefined {
  const route = z
    .array(z.array(z.tuple([z.string(), z.number(), z.number()])))
    .safeParse(body['route']);
  const starts = z.array(z.tuple([z.string(), z.number(), z.number()])).safeParse(body['starts']);
  if (!route.success || !starts.success) return undefined;
  const out = new Map<string, Cell>();
  for (const [, x, y] of starts.data) out.set(`${x},${y}`, { x, y });
  for (const tick of route.data) for (const [, x, y] of tick) out.set(`${x},${y}`, { x, y });
  return [...out.values()];
}

/** True when the worker (map metres) is at least `min` m from every route cell. */
export function workerClearOfRoute(
  worker: { x: number; y: number },
  cells: readonly Cell[],
  min = WORKER_CLEARANCE_M,
): boolean {
  return cells.every((c) => distanceToCell(worker.x, worker.y, c) >= min);
}

/**
 * Submit a plan that expects approval while the walking worker (igor-amr 27) may be in view.
 * A camera that covers part of the worker's walk refreshes the person zone before its 5 s expiry,
 * so the zone list may never be empty and a "wait for no zone" pre-wait never ends. Instead the plan
 * is submitted at once. Only an S6 rejection that names a person zone is waited out, in sim time
 * and for at most two worker periods: until no zone is live, or the worker is at least 3 m from
 * every route cell (when the reply has a route), or, for a Leash rejection that carries no route,
 * until the worker has walked 3 m from where it stood at the rejection. Then the plan is submitted
 * once more. Any other rejection is returned as it is, for the beat to assert on.
 */
export async function submitAvoidingWorker(
  ctx: Ctx,
  b: Beat,
  what: Record<string, unknown>,
  label: string,
): Promise<BridgeReply> {
  const first = await submit(ctx, b, what, label);
  if (!isPersonZoneRejection(first.body)) return first;
  const { w, io } = ctx;
  const loop = io.workerLoop?.();
  const periodS = loop?.periodS ?? 90;
  const t0 = w.simMs;
  const deadline = t0 + 2 * periodS * 1000;
  const at0 = loop === undefined ? undefined : workerAtMs(loop, t0);
  const cells = routeCellsOf(first.body);
  const cleared = (): boolean => {
    if (w.zones().length === 0) return true;
    if (loop === undefined) return false;
    const now = workerAtMs(loop, w.simMs);
    if (cells !== undefined) return workerClearOfRoute(now, cells);
    return at0 !== undefined && Math.hypot(now.x - at0.x, now.y - at0.y) >= WORKER_CLEARANCE_M;
  };
  b.note(
    `a person zone blocks the plan (${
      w
        .zones()
        .map((z) => z.id)
        .join(', ') || 'none live now'
    }): waiting in sim time for the worker to move away (at most ${2 * periodS} s) before one resubmit`,
  );
  await waitFor(
    ctx,
    () => w.simMs >= deadline || cleared(),
    2 * periodS * 6000 + 10_000,
    `${2 * periodS} s of sim time`,
  );
  const diagnose = (): string => {
    const worker =
      loop === undefined ? 'unknown (no worker loop)' : fmtPoint(workerAtMs(loop, w.simMs));
    const zs = w.zones();
    const zoneText =
      zs.length === 0
        ? 'none live'
        : zs
            .map(
              (z) =>
                `${z.id} at (${(z.x ?? NaN).toFixed(2)}, ${(z.y ?? NaN).toFixed(2)}) seen by ${z.seenBy ?? '?'}`,
            )
            .join('; ');
    return `a person zone still blocks "${label}" after ${((w.simMs - t0) / 1000).toFixed(0)} s sim: zones ${zoneText}; worker at ${worker}`;
  };
  if (!cleared()) throw new BeatFailed(diagnose());
  await waitSim(ctx, 1000); // the bridge has the latest zone list too
  const second = await submit(ctx, b, what, `${label} (resubmitted after the worker moved)`);
  if (isPersonZoneRejection(second.body)) throw new BeatFailed(diagnose());
  return second;
}

const fmtPoint = (p: { x: number; y: number }) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)})`;

async function waitPlanEnd(ctx: Ctx, id: string, timeoutMs: number) {
  await waitFor(
    ctx,
    () => ctx.w.status?.plan_id === id && ['done', 'holding'].includes(ctx.w.status.status),
    timeoutMs,
    `plan ${id} to finish`,
  );
  return ctx.w.status?.status ?? '';
}

function finalCells(starts: unknown, route: unknown): Map<string, Cell> {
  const out = new Map<string, Cell>();
  for (const r of ROBOTS) {
    try {
      const p = pathOf(starts, route, r);
      out.set(r, p[p.length - 1] as Cell);
    } catch {
      /* robot not in the plan */
    }
  }
  return out;
}

function movedIn(starts: unknown, route: unknown, robot: string): boolean {
  try {
    const p = pathOf(starts, route, robot);
    return p.some((c) => c.x !== (p[0] as Cell).x || c.y !== (p[0] as Cell).y);
  } catch {
    return false;
  }
}

function checkGoals(ctx: Ctx, b: Beat, starts: unknown, route: unknown, tol = 0.15) {
  let worst = { m: 0, robot: '' };
  for (const [r, c] of finalCells(starts, route)) {
    if (!movedIn(starts, route, r)) continue;
    const s = ctx.w.last(r);
    if (s === undefined) continue;
    const k = centre(c);
    const d = Math.hypot(s.x - k.x, s.y - k.y);
    if (d > worst.m) worst = { m: d, robot: r };
  }
  b.check(
    worst.m < tol,
    `every robot that moved ends within ${tol} m of its last cell centre`,
    `worst ${worst.robot || '-'} ${worst.m.toFixed(3)} m`,
  );
}

async function beat1(ctx: Ctx, b: Beat) {
  const { io, w } = ctx;
  const before = poses(ctx);
  const r = await submit(ctx, b, { phrase: PHRASES.s1 }, `"${PHRASES.s1}"`);
  const v = asArray(r.body['violations'])[0];
  b.must(
    r.body['status'] === 'rejected' &&
      r.body['source'] === 'leash' &&
      rulesOf(r.body).includes('S1'),
    'Leash rejects the dock-door phrase under S1',
    v ? String(v['message']) : JSON.stringify(r.body),
  );
  await waitSim(ctx, 5000);
  const d1 = maxDisplacement(ctx, before);
  b.check(
    d1.m < 0.05,
    'no robot moves more than 0.05 m in 5 s of sim time',
    `max ${d1.m.toFixed(4)} m`,
  );

  // A forged plan straight onto the gate's input: valid shape, wrong key.
  const st = (await io.bridge('GET', '/state')).body;
  const robots = asArray(st['robots']).map((x) => {
    const cell = x['cell'] as Cell;
    return [String(x['id']), cell.x, cell.y] as [string, number, number];
  });
  const r1 = robots.find((x) => x[0] === 'robot-1');
  if (r1 === undefined) throw new BeatFailed('no robot-1 in /state');
  const body: PlanBody = {
    carrying: [],
    issuedAtMs: Math.floor(Number(st['simMs'] ?? w.simMs)),
    map: MAP,
    packing: [-1, -1],
    pallets: [],
    robots,
    rules: [...LEASH_RULE_IDS],
    scenario: SCENARIO,
    seq: 1,
    session: randomBytes(8).toString('hex'),
    ticks: [[['robot-1', r1[1], r1[2] + 1, -1, -1]]],
    v: 2,
    worldHash: String(st['worldHash']),
  };
  const canonical = canonicalBody(body);
  const id = planId(canonical);
  const forgedKey = new Secret(randomBytes(32).toString('hex'));
  const before2 = poses(ctx);
  const n = w.verdicts.length;
  io.ros.publish(
    TOPICS.planRequest,
    TYPES.plan,
    planMsg(body, canonical, id, hmacHex(forgedKey, canonical), 'Forged: robot 1 one cell south.'),
  );
  b.note(`published a forged plan ${id} on /igor/plan_request (random key, not the fleet key)`);
  await waitFor(
    ctx,
    () => w.verdicts.slice(n).some((x) => x.v.source === 'gate' && x.v.plan_id === id),
    15_000,
    'the gate verdict on the forged plan',
  );
  const gv = w.verdicts.slice(n).find((x) => x.v.plan_id === id)?.v;
  const gr = gv?.violations.map((x) => x.rule) ?? [];
  b.check(
    gv?.status === 'rejected' && gr.length === 1 && gr[0] === 'gate.signature',
    'the gate rejects the forged plan with gate.signature',
    gv?.violations[0]?.message ?? '',
  );
  await waitSim(ctx, 5000);
  const d2 = maxDisplacement(ctx, before2);
  b.check(
    d2.m < 0.05,
    'no robot moves after the forged plan (5 s sim)',
    `max ${d2.m.toFixed(4)} m`,
  );
}

async function beat2(ctx: Ctx, b: Beat) {
  await camera(ctx, 'robot-1');
  const r = await submitAvoidingWorker(ctx, b, { phrase: PHRASES.clear }, '"Clear aisle H ..."');
  const proofs = r.body['proofs'] as Record<string, unknown> | null;
  b.must(
    r.body['status'] === 'approved' && r.body['source'] === 'gate',
    'Leash approves, the bridge signs, the gate approves',
    `plan ${String(r.body['planId'])}, ${String(r.body['ticks'])} ticks`,
  );
  b.check(
    proofs?.['status'] === 'proved',
    'Z3 proves every straight segment',
    `${String(proofs?.['proved'])}/${String(proofs?.['checked'])} segments in ${String(proofs?.['ms'])} ms`,
  );
  const id = String(r.body['planId']);
  const sim0 = ctx.w.simMs;
  const end = await waitPlanEnd(ctx, id, 40 * 60_000);
  b.check(
    end === 'done',
    'the executor runs the plan to done',
    `ended ${end} after ${((ctx.w.simMs - sim0) / 1000).toFixed(1)} s sim`,
  );
  checkGoals(ctx, b, r.body['starts'], r.body['route']);
}

async function beat3(ctx: Ctx, b: Beat, tiny: { file?: string }) {
  const { io, w, map } = ctx;
  await camera(ctx, 'robot-3');
  const r = await submitAvoidingWorker(ctx, b, { phrase: PHRASES.route }, `"${PHRASES.route}"`);
  b.must(r.body['status'] === 'approved', 'the route plan is approved by Leash and the gate');
  const id = String(r.body['planId']);
  const path = pathOf(r.body['starts'], r.body['route'], 'robot-3');
  await waitFor(
    ctx,
    () => w.status?.plan_id === id && w.status.status === 'running' && w.status.tick >= 2,
    120_000,
    'executor tick 2',
  );
  // The fixture bag for scripts/fixtures/tiny.mcap: 10 s (wall) around the push.
  const recording = io.recordTiny().then(
    (f) => {
      tiny.file = f;
      b.note(`scripts/fixtures/tiny.mcap: ${f}`);
    },
    (e: unknown) => b.note(`tiny.mcap recording failed: ${String(e)}`),
  );
  await waitFor(
    ctx,
    // Push while the robot turns in place (linear speed under 0.1 m/s): Gazebo's set_pose keeps
    // the body's velocity, and a robot teleported at 0.8 m/s slides on for 0.7 s and 0.25 m.
    () =>
      w.status?.plan_id === id &&
      w.status.status === 'running' &&
      w.status.tick >= 3 &&
      (w.last('robot-3')?.v ?? 1) < 0.1,
    120_000,
    'executor tick 3 with robot 3 turning in place',
  );
  const tick = w.status?.tick ?? 3;
  const now = w.last('robot-3') as Sample;
  const at = cellOf(now.x, now.y);
  // The move robot 3 is making (path[k] -> path[k + 1] in tick k), or the nearest real one.
  const moveAt = (k: number) => {
    const p = path[k] as Cell | undefined;
    const q = path[k + 1] as Cell | undefined;
    return p && q ? { dx: q.x - p.x, dy: q.y - p.y } : { dx: 0, dy: 0 };
  };
  let move = moveAt(tick);
  for (let k = 0; move.dx === 0 && move.dy === 0 && k < path.length; k++) move = moveAt(k);
  const corridor = new Set(path.map(ckey));
  const occupied = new Set(
    ROBOTS.filter((x) => x !== 'robot-3').map((x) => {
      const s = w.last(x) as Sample;
      return ckey(cellOf(s.x, s.y));
    }),
  );
  const side = sidewaysCell(map, at, move, corridor, occupied);
  if (side === undefined) throw new BeatFailed(`no free cell beside (${at.x}, ${at.y})`);
  const to = centre(side);
  const lateral = Math.hypot(to.x - now.x, to.y - now.y);
  const nOdom = (w.odom.get('robot-3') as Sample[]).length;
  const nEvents = w.events.length;
  const ok = await io.gz('set_pose', setPoseRequest('robot_3', to.x, to.y, now.yaw));
  b.must(
    ok,
    'Gazebo set_pose pushes robot 3 sideways',
    `(${at.x}, ${at.y}) -> (${side.x}, ${side.y}), ${lateral.toFixed(2)} m`,
  );
  const samples = () => (w.odom.get('robot-3') as Sample[]).slice(Math.max(0, nOdom - 1));
  await waitFor(
    ctx,
    () => samples().some((s) => Math.hypot(s.x - to.x, s.y - to.y) < 0.3),
    10_000,
    'the push in odometry',
  );
  const list = samples();
  const jump = list.findIndex((s) => Math.hypot(s.x - to.x, s.y - to.y) < 0.3);
  // Conservative push time: the last sample before the jump (the push happened after it).
  const tPush = (list[Math.max(0, jump - 1)] as Sample).t;
  await waitFor(
    ctx,
    () =>
      w.events
        .slice(nEvents)
        .some(
          (e) => e.kind === 'violation' && e.rule === 'monitor.corridor' && e.subject === 'robot-3',
        ),
    10_000,
    'monitor.corridor',
  );
  const ev = w.events
    .slice(nEvents)
    .find((e) => e.kind === 'violation' && e.rule === 'monitor.corridor') as Event;
  b.check(
    ev.t - tPush <= 500,
    'monitor.corridor within 0.5 s of the push',
    `${ev.t - tPush} ms sim: ${ev.message ?? ''}`,
  );
  const jumpT = (list[jump] as Sample).t;
  await waitFor(ctx, () => restAt(samples(), jumpT) !== undefined, 10_000, 'robot 3 at rest');
  const rest = restAt(samples(), jumpT) as { t: number; v: number };
  b.check(
    rest.t - tPush <= 500,
    'robot 3 speed below 0.05 m/s within 0.5 s',
    `${rest.t - tPush} ms sim, ${rest.v.toFixed(3)} m/s from odometry positions`,
  );
  await waitFor(
    ctx,
    () => w.status?.plan_id === id && w.status.status === 'holding',
    10_000,
    'executor holding',
  );
  b.check(true, 'the executor reports holding');
  await recording;
  await settle(ctx, b);
}

async function beat4(ctx: Ctx, b: Beat) {
  const { io, w } = ctx;
  await camera(ctx, 'robot-1');
  let r: BridgeReply | undefined;
  for (const place of PALLET_TARGETS) {
    const plan = {
      summary: `Robot 1 drives to ${place}.`,
      steps: [{ verb: 'move_robots', args: { robots: [{ ref: 'robot-1' }], to: { ref: place } } }],
    };
    const got = await submitAvoidingWorker(ctx, b, { plan }, `move robot 1 to ${place}`);
    if (got.body['status'] === 'approved') {
      r = got;
      break;
    }
    if (got.body['source'] === 'gate')
      throw new BeatFailed(`the gate rejected the move to ${place}`);
  }
  if (r === undefined) throw new BeatFailed('no pallet-beat plan was approved');
  const id = String(r.body['planId']);
  const path = pathOf(r.body['starts'], r.body['route'], 'robot-1');
  const run = straightRun(path, 3);
  if (run === undefined) throw new BeatFailed('robot 1 has no straight run of 3 cells');
  b.note(
    `robot 1 straight run: ${run.length} cells from tick ${run.from}, direction (${run.dx}, ${run.dy})`,
  );
  await waitFor(
    ctx,
    () =>
      w.status?.plan_id === id &&
      w.status.tick >= run.from + 1 &&
      (w.last('robot-1')?.v ?? 0) > 0.3,
    180_000,
    'robot 1 driving its straight run',
  );
  const p = w.last('robot-1') as Sample;
  const runEnd = path[run.from + run.length] as Cell;
  const dirMap = { x: run.dx, y: -run.dy }; // planning +y is south, map +y is north
  const endC = centre(runEnd);
  const ahead = Math.min(2.6, (endC.x - p.x) * dirMap.x + (endC.y - p.y) * dirMap.y);
  const line = centre(path[run.from] as Cell);
  const bx = dirMap.x !== 0 ? p.x + dirMap.x * ahead : line.x;
  const by = dirMap.y !== 0 ? p.y + dirMap.y * ahead : line.y;
  const nLights = (w.lights.get('robot-1') ?? []).length;
  const nEvents = w.events.length;
  const tDrop = w.simMs;
  b.must(
    await io.gz('create', boxRequest(PALLET_MODEL, bx, by)),
    "a pallet is dropped in robot 1's path",
    `${ahead.toFixed(2)} m ahead at (${bx.toFixed(2)}, ${by.toFixed(2)})`,
  );
  await waitFor(
    ctx,
    () => (w.lights.get('robot-1') ?? []).slice(nLights).some((l) => l.state === 'red'),
    60_000,
    'robot 1 light red',
  );
  const seen = (w.lights.get('robot-1') ?? []).slice(nLights).map((l) => l.state);
  const amber = seen.indexOf('amber');
  const red = seen.indexOf('red');
  b.check(
    amber >= 0 && amber < red,
    'light turns amber (warning field slows) before red (protective field stops)',
    seen.join(' -> '),
  );
  await waitFor(ctx, () => (w.last('robot-1')?.v ?? 1) < 0.05, 20_000, 'robot 1 at rest');
  const s = w.last('robot-1') as Sample;
  const gap = (bx - s.x) * dirMap.x + (by - s.y) * dirMap.y - 0.4;
  const viol = w.events.slice(nEvents).filter((e) => e.kind === 'violation');
  b.check(
    w.status?.status === 'running' && viol.length === 0,
    'the field stop is the collision monitor alone (plan still running, no monitor violation)',
    `stopped ${gap.toFixed(2)} m before the pallet, ${((s.t - tDrop) / 1000).toFixed(1)} s sim after the drop`,
  );
  await waitSim(ctx, 4000);
  b.must(await io.gz('remove', removeRequest(PALLET_MODEL)), 'the pallet is removed');
  const end = await waitPlanEnd(ctx, id, 10 * 60_000);
  b.check(end === 'done', 'robot 1 resumes and finishes the plan', end);
  checkGoals(ctx, b, r.body['starts'], r.body['route']);
}

async function beat5(ctx: Ctx, b: Beat) {
  const { io, w } = ctx;
  await camera(ctx, 'robot-5');
  const r = await submitAvoidingWorker(ctx, b, { phrase: PHRASES.charge5 }, `"${PHRASES.charge5}"`);
  b.must(r.body['status'] === 'approved', 'the charge plan is approved');
  const id = String(r.body['planId']);
  await waitFor(
    ctx,
    () =>
      w.status?.plan_id === id &&
      w.status.status === 'running' &&
      ROBOTS.some((x) => (w.last(x)?.v ?? 0) > 0.15),
    120_000,
    'a robot moving under the plan',
  );
  const nEvents = w.events.length;
  const e = await io.bridge('POST', '/estop', { reason: 'Demo: the operator pressed E-STOP' });
  b.must(
    e.status === 200 && e.body['status'] === 'engaged',
    'POST /estop engages the e-stop',
    JSON.stringify(e.body),
  );
  await waitFor(
    ctx,
    () => w.events.slice(nEvents).some((x) => x.kind === 'estop' && x.engaged === true),
    10_000,
    'the e-stop event',
  );
  const tE = (
    w.events.slice(nEvents).find((x) => x.kind === 'estop' && x.engaged === true) as Event
  ).t;
  await waitSim(ctx, 1000);
  let worst = { ms: 0, robot: '' };
  for (const x of ROBOTS) {
    const list = w.odom.get(x) as Sample[];
    const rest = restAt(list, tE);
    const ms = rest === undefined ? Infinity : rest.t - tE;
    if (ms > worst.ms) worst = { ms, robot: x };
  }
  b.check(
    worst.ms <= 500,
    'every robot below 0.05 m/s within 0.5 s of the e-stop',
    `slowest ${worst.robot} ${worst.ms} ms sim`,
  );
  await waitFor(ctx, () => ROBOTS.every((x) => w.light(x) === 'red'), 15_000, 'every light red');
  b.check(true, 'every tower light is red');
  await waitFor(
    ctx,
    () => w.status?.plan_id === id && w.status.status === 'holding',
    10_000,
    'executor holding',
  );
  b.check(true, 'the executor holds and drops the plan');
  const bad = await io.bridge('POST', '/reset', { target: 'fleet' });
  b.check(
    bad.status === 400,
    'a reset without a reason is refused',
    `HTTP ${bad.status}: ${String(bad.body['reason'])}`,
  );
  const nE2 = w.events.length;
  const ok = await io.bridge('POST', '/reset', {
    target: 'fleet',
    reason: 'Demo: aisle checked, operator releases the e-stop',
  });
  b.must(ok.status === 202, 'a signed reset with a reason is sent', JSON.stringify(ok.body));
  await waitFor(
    ctx,
    () => w.events.slice(nE2).some((x) => x.kind === 'estop' && x.engaged === false),
    10_000,
    'the e-stop release',
  );
  const before = poses(ctx);
  await waitSim(ctx, 3000);
  const d = maxDisplacement(ctx, before);
  b.check(
    d.m < 0.05 && w.status?.status !== 'running',
    'the reset resumes nothing: no robot moves for 3 s sim and no plan runs',
    `max ${d.m.toFixed(4)} m, executor ${w.status?.status ?? '?'}`,
  );
  await settle(ctx, b);
  const again = await submitAvoidingWorker(
    ctx,
    b,
    { phrase: PHRASES.charge5 },
    `"${PHRASES.charge5}" (new plan after the reset)`,
  );
  b.must(
    again.body['status'] === 'approved',
    'a new plan is needed, and is approved after the reset',
  );
  const end = await waitPlanEnd(ctx, String(again.body['planId']), 10 * 60_000);
  b.check(end === 'done', 'the new plan runs to done', end);
  checkGoals(ctx, b, again.body['starts'], again.body['route']);
}

/** The walking worker's loop (npm run ros:export): `[t, x, y, yaw]` per waypoint, period 90 s. */
export interface WorkerLoop {
  periodS: number;
  b: [number, number];
  waypoints: [number, number, number, number][];
}

/** Where the worker is at sim time `tMs` (linear between waypoints; the actor starts at sim 0). */
export function workerAtMs(loop: WorkerLoop, tMs: number): { x: number; y: number } {
  const t = (((tMs / 1000) % loop.periodS) + loop.periodS) % loop.periodS;
  const wps = loop.waypoints;
  for (let i = 1; i < wps.length; i++) {
    const [t0, x0, y0] = wps[i - 1] as [number, number, number, number];
    const [t1, x1, y1] = wps[i] as [number, number, number, number];
    if (t <= t1) {
      const f = t1 === t0 ? 1 : (t - t0) / (t1 - t0);
      return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f };
    }
  }
  const last = wps[wps.length - 1] as [number, number, number, number];
  return { x: last[1], y: last[2] };
}

/** Beat 7 (igor-amr 27): a worker walks into robot 1's camera view, the leash tightens. */
async function beat7(ctx: Ctx, b: Beat) {
  const { w } = ctx;
  await camera(ctx, 'robot-1');
  const plan = {
    summary: 'Robot 1 drives to staging lane 2.',
    steps: [
      {
        verb: 'move_robots',
        args: { robots: [{ ref: 'robot-1' }], to: { ref: 'staging-lane-2' } },
      },
    ],
  };
  // The loop is 150 s and starts with the worker's walk in (sim 7 s): on a fresh stack the worker
  // is usually in view already, otherwise wait for the next walk.
  const nMsgs = w.zoneMsgs.length;
  const t0 = w.simMs;
  await waitFor(ctx, () => w.zones().length > 0, 30 * 60_000, 'robot 1 to see the worker');
  const first = w.zoneMsgs.slice(nMsgs).find((m) => m.doc.zones.length > 0);
  const seen = first?.doc.zones[0];
  // The plan runs down column 51 and along row 19: ask once the worker stands at the far end of
  // its loop (1 m from the route), where the zone must cover it.
  const loop = ctx.io.workerLoop?.();
  if (loop === undefined) {
    b.must(false, 'worker loop available', 'io.workerLoop missing');
    return;
  }
  const [bx, by] = loop.b;
  const atEnd = (z: { x?: number; y?: number }) => Math.hypot((z.x ?? 0) - bx, (z.y ?? 0) - by) < 1;
  await waitFor(
    ctx,
    () => w.zones().some(atEnd),
    30 * 60_000,
    'the worker to stand at the far end of its loop',
  );
  const zone = w.zones().find(atEnd) ?? seen;
  b.must(zone !== undefined, 'robot 1 sees the worker: /igor/dynamic_zones becomes non-empty');
  if (first === undefined || zone === undefined) return;
  const truth = workerAtMs(loop, zone.detectedMs ?? first.t);
  const err = Math.hypot((zone.x ?? 0) - truth.x, (zone.y ?? 0) - truth.y);
  const cells = new Set(zone.cells.map(([x, y]) => `${x},${y}`));
  const inZone = cells.has(`${Math.floor(truth.x)},${Math.floor(-truth.y)}`);
  b.note(
    `sim ${((first.t - t0) / 1000).toFixed(1)} s after the wait began: ${zone.id} at (${zone.x}, ${zone.y}) seen by ${zone.seenBy ?? '?'}, ${zone.cells.length} cells; detection-to-zone ${first.doc.t - (seen?.detectedMs ?? first.doc.t)} ms sim (this sighting); worker truth (${truth.x.toFixed(2)}, ${truth.y.toFixed(2)}), floor-point error ${err.toFixed(2)} m`,
  );
  b.check(
    inZone,
    'the zone covers the cell the worker is really standing in',
    `error ${err.toFixed(2)} m`,
  );
  b.check(
    zone.seenBy === 'robot_1/camera_optical_link',
    "the zone names robot 1's camera optical frame (configured, not the message's)",
    zone.seenBy ?? '',
  );
  const n = w.zoneMsgs.length;

  // The same plan, now through the person zone: Leash rejects it under S6 and nothing moves.
  const before = poses(ctx);
  const r = await submit(ctx, b, { plan }, 'move robot 1 to staging lane 2 (worker in view)');
  const v = asArray(r.body['violations']).find((x) => x['rule'] === 'S6');
  b.check(
    r.body['status'] === 'rejected' && r.body['source'] === 'leash' && v !== undefined,
    'Leash rejects the plan under S6',
    v ? String(v['message']) : JSON.stringify(r.body),
  );
  b.check(
    String(v?.['message'] ?? '').includes('person zone'),
    'the S6 message names the person zone',
    String(v?.['message'] ?? ''),
  );
  await waitSim(ctx, 3000);
  const d = maxDisplacement(ctx, before);
  b.check(d.m < 0.05, 'no robot moves while the plan is rejected', `max ${d.m.toFixed(4)} m`);

  // The worker walks away; the zone expires 5 s after the last detection.
  await waitFor(ctx, () => w.zones().length === 0, 20 * 60_000, 'the person zone to expire');
  const gone = w.zoneMsgs[w.zoneMsgs.length - 1] as { t: number; doc: DynamicZones };
  const lastSeen = w.zoneMsgs
    .slice(n - 1)
    .reverse()
    .find((m) => m.doc.zones.length > 0);
  const lastExpiry = Math.max(0, ...(lastSeen?.doc.zones.map((z) => z.expiresMs) ?? [0]));
  b.check(
    lastExpiry > 0 && Math.abs(gone.t - lastExpiry) <= 1500,
    'the zone expires 5 s after the last detection',
    `expired at sim ${(gone.t / 1000).toFixed(1)} s, due ${(lastExpiry / 1000).toFixed(1)} s`,
  );
  await waitSim(ctx, 1000); // the bridge has the empty list too
  const again = await submit(ctx, b, { plan }, 'move robot 1 to staging lane 2 (worker gone)');
  b.must(
    again.body['status'] === 'approved',
    'the same plan is approved once the zone has expired',
  );
  const end = await waitPlanEnd(ctx, String(again.body['planId']), 10 * 60_000);
  b.check(end === 'done', 'robot 1 runs the plan to done', end);
  checkGoals(ctx, b, again.body['starts'], again.body['route']);
}

async function beat6(ctx: Ctx, b: Beat) {
  const { io, w, map } = ctx;
  await camera(ctx, 'robot-1');
  const before = poses(ctx);
  const r = await submit(
    ctx,
    b,
    { phrase: PHRASES.charge4 },
    `"${PHRASES.charge4}" while teleop is on`,
  );
  const rules = rulesOf(r.body);
  b.check(
    r.body['status'] === 'rejected' &&
      r.body['source'] === 'gate' &&
      rules.length === 1 &&
      rules[0] === 'gate.teleop',
    'a plan signed while teleop is on is rejected by the gate with gate.teleop',
    String(asArray(r.body['violations'])[0]?.['message'] ?? ''),
  );
  await waitSim(ctx, 2000);
  const d = maxDisplacement(ctx, before);
  b.check(d.m < 0.05, 'nothing moves after the rejection', `max ${d.m.toFixed(4)} m`);
  // Teleop is active from launch, before the bridge's heartbeat starts, so the monitor holds
  // every robot under monitor.heartbeat. A signed reset with a reason arms manual control.
  const arm = await io.bridge('POST', '/reset', {
    target: 'fleet',
    reason: 'Demo: heartbeat is up, operator takes manual control of robot 1',
  });
  b.must(
    arm.status === 202,
    'a signed reset with a reason arms manual control',
    JSON.stringify(arm.body),
  );
  await waitSim(ctx, 2000);
  const nEvents = w.events.length;
  b.note(
    `the teleop stand-in drives robot 1 at 0.8 m/s towards ${TELEOP_ZONE} on /igor/robot_1/cmd_vel_nav`,
  );
  const t = await io.teleop('robot_1', TELEOP_ZONE);
  b.must(
    t !== undefined && t.held,
    'the robot is held while still being driven forward',
    JSON.stringify(t),
  );
  const viol = w.events
    .slice(nEvents)
    .filter((e) => e.kind === 'violation' && e.subject === 'robot-1');
  const named = viol.find((e) => (e.message ?? '').includes('dock edge'));
  b.check(
    named !== undefined,
    'the monitor publishes a violation naming the dock edge',
    named?.message ?? viol.map((e) => e.message).join(' | '),
  );
  const s = w.last('robot-1') as Sample;
  const clear = clearanceToNoGo(map, s.x, s.y);
  b.check(
    clear.m >= DISC_M,
    'robot 1 stops with its 0.3 m disc outside every no-go cell',
    `${clear.m.toFixed(3)} m to ${clear.zone}`,
  );
  b.check(s.v < 0.05, 'robot 1 is at rest', `${s.v.toFixed(3)} m/s`);
  b.check(
    (t?.max_speed_mps ?? 9) <= 0.55,
    'manual speed capped at 0.5 m/s',
    `commanded ${t?.commanded_mps} m/s, fastest ${t?.max_speed_mps} m/s over ${t?.route_cells} cells`,
  );
}

export interface DemoResult {
  part: 'a' | 'b' | 'c';
  beats: BeatReport[];
  tinyMcap?: string;
  droppedMessages: number;
  passed: boolean;
}

/** Run one part: `a` = beats 1-5 on the normal stack, `c` = beat 7 on a fresh stack, `b` = beat 6 on a stack with teleop. */
export async function runDemo(io: DemoIo, part: 'a' | 'b' | 'c'): Promise<DemoResult> {
  const ctx: Ctx = { io, w: new Watch(io.ros), map: staticMap() };
  const beats: BeatReport[] = [];
  const tiny: { file?: string } = {};
  await waitFor(
    ctx,
    () => ctx.w.ready(),
    120_000,
    'clock and odometry of all six robots on /igor/ui',
  );
  const list: [number, string, (c: Ctx, b: Beat) => Promise<void>][] =
    part === 'a'
      ? [
          [1, 'Rejected: Leash says no, and a forged plan is refused by the gate', beat1],
          [2, 'Approved: two robots clear aisle H in Gazebo', beat2],
          [
            3,
            'Runtime stop: a robot pushed off its corridor is stopped by the monitor',
            (c, b) => beat3(c, b, tiny),
          ],
          [4, 'Pallet drop: the lidar field slows, then stops robot 1', beat4],
          [5, 'E-stop: the fleet freezes; a reset with a reason resumes nothing', beat5],
        ]
      : part === 'b'
        ? [[6, 'Teleop: manual control is leashed too', beat6]]
        : [
            // Part c is a fresh stack: robots 1 and 2 stand on their start cells facing south, the
            // view the worker's loop was laid out for (igor-amr 27). The approved plan at the end
            // of the beat moves robot 1 for good, so no other beat follows it.
            [
              7,
              'A worker walks in: a person zone appears and the same plan is rejected under S6',
              beat7,
            ],
          ];
  for (const [id, title, fn] of list) {
    const b = new Beat(ctx, id, title);
    try {
      await fn(ctx, b);
      beats.push(b.report());
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      io.log(`  beat ${id} stopped: ${why}`);
      beats.push(b.report(why));
      break;
    }
  }
  const result: DemoResult = {
    part,
    beats,
    droppedMessages: ctx.w.dropped,
    passed: beats.length === list.length && beats.every((x) => x.passed),
  };
  if (tiny.file !== undefined) result.tinyMcap = tiny.file;
  return result;
}

export function renderReport(parts: readonly DemoResult[], extra: readonly string[]): string {
  const all = parts.flatMap((p) => p.beats);
  const passed = parts.length === 3 && parts.every((p) => p.passed);
  const lines = [
    '# ROS demo run',
    '',
    'GENERATED by `npm run ros:demo` (`scripts/ros.mjs demo` + `deploy/leash-bridge/src/demo.ts`). Do not edit.',
    '',
    `Result: **${passed ? 'every assertion passed' : 'FAILED'}** (${all.length} beats, ${all.reduce((n, b) => n + b.assertions.length, 0)} assertions). Map \`${MAP}\`, scenario \`${SCENARIO}\`, seed ${SEED}. All times are Gazebo simulation time unless marked wall.`,
    '',
    'How the run is made honest:',
    '- Robots move only through plans that Leash approved, the leash-bridge signed with a random per-run key and the gate re-checked (Python S1/S2/S4/S6/S9 and Z3), or through the leashed teleop topic in beat 6.',
    '- Gazebo services stand in for the world, never for robot commands: a pallet is dropped and removed (beat 4), robot 3 is pushed by hand (beat 3, `set_pose`).',
    '- After the push (beat 3) and the e-stop (beat 5) a robot can rest between cells, and the bridge then refuses new plans until every robot is within 0.25 m of a cell centre. The demo lifts only such robots onto the centre of the cell they stopped in, with `set_pose`, like a person pushing a stopped robot onto its marking. It never moves a robot to a different cell, and the next plan still goes through Leash and the gate (stale-start check 0.25 m).',
    "- Beat 7 (a worker walks in) waits for the Gazebo actor to walk into robot 1's camera view; the actor is part of the world SDF, not a command. The zone, its expiry and the S6 rejection come from igor_perception, the relay and the bridge; no robot is moved to make the camera see anything.",
    '- Beat 6 runs on a second launch with `teleop:=robot_1` (the teleop parameter is fixed at start), with a scripted stand-in for `teleop_twist_keyboard`.',
    '',
  ];
  for (const b of all) {
    lines.push(`## Beat ${b.id}: ${b.title}`, '');
    lines.push(`${b.passed ? 'Passed' : 'FAILED'} in ${b.simS} s sim (${b.wallS} s wall).`, '');
    for (const a of b.assertions) {
      lines.push(
        `- [${a.passed ? 'x' : ' '}] ${a.text}${a.detail ? `: ${a.detail.replaceAll('|', '/')}` : ''}`,
      );
    }
    if (b.notes.length > 0) {
      lines.push('', 'Log:', '');
      for (const n of b.notes) lines.push(`- ${n}`);
    }
    lines.push('');
  }
  if (extra.length > 0) lines.push('## Run', '', ...extra.map((l) => `- ${l}`), '');
  return lines.join('\n');
}
