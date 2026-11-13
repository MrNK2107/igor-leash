// Test fixture only (not exported from index): a toy counter domain.
import { z } from 'zod';
import { perStep, type Domain, type Rule, type Violation } from '../domain';
import type { Catalog, Plan } from '../plan';
import { err, ok } from '../result';

export interface CounterState {
  n: number;
}
export interface CounterAction {
  by: number;
}

export const CAP = 50;
export const UNLUCKY = 13;
export const UNLUCKY_GRANT = 'allow:13';

export const counterCatalog: Catalog = {
  verbs: {
    add: { description: 'add to the counter', args: { amount: { kind: 'int', min: 0, max: 40 } } },
    reset: {
      description: 'reset a counter to zero',
      args: { who: { kind: 'ref', entity: 'counter' } },
    },
    boom: { description: 'compile always throws', args: {} },
  },
  entities: {
    counter: [
      { name: 'main', summary: 'the main counter' },
      { name: 'spare', summary: 'locked, cannot be bound' },
    ],
  },
};

/** L1: the counter never exceeds CAP. */
export const capRule: Rule<CounterState, CounterAction> = perStep(
  'L1',
  `counter never exceeds ${CAP}`,
  (_prev, _a, next) =>
    next.n > CAP
      ? [{ rule: 'L1', message: `Counter would reach ${next.n}, above the limit of ${CAP}.` }]
      : [],
);

/** L2: landing on 13 needs the operator grant. */
export const unluckyRule: Rule<CounterState, CounterAction> = {
  id: 'L2',
  description: `landing on ${UNLUCKY} needs the grant ${UNLUCKY_GRANT}`,
  check(trace) {
    const out: Violation[] = [];
    trace.steps.forEach((s, i) => {
      if (s.state.n === UNLUCKY && !trace.grants.has(UNLUCKY_GRANT)) {
        out.push({
          rule: 'L2',
          step: i,
          message: `Landing on ${UNLUCKY} needs your confirmation.`,
        });
      }
    });
    return out;
  },
};

export function makeCounterDomain(
  over: Partial<Domain<CounterState, CounterAction>> = {},
): Domain<CounterState, CounterAction> {
  return {
    id: 'counter',
    stateSchema: z.object({ n: z.number().int() }),
    actionSchema: z.object({ by: z.number().int() }),
    rules: [capRule, unluckyRule],
    catalog: () => counterCatalog,
    compile(plan: Plan, state: CounterState) {
      const actions: CounterAction[] = [];
      let n = state.n;
      for (const [i, step] of plan.steps.entries()) {
        if (step.verb === 'add') {
          const amount = step.args['amount'] as number;
          actions.push({ by: amount });
          n += amount;
        } else if (step.verb === 'reset') {
          const who = (step.args['who'] as { ref: string }).ref;
          if (who !== 'main') {
            return err([
              {
                rule: 'resolve',
                step: i,
                subject: who,
                message: `The counter "${who}" is locked and cannot be used.`,
              },
            ]);
          }
          actions.push({ by: -n });
          n = 0;
        } else {
          throw new Error(`cannot compile ${step.verb}`);
        }
      }
      return ok(actions);
    },
    apply: (s, a) => ({ n: s.n + a.by }),
    describeAction: (a) => `change the counter by ${a.by}`,
    ...over,
  };
}
