import { lerpFrames, type SampledFrame } from '../replay/player';
import type { UiEvent, UiFrame } from './frames';
import type { LinkState, RosMessage } from './rosbridge';

/**
 * The ROS live slice of the store (igor-ros2 task 15), pure: what rosbridge has said so far. The
 * robots are drawn from the last two odometry frames, verdicts and runtime violations come from
 * `/igor/ui/events`, and the gate's world hash is compared with the browser's own.
 */

export const EVENT_LIMIT = 50;

export interface StampedFrame {
  frame: UiFrame;
  /** Browser clock (ms) when it arrived, for smoothing between frames. */
  at: number;
}

export interface RosLive {
  link: 'off' | LinkState;
  /** The browser World's hash. */
  ownHash: string;
  /** The gate's hash from `/igor/ui/world_hash`, once seen. */
  gateHash: string | null;
  prev: StampedFrame | null;
  latest: StampedFrame | null;
  /** Newest last, at most EVENT_LIMIT. */
  events: readonly UiEvent[];
  received: number;
  dropped: number;
  lastDrop: string | null;
}

export type RosAction =
  | { type: 'link'; state: LinkState }
  | { type: 'message'; message: RosMessage; at: number }
  | { type: 'dropped'; reason: string }
  | { type: 'world'; hash: string };

export function initialRosLive(ownHash: string, on: boolean): RosLive {
  return {
    link: on ? 'connecting' : 'off',
    ownHash,
    gateHash: null,
    prev: null,
    latest: null,
    events: [],
    received: 0,
    dropped: 0,
    lastDrop: null,
  };
}

export function reduceRos(s: RosLive, a: RosAction): RosLive {
  switch (a.type) {
    case 'link':
      return s.link === 'off' ? s : { ...s, link: a.state };
    case 'dropped':
      return { ...s, dropped: s.dropped + 1, lastDrop: a.reason };
    case 'world':
      return { ...s, ownHash: a.hash };
    case 'message': {
      const m = a.message;
      const received = s.received + 1;
      if (m.kind === 'worldHash') return { ...s, received, gateHash: m.hash };
      if (m.kind === 'event') {
        return { ...s, received, events: [...s.events, m.event].slice(-EVENT_LIMIT) };
      }
      // a frame from an earlier sim time (Gazebo restarted) starts the smoothing afresh
      const restart = s.latest !== null && m.frame.t < s.latest.frame.t;
      return {
        ...s,
        received,
        prev: restart ? null : s.latest,
        latest: { frame: m.frame, at: a.at },
      };
    }
  }
}

export type HashStatus = 'unknown' | 'match' | 'mismatch';

export function hashStatus(s: Pick<RosLive, 'ownHash' | 'gateHash'>): HashStatus {
  if (s.gateHash === null) return 'unknown';
  return s.gateHash === s.ownHash ? 'match' : 'mismatch';
}

/** Why the console must not send plans to ROS right now, or null. */
export function sendBlock(s: RosLive): string | null {
  if (s.link === 'off') return null;
  if (hashStatus(s) === 'mismatch') {
    return `Sending is off: the ROS world (hash ${s.gateHash ?? ''}) is not the warehouse shown here (hash ${s.ownHash}). Pick the map and seed the ROS side runs.`;
  }
  return null;
}

/** The ROS status pill's words (igor-ros2 requirement 8.3), never colour alone. */
export function rosPillText(s: RosLive, map: string): string {
  if (s.link === 'off') return 'ROS · off';
  if (hashStatus(s) === 'mismatch') return 'ROS · hash mismatch';
  if (s.link === 'open' && s.latest !== null) return `ROS · live ${map}`;
  if (s.link === 'closed') return 'ROS · rosbridge down';
  return 'ROS · connecting';
}

/**
 * The fleet now: between the last two frames by the time since the latest arrived (one frame of
 * delay, so the robots glide instead of jumping at 10 Hz). Null before the first frame.
 */
export function liveSample(s: RosLive, now: number): SampledFrame | null {
  const latest = s.latest;
  if (latest === null) return null;
  const prev = s.prev;
  if (prev === null)
    return {
      t: latest.frame.t,
      robots: lerpFrames(latest.frame, undefined, 0),
      scans: latest.frame.s ?? {},
    };
  const span = Math.max(1, latest.at - prev.at);
  const u = Math.max(0, Math.min(1, (now - latest.at) / span));
  return {
    t: prev.frame.t + (latest.frame.t - prev.frame.t) * u,
    robots: lerpFrames(prev.frame, latest.frame, u),
    scans: latest.frame.s ?? prev.frame.s ?? {},
  };
}

/** Runtime violations from rosbridge, newest first. */
export function liveViolations(
  s: Pick<RosLive, 'events'>,
  limit = 3,
): Extract<UiEvent, { kind: 'violation' }>[] {
  const out: Extract<UiEvent, { kind: 'violation' }>[] = [];
  for (let i = s.events.length - 1; i >= 0 && out.length < limit; i--) {
    const e = s.events[i];
    if (e?.kind === 'violation') out.push(e);
  }
  return out;
}

/** The latest verdict rosbridge carried, or null. */
export function liveVerdict(s: RosLive): Extract<UiEvent, { kind: 'verdict' }> | null {
  for (let i = s.events.length - 1; i >= 0; i--) {
    const e = s.events[i];
    if (e?.kind === 'verdict') return e;
  }
  return null;
}
