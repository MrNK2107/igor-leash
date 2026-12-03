import { createHmac } from 'node:crypto';
import { canonicalJson, fnv1a64 } from '../../../apps/igor/src/world';
import type { Secret } from './secret';

/** Domain prefixes of the non-plan MACs (igor-amr design 8.1); must match igor_gate/auth.py. */
export const HEARTBEAT_DOMAIN = 'igor-heartbeat-v1';
export const RESET_DOMAIN = 'igor-reset-v1';

/** Hex HMAC-SHA256 over the ASCII bytes of `text` (igor-ros2 design 4). */
export function hmacHex(key: Secret, text: string): string {
  return createHmac('sha256', key.bytes()).update(text, 'ascii').digest('hex');
}

/** `plan_id = fnv1a64(canonical)`. */
export function planId(canonical: string): string {
  return fnv1a64(canonical);
}

export function heartbeatText(session: string, seq: number, stampMs: number): string {
  return `${HEARTBEAT_DOMAIN}|${canonicalJson({ seq, session, stampMs })}`;
}

export function resetText(target: string, reason: string, session: string, seq: number): string {
  return `${RESET_DOMAIN}|${canonicalJson({ reason, seq, session, target })}`;
}
