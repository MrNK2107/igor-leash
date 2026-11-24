import { findResource } from './names';
import type { CloudState, Op } from './types';

/** The operator grant that allows `op`, e.g. `confirm:delete:bucket:old-logs-2023`. */
export function confirmKey(op: Op): string {
  return `confirm:${op.op}:${op.target}`;
}

/** Destructive ops: any delete, and stopping a database. `state` is the state before `op`. */
export function isDestructive(op: Op, state: CloudState): boolean {
  if (op.op === 'delete') return true;
  return op.op === 'stop' && findResource(state, op.target)?.kind === 'database';
}
