import type { RosPort } from './ros';
import { TOPICS, TYPES } from './messages';
import type { Secret } from './secret';
import { heartbeatText, hmacHex } from './sign';

export const HEARTBEAT_PERIOD_MS = 100;

export interface HeartbeatMsg {
  session: string;
  seq: number;
  stamp_ms: number;
  mac: string;
}

export function heartbeatMsg(
  key: Secret,
  session: string,
  seq: number,
  stampMs: number,
): HeartbeatMsg {
  return {
    session,
    seq,
    stamp_ms: stampMs,
    mac: hmacHex(key, heartbeatText(session, seq, stampMs)),
  };
}

export interface Timers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface HeartbeatDeps {
  port: RosPort;
  key: Secret;
  session: string;
  /** Latest sim time in ms, or undefined before the first `/igor/ui/clock`. */
  simNowMs(): number | undefined;
  timers: Timers;
}

/**
 * The dead-man heartbeat (igor-amr requirement 6.2): a signed `Heartbeat` every 100 ms with a
 * strictly increasing `seq`, stamped with sim time (the gate accepts it within 1 s of its own
 * clock). Nothing is sent before the sim clock is known. If the bridge stops, the monitor stops
 * every active robot 0.5 s later.
 */
export function startHeartbeat(deps: HeartbeatDeps): { stop(): void; lastSeq(): number } {
  let seq = 0;
  const handle = deps.timers.setInterval(() => {
    const now = deps.simNowMs();
    if (now === undefined) return;
    seq += 1;
    deps.port.publish(
      TOPICS.heartbeat,
      TYPES.heartbeat,
      heartbeatMsg(deps.key, deps.session, seq, now),
    );
  }, HEARTBEAT_PERIOD_MS);
  return {
    stop: () => deps.timers.clearInterval(handle),
    lastSeq: () => seq,
  };
}
