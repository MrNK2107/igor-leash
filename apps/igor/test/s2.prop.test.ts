import { describe, it } from 'vitest';
import { s2 } from '../src/domain/rules/s2';
import { arbGenerated } from './generatedBases';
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

// Same oracle, runs and bounds on every generated map x scenario (igor-world requirement 4.10).
// Second case: 'region' instead of 'any', so robots start at the classic floor's density
// somewhere on the 70 x 50 map (anywhere-at-random almost never puts two robots in reach).
const GEN: RuleCase[] = [
  { worlds: arbGenerated, focus: 'cluster' },
  { worlds: arbGenerated, focus: 'region', ticks: { min: 2, max: 8 } },
];
// 70 x 50 maps are slower than the 20 x 14 fixture; CI's 5 s default per test is too short.
describe('generated maps', { timeout: 60_000 }, () => {
  it('S2 agrees with an independent oracle', () => {
    for (const c of GEN) checkRule(s2, s2Violates, c, 400);
  });

  it('S2 is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s2Violates, GEN[0]!);
  });
});
