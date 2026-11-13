import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { makeCounterDomain } from '../../test/fixtures/counter';
import { arbPlanFor, assertVerifyInvariants } from './assertVerifyInvariants';
import { domain } from '../../test/fixtures/counterConfigs';

const states = fc.record({ n: fc.integer({ min: 0, max: 60 }) });

describe('assertVerifyInvariants', () => {
  it('passes on the toy domain with catalog-derived plans', () => {
    expect(() => assertVerifyInvariants({ domain, states })).not.toThrow();
  });

  it('passes with grants supplied', () => {
    expect(() =>
      assertVerifyInvariants({
        domain,
        states: fc.record({ n: fc.integer({ min: 0, max: 20 }) }),
        grants: fc.constantFrom<readonly string[]>([], ['allow:13']),
      }),
    ).not.toThrow();
  });

  it('actually generates both approved and rejected plans', () => {
    const plans = fc.sample(arbPlanFor(domain.catalog({ n: 0 })), { numRuns: 200, seed: 1 });
    const wellFormed = plans.filter(
      (p) => typeof p === 'object' && p !== null && 'steps' in p && 'summary' in p,
    );
    expect(wellFormed.length).toBeGreaterThan(100);
    expect(plans.length - wellFormed.length).toBeGreaterThan(5);
  });

  it('fails against a domain whose rule is nondeterministic', () => {
    let calls = 0;
    const flaky = makeCounterDomain({
      rules: [
        {
          id: 'F1',
          description: 'flaky',
          check: () => (++calls % 2 === 0 ? [{ rule: 'F1', message: 'Sometimes unhappy.' }] : []),
        },
      ],
    });
    expect(() => assertVerifyInvariants({ domain: flaky, states })).toThrow(
      /not deterministic|flags it on re-run/,
    );
  });

  it('fails against a domain whose apply is nondeterministic (replay differs from verify)', () => {
    let calls = 0;
    const drifting = makeCounterDomain({
      rules: [],
      apply: (s, a) => ({ n: s.n + a.by + (calls++ % 2) }),
    });
    expect(() => assertVerifyInvariants({ domain: drifting, states })).toThrow(
      /not deterministic|different states/,
    );
  });

  it('rejections from throwing compile/apply/rule do not count as failures (verify is total)', () => {
    const hostile = makeCounterDomain({
      apply: () => {
        throw new Error('apply always fails');
      },
    });
    expect(() => assertVerifyInvariants({ domain: hostile, states })).not.toThrow();
  });
});
