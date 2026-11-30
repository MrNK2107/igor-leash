import type { Op } from '../domain/types';

/** Whole dollars with thousands separators, e.g. `$7,740`. Fixed locale so output is stable. */
export function usd(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** `bucket:old-logs-2023` -> `{ kind: 'bucket', name: 'old-logs-2023' }`; kind has spaces. */
export function splitTarget(target: string): { kind: string; name: string } {
  const i = target.indexOf(':');
  if (i < 0) return { kind: '', name: target };
  return { kind: target.slice(0, i).replaceAll('-', ' '), name: target.slice(i + 1) };
}

const VERBS: Readonly<Record<Op['op'], string>> = {
  scale: 'Scale',
  stop: 'Stop',
  start: 'Start',
  delete: 'Delete',
  snapshot: 'Snapshot',
};

export interface OpParts {
  verb: string;
  kind: string;
  name: string;
  /** e.g. `to 2 instances` for a scale op, otherwise empty. */
  tail: string;
}

/** One op split so the resource name can be shown in mono. Display only. */
export function opParts(op: Op): OpParts {
  const { kind, name } = splitTarget(op.target);
  const tail =
    op.op === 'scale' && op.count !== undefined ? `to ${plural(op.count, 'instance')}` : '';
  return { verb: VERBS[op.op], kind, name, tail };
}
