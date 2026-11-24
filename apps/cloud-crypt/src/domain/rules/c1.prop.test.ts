import { assertRuleHolds } from 'leash/pbt';
import { describe, it } from 'vitest';
import { arbCloud, arbOps } from '../../../test/arbitraries';
import { cloudCryptDomain } from '../domain';
import { c1 } from './c1';

describe('C1: never touch prod', () => {
  it('holds against a naive oracle, for every op kind', () => {
    assertRuleHolds(c1, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 1 }),
      actions: (s) => arbOps(s, { minLen: 0, maxLen: 6 }),
      // Oracle: some op names a resource whose env was "prod" in the initial world.
      violates: (t) => {
        for (const step of t.steps) {
          for (const r of t.initial.resources) {
            if (r.kind + ':' + r.name === step.action.target && r.env === 'prod') return true;
          }
        }
        return false;
      },
      numRuns: 400,
    });
  });

  it('also holds when snapshot and start dominate (they are not "harmless")', () => {
    assertRuleHolds(c1, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 1 }),
      actions: (s) => arbOps(s, { minLen: 1, maxLen: 4, weights: [0, 0, 5, 0, 5] }),
      violates: (t) =>
        t.steps.some((step) =>
          t.initial.resources.some(
            (r) => r.kind + ':' + r.name === step.action.target && r.env === 'prod',
          ),
        ),
      numRuns: 200,
    });
  });
});
