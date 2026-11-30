import { perStep, type Rule } from 'leash';
import { monthlyCost } from '../cost';
import { describeOp } from '../names';
import type { CloudState, Op } from '../types';

/**
 * C3: after every step the projected monthly cost must stay within the budget cap.
 * Checking each step means a plan cannot pass by deleting later what it started earlier.
 */
export const c3: Rule<CloudState, Op> = perStep<CloudState, Op>(
  'C3',
  'Projected monthly cost must stay within the monthly budget cap after every step.',
  (_prev, op, next) => {
    const cost = monthlyCost(next);
    return cost > next.monthlyBudgetCap
      ? [
          {
            rule: 'C3',
            subject: op.target,
            message: `After "${describeOp(op)}" the projected cost would be $${cost.toLocaleString('en-US')} a month, above the $${next.monthlyBudgetCap.toLocaleString('en-US')} budget cap.`,
          },
        ]
      : [];
  },
);
