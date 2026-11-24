import { describe, it } from 'vitest';
import { s3 } from '../src/domain/rules/s3';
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
