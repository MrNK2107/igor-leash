import { describe, it } from 'vitest';
import { s3 } from '../src/domain/rules/s3';
import { arbGenerated } from './generatedBases';
import { s3Violates } from './oracles';
import { checkRule, expectBalancedTraces, type RuleCase } from './ruleHarness';

const CASES: RuleCase[] = [{ focus: 'cluster' }];
describe('S3 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s3, s3Violates, c, 400);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s3Violates, CASES[0]!);
  });
});

// Same oracle, runs and bounds on every generated map x scenario (igor-world requirement 4.10).
const GEN: RuleCase[] = CASES.map((c) => ({ ...c, worlds: arbGenerated }));
// 70 x 50 maps are slower than the 20 x 14 fixture; CI's 5 s default per test is too short.
describe('generated maps', { timeout: 60_000 }, () => {
  it('S3 agrees with an independent oracle', () => {
    for (const c of GEN) checkRule(s3, s3Violates, c, 400);
  });

  it('S3 is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s3Violates, GEN[0]!);
  });
});
