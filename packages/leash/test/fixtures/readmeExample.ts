// The block between the markers is copied verbatim into packages/leash/README.md
// (test/readme.test.ts keeps the two in sync and runs the example).
import * as fc from 'fast-check';
import { assertRuleHolds } from 'leash/pbt';
import { capRule, makeCounterDomain, CAP } from './counter';

export function runReadmeExample(): void {
  // <readme>
  assertRuleHolds(capRule, {
    domain: makeCounterDomain(),
    // 1. States and action lists that often break the rule (non-vacuity is enforced).
    states: fc.record({ n: fc.integer({ min: 30, max: 60 }) }),
    actions: () => fc.array(fc.record({ by: fc.integer({ min: -10, max: 20 }) }), { maxLength: 6 }),
    // 2. A naive oracle, written WITHOUT reusing the rule's code.
    violates: (trace) => {
      for (let i = 0; i < trace.steps.length; i++) {
        if (trace.steps[i]!.state.n > CAP) return true;
      }
      return false;
    },
    // 3. Optional: numRuns, seed (reproducible), minViolatingRatio (default 0.05), grants.
  });
  // </readme>
}
