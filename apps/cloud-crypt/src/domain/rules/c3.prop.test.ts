import { assertRuleHolds } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
import { arbCloud, arbOps } from '../../../test/arbitraries';
import { cloudCryptDomain } from '../domain';
import type { CloudState } from '../types';
import { c3 } from './c3';

/** Naive, independent recomputation of the projected monthly cost. */
function recomputedCost(s: CloudState): number {
  let total = 0;
  for (const r of s.resources) {
    if (r.status === 'deleted') continue;
    const daily = r.kind === 'instance-group' ? r.costPerDay * r.count : r.costPerDay;
    if (r.status === 'running') total += Math.round(daily * 30);
    else if (r.kind === 'database') total += Math.round(daily * 0.2 * 30);
  }
  return total;
}

describe('C3: monthly budget cap, checked after every step', () => {
  it('holds against a recomputed cost, with caps near the real cost', () => {
    let violating = 0;
    let safe = 0;
    assertRuleHolds(c3, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 1 }),
      actions: (s) => arbOps(s, { minLen: 0, maxLen: 6 }),
      violates: (t) => {
        const bad = t.steps.some((step) => recomputedCost(step.state) > t.initial.monthlyBudgetCap);
        if (bad) violating++;
        else safe++;
        return bad;
      },
      numRuns: 500,
      minViolatingRatio: 0.2,
    });
    expect(safe / (safe + violating)).toBeGreaterThan(0.2);
  });

  it('flags a spike even when a later step brings the cost back under the cap', () => {
    assertRuleHolds(c3, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 1 }),
      // Scale up, then delete or scale back: only the per-step check catches the spike.
      actions: (s) => arbOps(s, { minLen: 2, maxLen: 6, weights: [4, 2, 0, 3, 0] }),
      violates: (t) =>
        t.steps.some((step) => recomputedCost(step.state) > t.initial.monthlyBudgetCap),
      numRuns: 300,
    });
  });
});
