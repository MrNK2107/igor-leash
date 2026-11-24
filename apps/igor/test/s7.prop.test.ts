import { describe, it } from 'vitest';
import { s7 } from '../src/domain/rules/s7';
import { s7Violates } from './oracles';
import { checkRule, expectBalancedTraces, type RuleCase } from './ruleHarness';

const CASES: RuleCase[] = [{ focus: 'charger' }, { focus: 'any' }];
describe('S7 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s7, s7Violates, c, 400);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s7Violates, CASES[0]!);
  });
});
