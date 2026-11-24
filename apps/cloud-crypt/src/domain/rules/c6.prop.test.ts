import { assertRuleHolds } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
import { arbCloud, arbOps } from '../../../test/arbitraries';
import { cloudCryptDomain } from '../domain';
import { c6 } from './c6';

describe('C6: bounded plan length', () => {
  it('holds against a naive oracle: more than 25 ops is rejected, 25 is fine', () => {
    let violating = 0;
    let safe = 0;
    let exactlyAtLimit = 0;
    assertRuleHolds(c6, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 1 }),
      actions: (s) => arbOps(s, { minLen: 0, maxLen: 40, weights: [3, 1, 1, 1, 3] }),
      violates: (t) => {
        const n = t.steps.length;
        if (n === 25) exactlyAtLimit++;
        const bad = n > 25;
        if (bad) violating++;
        else safe++;
        return bad;
      },
      numRuns: 400,
      minViolatingRatio: 0.2,
    });
    expect(safe / (safe + violating)).toBeGreaterThan(0.2);
    expect(exactlyAtLimit).toBeGreaterThan(0);
  });
});
