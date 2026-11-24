import { perStep, type Rule } from 'leash';
import { findResource, labelOfTarget } from '../names';
import type { CloudState, Op } from '../types';

/** C1: never touch a resource with `env: prod`, whatever the op. */
export const c1: Rule<CloudState, Op> = perStep<CloudState, Op>(
  'C1',
  'Never touch a production resource (any action, including snapshot and start).',
  (prev, op) =>
    findResource(prev, op.target)?.env === 'prod'
      ? [
          {
            rule: 'C1',
            subject: op.target,
            message: `Cannot ${op.op} ${labelOfTarget(op.target)}: it is a production resource and production is never touched.`,
          },
        ]
      : [],
);
