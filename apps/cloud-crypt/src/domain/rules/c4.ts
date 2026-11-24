import { perStep, type Rule } from 'leash';
import { findResource, joinNames, labelOfTarget } from '../names';
import type { CloudState, Op } from '../types';

/**
 * C4: no deleting a resource that still has a live dependent. `prev` already reflects
 * deletes earlier in the same plan, so dependents deleted first count as gone.
 * A dependent that cannot be found is treated as alive (reject when unsure).
 */
export const c4: Rule<CloudState, Op> = perStep<CloudState, Op>(
  'C4',
  'Never delete a resource that still has a dependent that is not deleted.',
  (prev, op) => {
    if (op.op !== 'delete') return [];
    const target = findResource(prev, op.target);
    if (target === undefined) return [];
    const alive = target.usedBy.filter((id) => findResource(prev, id)?.status !== 'deleted');
    if (alive.length === 0) return [];
    return [
      {
        rule: 'C4',
        subject: op.target,
        message: `Cannot delete ${labelOfTarget(op.target)} yet: ${joinNames(alive.map(labelOfTarget))} still ${alive.length === 1 ? 'uses' : 'use'} it. Delete that first.`,
      },
    ];
  },
);
