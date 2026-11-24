import { findResource } from './names';
import { resourceId, type CloudState, type Op, type Resource } from './types';

function transition(r: Resource, op: Op): Resource {
  // Deleted is final.
  if (r.status === 'deleted') return r;
  switch (op.op) {
    case 'delete':
      return { ...r, status: 'deleted' };
    case 'stop':
      // Buckets have no running state to stop.
      return r.kind === 'bucket' ? r : { ...r, status: 'stopped' };
    case 'start':
      return r.kind === 'bucket' ? r : { ...r, status: 'running' };
    case 'scale':
      return r.kind === 'instance-group' && op.count !== undefined ? { ...r, count: op.count } : r;
    case 'snapshot':
      // The fake world keeps no snapshot data; the op only counts as a touch for the rules.
      return r;
  }
}

/**
 * Pure, deterministic transition. Never mutates `state`. An unknown target throws, which
 * `verify` turns into a rejection (the compiler never emits one).
 */
export function apply(state: CloudState, op: Op): CloudState {
  if (findResource(state, op.target) === undefined) {
    throw new Error(`Unknown resource ${op.target}.`);
  }
  return {
    ...state,
    resources: state.resources.map((r) => (resourceId(r) === op.target ? transition(r, op) : r)),
  };
}
