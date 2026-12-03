import { useEffect, useRef, useState } from 'react';
import type { WarehouseState } from '../domain/types';
import type { IgorStore } from './store';

const QUERY = '(prefers-reduced-motion: reduce)';

/** True when the user asked for less motion. Live: follows changes of the setting. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(QUERY).matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(QUERY);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/**
 * Drives playback from requestAnimationFrame (the web layer may read time; the domain may not).
 * Runs only while a plan is playing.
 */
export function usePlaybackClock(store: IgorStore, playing: boolean): void {
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!playing) {
      last.current = null;
      return;
    }
    let raf = 0;
    const loop = (now: number) => {
      const prev = last.current;
      last.current = now;
      // Cap the step so a background tab does not skip the whole plan at once.
      if (prev !== null) store.getState().advance(Math.min(0.25, (now - prev) / 1000));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      last.current = null;
    };
  }, [store, playing]);
}

// ---------------------------------------------------------------------------------------------
// Robot motion between ticks (igor-world design 4.1). Pure: frames in, poses out.

/** Share of a tick spent turning on the spot before the robot drives to the next cell. */
export const TURN_FRACTION = 0.3;

/** Per-robot cells, headings and flags at every frame of a playback, in flat typed arrays. */
export interface RobotTrack {
  id: string;
  /** Cell coordinates per frame. */
  xs: Float64Array;
  ys: Float64Array;
  /** Heading held at each frame (radians about +Y, 0 = east): the direction of the last move. */
  yaws: Float64Array;
  carrying: Uint8Array;
  battery: Float64Array;
}

/** Signed shortest turn from angle `a` to angle `b`, in (-pi, pi]. */
export function shortestTurn(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/**
 * Tracks for every robot in the first frame. A robot that moves takes the heading of its move
 * (atan2 of the cell step, +Z south); a robot that waits keeps the heading it had.
 */
export function buildTracks(
  frames: readonly WarehouseState[],
  initialYaw: (id: string) => number,
): RobotTrack[] {
  const first = frames[0];
  if (first === undefined) return [];
  return first.robots.map((r0) => {
    const n = frames.length;
    const t: RobotTrack = {
      id: r0.id,
      xs: new Float64Array(n),
      ys: new Float64Array(n),
      yaws: new Float64Array(n),
      carrying: new Uint8Array(n),
      battery: new Float64Array(n),
    };
    let x = r0.cell.x;
    let y = r0.cell.y;
    let yaw = initialYaw(r0.id);
    frames.forEach((f, i) => {
      const r = f.robots.find((o) => o.id === r0.id) ?? r0;
      const dx = r.cell.x - x;
      const dy = r.cell.y - y;
      if (i > 0 && (dx !== 0 || dy !== 0)) yaw = Math.atan2(-dy, dx);
      x = r.cell.x;
      y = r.cell.y;
      t.xs[i] = x;
      t.ys[i] = y;
      t.yaws[i] = yaw;
      t.carrying[i] = r.carrying ? 1 : 0;
      t.battery[i] = r.battery;
    });
    return t;
  });
}

export interface MotionPose {
  /** Fractional cell coordinates. */
  x: number;
  y: number;
  yaw: number;
  /** Linear speed in cells per tick (a tick is one second for the safety fields). */
  speed: number;
  carrying: boolean;
  battery: number;
}

export const newPose = (): MotionPose => ({
  x: 0,
  y: 0,
  yaw: 0,
  speed: 0,
  carrying: false,
  battery: 0,
});

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * The pose of a robot at playback `position` (ticks, fractional), written into `out` (no
 * allocation, called every frame). Between two frames the robot first turns along the shortest
 * arc during TURN_FRACTION of the tick, then drives in a straight line; a robot that does not
 * turn drives the whole tick. With reduced motion it jumps from frame to frame.
 */
export function sampleTrack(
  t: RobotTrack,
  position: number,
  reducedMotion: boolean,
  out: MotionPose,
): MotionPose {
  const last = t.xs.length - 1;
  const i = Math.max(0, Math.min(last, Math.floor(position + 1e-9)));
  const f = i >= last || reducedMotion ? 0 : Math.max(0, Math.min(1, position - i));
  const ax = t.xs[i] ?? 0;
  const ay = t.ys[i] ?? 0;
  const y0 = t.yaws[i] ?? 0;
  out.carrying = t.carrying[i] === 1;
  out.battery = t.battery[i] ?? 0;
  if (f === 0) {
    out.x = ax;
    out.y = ay;
    out.yaw = y0;
    out.speed = 0;
    return out;
  }
  const bx = t.xs[i + 1] ?? ax;
  const by = t.ys[i + 1] ?? ay;
  const dist = Math.hypot(bx - ax, by - ay);
  const turn = shortestTurn(y0, t.yaws[i + 1] ?? y0);
  if (Math.abs(turn) > 1e-6 && f < TURN_FRACTION) {
    out.x = ax;
    out.y = ay;
    out.yaw = y0 + turn * smooth(f / TURN_FRACTION);
    out.speed = 0;
    return out;
  }
  const u = Math.abs(turn) > 1e-6 ? (f - TURN_FRACTION) / (1 - TURN_FRACTION) : f;
  out.x = ax + (bx - ax) * u;
  out.y = ay + (by - ay) * u;
  out.yaw = y0 + turn;
  out.speed = dist;
  return out;
}
