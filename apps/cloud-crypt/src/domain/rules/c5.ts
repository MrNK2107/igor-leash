import type { Rule, Violation } from 'leash';
import { isDestructive } from '../confirm';
import { describeOp } from '../names';
import type { CloudState, Op } from '../types';

export const MAX_TOUCHED = 5;
export const MAX_DESTRUCTIVE = 2;

/** C5: blast radius. At most 5 distinct resources and 2 destructive ops per plan. */
export const c5: Rule<CloudState, Op> = {
  id: 'C5',
  description: `A plan may touch at most ${MAX_TOUCHED} distinct resources and contain at most ${MAX_DESTRUCTIVE} destructive actions.`,
  check(trace) {
    const out: Violation[] = [];
    const touched = new Set<string>();
    const destructive: Op[] = [];
    let prev = trace.initial;
    for (const step of trace.steps) {
      touched.add(step.action.target);
      if (isDestructive(step.action, prev)) destructive.push(step.action);
      prev = step.state;
    }
    if (touched.size > MAX_TOUCHED) {
      out.push({
        rule: 'C5',
        message: `This plan touches ${touched.size} resources; at most ${MAX_TOUCHED} are allowed in one plan.`,
      });
    }
    if (destructive.length > MAX_DESTRUCTIVE) {
      out.push({
        rule: 'C5',
        message: `This plan has ${destructive.length} destructive actions (${destructive.map(describeOp).join('; ')}); at most ${MAX_DESTRUCTIVE} are allowed in one plan.`,
      });
    }
    return out;
  },
};
