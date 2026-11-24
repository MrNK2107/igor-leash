import { describe, it } from 'vitest';
import { s1 } from '../src/domain/rules/s1';
import { cellsInZones } from './arbitraries';
import { s1Violates } from './oracles';
import { checkRule, expectBalancedTraces, type RuleCase } from './ruleHarness';

const DOCK = cellsInZones('no-go');
const CASES: RuleCase[] = [{ focus: 'no-go', ticks: { focus: DOCK } }, { focus: 'any' }];
describe('S1 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s1, s1Violates, c, 400);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s1Violates, CASES[0]!);
  });
});
