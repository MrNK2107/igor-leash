import fc from 'fast-check';
import type { Trace } from 'leash';
import { assertRuleHolds } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
import { arbCloud, arbOps } from '../../../test/arbitraries';
import { cloudCryptDomain } from '../domain';
import type { CloudState, Op } from '../types';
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

  // Audit concern 4: cost == cap must be reached on purpose, not by chance.
  it('approves a plan whose cost lands exactly on the cap, rejects it one dollar lower', () => {
    let equalCases = 0;
    let rejectedCases = 0;
    fc.assert(
      fc.property(
        arbCloud({ minResources: 1 }).chain((s) =>
          fc.tuple(fc.constant(s), arbOps(s, { minLen: 1, maxLen: 6 })),
        ),
        ([state, ops]) => {
          let cur = state;
          const steps: { action: Op; state: CloudState }[] = [];
          for (const action of ops) {
            cur = cloudCryptDomain.apply(cur, action);
            steps.push({ action, state: cur });
          }
          const peak = Math.max(...steps.map((s) => recomputedCost(s.state)));
          const at = (cap: number): Trace<CloudState, Op> => ({
            initial: state,
            steps: steps.map((s) => ({
              action: s.action,
              state: { ...s.state, monthlyBudgetCap: cap },
            })),
            grants: new Set(),
          });
          // Cap equal to the highest projected cost of the plan: approved by C3.
          equalCases++;
          expect(c3.check(at(peak))).toEqual([]);
          // One dollar less (the smallest step of whole-dollar costs): rejected.
          if (peak >= 1) {
            rejectedCases++;
            const v = c3.check(at(peak - 1));
            expect(v.length).toBeGreaterThan(0);
            expect(v.every((x) => x.rule === 'C3')).toBe(true);
          }
        },
      ),
      { numRuns: 300, seed: 20261201 },
    );
    expect(equalCases).toBeGreaterThan(100);
    expect(rejectedCases).toBeGreaterThan(50);
  });
});
