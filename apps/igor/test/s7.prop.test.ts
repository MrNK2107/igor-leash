import { describe, expect, it } from 'vitest';
import { s7 } from '../src/domain/rules/s7';
import { counting, s7LimitHits } from './limitCounters';
import { s7Violates } from './oracles';
import { checkRule, expectBalancedTraces, type RuleCase } from './ruleHarness';

const CASES: RuleCase[] = [{ focus: 'charger' }, { focus: 'any' }];
describe('S7 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s7, s7Violates, c, 400);
  });

  it('reaches the exact limit: battery equal to the way back plus the reserve', () => {
    const o = counting(s7Violates, s7LimitHits);
    for (const c of CASES) checkRule(s7, o.violates, c, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s7Violates, CASES[0]!);
  });
});
