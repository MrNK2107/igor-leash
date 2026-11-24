import { describe, it } from 'vitest';
import { s8 } from '../src/domain/rules/s8';
import { s8Violates } from './oracles';
import { checkRule, expectBalancedTraces, type RuleCase } from './ruleHarness';

// Second case declares no goals, so only the length limit can make S8 fire there.
const CASES: RuleCase[] = [
  { focus: 'any', ticks: { long: true, min: 1, max: 6 } },
  { focus: 'any', ticks: { long: true, min: 1, max: 6, noGoals: true } },
];
describe('S8 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s8, s8Violates, c, 400);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    for (const c of CASES) expectBalancedTraces(s8Violates, c);
  });
});
