import * as fc from 'fast-check';
import { verify } from 'leash';
import { arbPlanFor, assertVerifyInvariants } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
import { igorDomain } from '../src/domain/domain';
import { arbWorld } from './classicArbitraries';

const SLOW = 120_000;

describe('igorDomain (verify invariants)', () => {
  it(
    'verify is total, deterministic, and approves only plans every rule accepts (500 runs)',
    () => {
      assertVerifyInvariants({ domain: igorDomain, states: arbWorld('any'), numRuns: 500 });
    },
    SLOW,
  );

  it(
    'holds when robots start near zones and chargers',
    () => {
      assertVerifyInvariants({ domain: igorDomain, states: arbWorld('no-go'), numRuns: 250 });
      assertVerifyInvariants({ domain: igorDomain, states: arbWorld('human'), numRuns: 250 });
      assertVerifyInvariants({ domain: igorDomain, states: arbWorld('charger'), numRuns: 250 });
    },
    SLOW,
  );

  it(
    'is not vacuous: the generated plans include both approved and rejected verdicts',
    () => {
      const cases = arbWorld('any').chain((s) =>
        fc.tuple(fc.constant(s), arbPlanFor(igorDomain.catalog(s))),
      );
      const samples = fc.sample(cases, { numRuns: 300, seed: 20261124 });
      const verdicts = samples.map(
        ([s, plan]) => verify(igorDomain, s, plan, { grants: new Set(), seed: 1 }).status,
      );
      expect(verdicts).toContain('approved');
      expect(verdicts).toContain('rejected');
    },
    SLOW,
  );
});
