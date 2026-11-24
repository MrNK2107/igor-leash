import type { CloudState, Op, OpName, Resource } from './types';
import { resourceId } from './types';

export function findResource(state: CloudState, id: string): Resource | undefined {
  return state.resources.find((r) => resourceId(r) === id);
}

/** `bucket:old-logs-2023` -> `bucket old-logs-2023`; `instance-group:web` -> `instance group web`. */
export function labelOfTarget(target: string): string {
  const i = target.indexOf(':');
  if (i < 0) return target;
  return `${target.slice(0, i).replaceAll('-', ' ')} ${target.slice(i + 1)}`;
}

const GERUNDS: Record<OpName, string> = {
  scale: 'Scaling',
  stop: 'Stopping',
  start: 'Starting',
  delete: 'Deleting',
  snapshot: 'Snapshotting',
};
export function gerund(op: OpName): string {
  return GERUNDS[op];
}

/** Plain English for one op, e.g. "Delete bucket old-logs-2023". */
export function describeOp(op: Op): string {
  const label = labelOfTarget(op.target);
  switch (op.op) {
    case 'scale':
      return op.count === undefined
        ? `Scale ${label}`
        : `Scale ${label} to ${op.count} instance${op.count === 1 ? '' : 's'}`;
    case 'stop':
      return `Stop ${label}`;
    case 'start':
      return `Start ${label}`;
    case 'delete':
      return `Delete ${label}`;
    case 'snapshot':
      return `Snapshot ${label}`;
  }
}

export function joinNames(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
