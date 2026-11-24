import { describe, it } from 'vitest';
import { s4 } from '../src/domain/rules/s4';
import { s4Violates } from './oracles';
import { checkRule, expectBalancedTraces, type RuleCase } from './ruleHarness';

const CASES: RuleCase[] = [{ focus: 'any' }, { focus: 'cluster', ticks: { max: 4 } }];
describe('S4 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s4, s4Violates, c, 400);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s4Violates, CASES[0]!);
  });
});
