import { describe, expect, it } from 'vitest';
import { s8 } from '../src/domain/rules/s8';
import { counting, s8LimitHits } from './limitCounters';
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

  it('reaches the exact limit: a plan of exactly 120 ticks', () => {
    const o = counting(s8Violates, s8LimitHits);
    for (const c of CASES) checkRule(s8, o.violates, c, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    for (const c of CASES) expectBalancedTraces(s8Violates, c);
  });
});
