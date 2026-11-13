// Test fixture only: ready-made configs over the toy counter domain.
import * as fc from 'fast-check';
import type { Rule, Trace } from '../../src/core/index';
import {
  CAP,
  UNLUCKY,
  UNLUCKY_GRANT,
  capRule,
  makeCounterDomain,
  unluckyRule,
  type CounterAction,
  type CounterState,
} from './counter';
import type { RuleHoldsConfig } from '../../src/pbt/assertRuleHolds';

export type CounterRule = Rule<CounterState, CounterAction>;
export type CounterTrace = Trace<CounterState, CounterAction>;
export const domain = makeCounterDomain();

/** Naive oracle for L1, written without sharing anything with capRule. */
export function capOracle(t: CounterTrace): boolean {
  for (let i = 0; i < t.steps.length; i++) {
    if ((t.steps[i] as { state: CounterState }).state.n > CAP) return true;
  }
  return false;
}

/** Naive oracle for L2. */
export function unluckyOracle(t: CounterTrace): boolean {
  let granted = false;
  for (const g of t.grants) if (g === UNLUCKY_GRANT) granted = true;
  if (granted) return false;
  for (let i = 0; i < t.steps.length; i++) {
    if ((t.steps[i] as { state: CounterState }).state.n === UNLUCKY) return true;
  }
  return false;
}

/** Generators that often cross the cap. */
export function capConfig(): RuleHoldsConfig<CounterState, CounterAction> {
  return {
    domain,
    states: fc.record({ n: fc.integer({ min: 30, max: 60 }) }),
    actions: () => fc.array(fc.record({ by: fc.integer({ min: -10, max: 20 }) }), { maxLength: 6 }),
    violates: capOracle,
  };
}

/** Generators that often land on 13, with and without the grant. */
export function unluckyConfig(): RuleHoldsConfig<CounterState, CounterAction> {
  return {
    domain,
    states: fc.record({ n: fc.integer({ min: 0, max: 30 }) }),
    actions: () => fc.array(fc.record({ by: fc.integer({ min: -6, max: 6 }) }), { maxLength: 8 }),
    grants: fc.constantFrom<readonly string[]>([], [UNLUCKY_GRANT]),
    violates: unluckyOracle,
  };
}

export { CAP, capRule, unluckyRule };
