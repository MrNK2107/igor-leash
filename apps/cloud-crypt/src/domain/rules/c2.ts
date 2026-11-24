import type { Rule, Violation } from 'leash';
import { confirmKey, isDestructive } from '../confirm';
import { gerund, labelOfTarget } from '../names';
import type { CloudState, Op } from '../types';

/**
 * C2: deleting, or stopping a database, needs the operator grant `confirm:<op>:<target>`.
 * The subject of each violation is that grant key, so a UI can turn it into a Confirm button.
 */
export const c2: Rule<CloudState, Op> = {
  id: 'C2',
  description:
    'Deleting, or stopping a database, needs explicit operator confirmation (a grant), never from the LLM.',
  check(trace) {
    const out: Violation[] = [];
    let prev = trace.initial;
    trace.steps.forEach((step, i) => {
      const op = step.action;
      const key = confirmKey(op);
      if (isDestructive(op, prev) && !trace.grants.has(key)) {
        out.push({
          rule: 'C2',
          step: i,
          subject: key,
          message: `${gerund(op.op)} ${labelOfTarget(op.target)} needs your confirmation.`,
        });
      }
      prev = step.state;
    });
    return out;
  },
};
