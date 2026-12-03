import { describe, expect, it } from 'vitest';
import { s5 } from '../src/domain/rules/s5';
import { cellsInZones } from './classicArbitraries';
import { arbGenerated, zoneCellsOf } from './generatedBases';
import { counting, s5LimitHits } from './limitCounters';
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

  it('reaches both exact limits: 2 cells outside slow zones, 1 cell in them', () => {
    const o = counting(s5Violates, s5LimitHits);
    for (const c of CASES) checkRule(s5, o.violates, c, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s5Violates, CASES[0]!);
  });
});

// Same oracle, runs and bounds on every generated map x scenario (igor-world requirement 4.10).
const GEN: RuleCase[] = [
  { worlds: arbGenerated, focus: 'slow', ticksFor: (s) => ({ focus: zoneCellsOf(s, 'slow') }) },
  { worlds: arbGenerated, focus: 'any' },
];
// 70 x 50 maps are slower than the 20 x 14 fixture; CI's 5 s default per test is too short.
describe('generated maps', { timeout: 60_000 }, () => {
  it('S5 agrees with an independent oracle', () => {
    for (const c of GEN) checkRule(s5, s5Violates, c, 400);
  });

  it('S5 reaches both exact limits: 2 cells outside slow zones, 1 cell in them', () => {
    const o = counting(s5Violates, s5LimitHits);
    for (const c of GEN) checkRule(s5, o.violates, c, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('S5 is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s5Violates, GEN[0]!);
  });
});
