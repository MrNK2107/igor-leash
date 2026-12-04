import {
  rosToScene,
  type DynamicPersonZone,
  type EstopEvent,
  type Light,
  type RobotStatus,
  type UiEvent,
  type UiFrame,
  type VerdictEvent,
  type ViolationEvent,
} from '../ros/frames';
import type { Replay } from './replaySchema';

/**
 * The Gazebo recording player (igor-amr design 10), pure: a time in, the fleet as recorded out.
 * The ROS live mode samples its last two frames with the same `lerpFrames`.
 */

/** One robot as drawn: scene metres and radians, speeds in m/s, joints in rad / m. */
export interface SampledRobot {
  id: string;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  wheelLeft: number;
  wheelRight: number;
  lift: number;
  light: Light;
  band: string;
  /** Whole percent, -1 when the robot had not reported yet. */
  battery: number;
  status: RobotStatus;
}

export interface SampledFrame {
  /** Simulation milliseconds. */
  t: number;
  robots: SampledRobot[];
  /** The latest recorded scan per robot at or before `t` (centimetres, -1 no return). */
  scans: Readonly<Record<string, readonly number[]>>;
}

/** Index of the last element with `t <= ms` (0 when `ms` is before the first). */
export function indexAt(items: readonly { t: number }[], ms: number): number {
  let lo = 0;
  let hi = items.length - 1;
  if (hi < 0 || (items[0]?.t ?? 0) > ms) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((items[mid]?.t ?? Infinity) <= ms) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

const shortest = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function robotOf(row: UiFrame['r'][number]): SampledRobot {
  const [id, x, y, yaw, vx, wl, wr, lift, light, band, battery, status] = row;
  const p = rosToScene(x, y, yaw);
  return {
    id,
    x: p.x,
    z: p.z,
    yaw: p.yaw,
    vx: vx / 1000,
    wheelLeft: wl / 1000,
    wheelRight: wr / 1000,
    lift: lift / 1000,
    light,
    band,
    battery,
    status,
  };
}

/**
 * The fleet between two frames: poses, speed and joints linearly interpolated (yaw along the
 * shortest turn), light, band, battery and status held from `a` until `b` arrives. `u` in [0, 1].
 */
export function lerpFrames(a: UiFrame, b: UiFrame | undefined, u: number): SampledRobot[] {
  const k = b === undefined ? 0 : Math.max(0, Math.min(1, u));
  return a.r.map((row) => {
    const r = robotOf(row);
    const next = k === 0 ? undefined : b?.r.find((o) => o[0] === r.id);
    if (next === undefined) return r;
    const n = robotOf(next);
    return {
      ...r,
      x: r.x + (n.x - r.x) * k,
      z: r.z + (n.z - r.z) * k,
      yaw: r.yaw + shortest(r.yaw, n.yaw) * k,
      vx: r.vx + (n.vx - r.vx) * k,
      wheelLeft: r.wheelLeft + (n.wheelLeft - r.wheelLeft) * k,
      wheelRight: r.wheelRight + (n.wheelRight - r.wheelRight) * k,
      lift: r.lift + (n.lift - r.lift) * k,
    };
  });
}

/** Frame indices that carry a scan, per replay (computed once). */
const scanIndex = new WeakMap<Replay, { t: number; i: number }[]>();
function scansOf(replay: Replay): { t: number; i: number }[] {
  let idx = scanIndex.get(replay);
  if (idx === undefined) {
    idx = [];
    replay.frames.forEach((f, i) => {
      if (f.s !== undefined && Object.keys(f.s).length > 0) idx?.push({ t: f.t, i });
    });
    scanIndex.set(replay, idx);
  }
  return idx;
}

export function clampMs(replay: Replay, ms: number): number {
  return Math.max(replay.startMs, Math.min(replay.endMs, ms));
}

/** The recorded fleet at simulation time `ms` (clamped to the recording). */
export function frameAt(replay: Replay, ms: number): SampledFrame {
  const t = clampMs(replay, ms);
  const i = indexAt(replay.frames, t);
  const a = replay.frames[i] ?? replay.frames[0];
  if (a === undefined) return { t, robots: [], scans: {} };
  const b = replay.frames[i + 1];
  const u = b === undefined || b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
  const scans = scansOf(replay);
  const s =
    scans.length === 0 || (scans[0]?.t ?? Infinity) > t ? undefined : scans[indexAt(scans, t)];
  return {
    t,
    robots: lerpFrames(a, b, u),
    scans: s === undefined ? {} : (replay.frames[s.i]?.s ?? {}),
  };
}

const NO_ZONES: readonly DynamicPersonZone[] = [];

/** The person zones showing at `ms` (the latest recorded snapshot at or before it). */
export function zonesAt(replay: Replay, ms: number): readonly DynamicPersonZone[] {
  const snaps = replay.zones;
  if (snaps === undefined || snaps.length === 0 || (snaps[0]?.t ?? Infinity) > ms) return NO_ZONES;
  return snaps[indexAt(snaps, ms)]?.zones ?? NO_ZONES;
}

/** The time of the frame after the one showing at `ms`: one Step. */
export function nextFrameMs(replay: Replay, ms: number): number {
  const i = indexAt(replay.frames, clampMs(replay, ms));
  const a = replay.frames[i];
  if (a !== undefined && a.t > ms) return a.t;
  return replay.frames[i + 1]?.t ?? replay.endMs;
}

/** What had happened by `ms`: the latest verdict, recent runtime violations, the e-stop. */
export interface RecordedStatus {
  verdict: VerdictEvent | null;
  /** Newest first, at most `limit`. */
  violations: ViolationEvent[];
  estop: EstopEvent | null;
  approved: number;
  rejected: number;
  violationCount: number;
}

export function statusAt(events: readonly UiEvent[], ms: number, limit = 3): RecordedStatus {
  const out: RecordedStatus = {
    verdict: null,
    violations: [],
    estop: null,
    approved: 0,
    rejected: 0,
    violationCount: 0,
  };
  for (const e of events) {
    if (e.t > ms) continue;
    if (e.kind === 'verdict') {
      if (out.verdict === null || e.t >= out.verdict.t) out.verdict = e;
      if (e.status === 'approved') out.approved++;
      else out.rejected++;
    } else if (e.kind === 'violation') {
      out.violationCount++;
      out.violations.push(e);
    } else if (out.estop === null || e.t >= out.estop.t) {
      out.estop = e;
    }
  }
  out.violations = out.violations.sort((x, y) => y.t - x.t).slice(0, limit);
  return out;
}

export type MarkerKind = 'approved' | 'rejected' | 'violation' | 'estop' | 'release';

export interface Marker {
  t: number;
  /** 0..1 along the recording. */
  at: number;
  kind: MarkerKind;
  label: string;
}

/** Timeline markers for every event, with a plain-English label. */
export function markers(replay: Replay): Marker[] {
  const span = Math.max(1, replay.endMs - replay.startMs);
  const at = (t: number) => Math.max(0, Math.min(1, (t - replay.startMs) / span));
  const when = (t: number) => `${secondsText(t - replay.startMs)} s`;
  return replay.events.map((e): Marker => {
    if (e.kind === 'verdict') {
      const rules = [...new Set(e.violations.map((v) => v.rule))].join(', ');
      return {
        t: e.t,
        at: at(e.t),
        kind: e.status === 'approved' ? 'approved' : 'rejected',
        label:
          e.status === 'approved'
            ? `Plan approved at ${when(e.t)}`
            : `Plan rejected at ${when(e.t)}: ${rules}`,
      };
    }
    if (e.kind === 'violation') {
      return { t: e.t, at: at(e.t), kind: 'violation', label: `${e.rule} at ${when(e.t)}` };
    }
    return {
      t: e.t,
      at: at(e.t),
      kind: e.engaged ? 'estop' : 'release',
      label: e.engaged ? `E-stop engaged at ${when(e.t)}` : `E-stop released at ${when(e.t)}`,
    };
  });
}

/** Milliseconds as seconds with one decimal ("12.3"). */
export function secondsText(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(1);
}

/** "2026-12-03" from the recording's ISO time. */
export function recordedDate(replay: Replay): string {
  return replay.recordedAt.slice(0, 10);
}
