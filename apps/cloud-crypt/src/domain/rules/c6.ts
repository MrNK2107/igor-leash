import type { Rule } from 'leash';
import type { CloudState, Op } from '../types';

export const MAX_OPS = 25;

/** C6: finite, bounded plan length. */
export const c6: Rule<CloudState, Op> = {
  id: 'C6',
  description: `A plan may contain at most ${MAX_OPS} actions.`,
  check(trace) {
    return trace.steps.length > MAX_OPS
      ? [
          {
            rule: 'C6',
            message: `This plan has ${trace.steps.length} actions; at most ${MAX_OPS} are allowed in one plan.`,
          },
        ]
      : [];
  },
};
