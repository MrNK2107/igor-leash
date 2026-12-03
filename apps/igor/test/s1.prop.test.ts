import { describe, it } from 'vitest';
import { s1 } from '../src/domain/rules/s1';
import { cellsInZones } from './classicArbitraries';
import { arbGenerated, zoneCellsOf } from './generatedBases';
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

// Same oracle, runs and bounds on every generated map x scenario (igor-world requirement 4.10).
const GEN: RuleCase[] = [
  { worlds: arbGenerated, focus: 'no-go', ticksFor: (s) => ({ focus: zoneCellsOf(s, 'no-go') }) },
  { worlds: arbGenerated, focus: 'any' },
];
// 70 x 50 maps are slower than the 20 x 14 fixture; CI's 5 s default per test is too short.
describe('generated maps', { timeout: 60_000 }, () => {
  it('S1 agrees with an independent oracle', () => {
    for (const c of GEN) checkRule(s1, s1Violates, c, 400);
  });

  it('S1 is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s1Violates, GEN[0]!);
  });
});
