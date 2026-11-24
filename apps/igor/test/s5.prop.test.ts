import { describe, it } from 'vitest';
import { s5 } from '../src/domain/rules/s5';
import { cellsInZones } from './arbitraries';
import { s5Violates } from './oracles';
import { checkRule, expectBalancedTraces, type RuleCase } from './ruleHarness';

const CASES: RuleCase[] = [
  { focus: 'slow', ticks: { focus: cellsInZones('slow') } },
  { focus: 'any' },
];
describe('S5 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s5, s5Violates, c, 400);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s5Violates, CASES[0]!);
  });
});
