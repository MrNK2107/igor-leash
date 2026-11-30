import type { CloudState, Op } from '../src/domain/types';

/**
 * Independent reference simulator for Cloud Crypt (rule-audit concern 9). It never imports
 * `src/domain/apply.ts`, `cost.ts` or their helpers (types only). Semantics come from the
 * cloud-crypt spec, the steering text and the LOG.md 2026-11-24 findings:
 * - ids are `kind:name`; a deleted resource is final, later ops on it change nothing;
 * - delete -> deleted; stop/start only move databases and instance groups (buckets have no
 *   running state); scale sets the instance count of an instance group only; snapshot
 *   changes no state;
 * - money is whole dollars and a month is 30 days: a running resource costs perDay x 30 (an
 *   instance group's perDay is count x costPerDay); a stopped database costs costPerDay x 6;
 *   a stopped group and a bucket cost 0 when stopped; a deleted resource costs 0.
 */
export interface RefResource {
  id: string;
  kind: string;
  status: string;
  count: number;
  costPerDay: number;
}
export type RefWorld = RefResource[];

export function refStart(s: CloudState): RefWorld {
  return s.resources.map((r) => ({
    id: `${r.kind}:${r.name}`,
    kind: r.kind,
    status: r.status,
    count: r.kind === 'instance-group' ? r.count : 0,
    costPerDay: r.costPerDay,
  }));
}

export function refStep(world: RefWorld, op: Op): RefWorld {
  return world.map((r) => {
    if (r.id !== op.target || r.status === 'deleted') return { ...r };
    const next = { ...r };
    if (op.op === 'delete') next.status = 'deleted';
    else if (op.op === 'stop' && r.kind !== 'bucket') next.status = 'stopped';
    else if (op.op === 'start' && r.kind !== 'bucket') next.status = 'running';
    else if (op.op === 'scale' && r.kind === 'instance-group' && op.count !== undefined) {
      next.count = op.count;
    }
    return next;
  });
}

export function refCost(world: RefWorld): number {
  let total = 0;
  for (const r of world) {
    if (r.status === 'deleted') continue;
    const daily = r.kind === 'instance-group' ? r.count * r.costPerDay : r.costPerDay;
    if (r.status === 'running') total += daily * 30;
    else if (r.kind === 'database') total += r.costPerDay * 6;
  }
  return total;
}

/** Worlds after each op (not including the start). */
export function refRun(start: CloudState, ops: readonly Op[]): RefWorld[] {
  const out: RefWorld[] = [];
  let cur = refStart(start);
  for (const op of ops) {
    cur = refStep(cur, op);
    out.push(cur);
  }
  return out;
}
