import { describe, it } from 'vitest';
import { s2 } from '../src/domain/rules/s2';
import { s2Violates } from './oracles';
import { checkRule, expectBalancedTraces, type RuleCase } from './ruleHarness';

const CASES: RuleCase[] = [{ focus: 'cluster' }, { focus: 'any', ticks: { min: 2, max: 8 } }];
describe('S2 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s2, s2Violates, c, 400);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s2Violates, CASES[0]!);
  });
});
