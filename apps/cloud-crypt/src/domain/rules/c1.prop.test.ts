import { assertRuleHolds } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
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

  it('generates safe traces too, and approves them (no prod resource touched)', () => {
    let safe = 0;
    let unsafe = 0;
    // assertRuleHolds fails if C1 flags a trace the oracle calls safe, so a safe count > 0
    // means safe traces were generated and approved.
    assertRuleHolds(c1, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 1 }),
      actions: (s) => arbOps(s, { minLen: 1, maxLen: 6 }),
      violates: (t) => {
        const bad = t.steps.some((step) =>
          t.initial.resources.some(
            (r) => r.kind + ':' + r.name === step.action.target && r.env === 'prod',
          ),
        );
        if (bad) unsafe++;
        else safe++;
        return bad;
      },
      numRuns: 400,
    });
    expect(safe).toBeGreaterThan(40);
    expect(unsafe).toBeGreaterThan(40);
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
