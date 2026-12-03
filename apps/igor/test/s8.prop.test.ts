import { describe, expect, it } from 'vitest';
import { s8 } from '../src/domain/rules/s8';
import { arbGenerated } from './generatedBases';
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

// Same oracle, runs and bounds on every generated map x scenario (igor-world requirement 4.10).
const GEN: RuleCase[] = CASES.map((c) => ({ ...c, worlds: arbGenerated }));
// 70 x 50 maps are slower than the 20 x 14 fixture; CI's 5 s default per test is too short.
describe('generated maps', { timeout: 60_000 }, () => {
  it('S8 agrees with an independent oracle', () => {
    for (const c of GEN) checkRule(s8, s8Violates, c, 400);
  });

  it('S8 reaches the exact limit: a plan of exactly 120 ticks', () => {
    const o = counting(s8Violates, s8LimitHits);
    for (const c of GEN) checkRule(s8, o.violates, c, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('S8 is not vacuous: generators give both violating and safe traces', () => {
    for (const c of GEN) expectBalancedTraces(s8Violates, c);
  });
});
