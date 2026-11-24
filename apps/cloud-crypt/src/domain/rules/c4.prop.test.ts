import { assertRuleHolds } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
import { arbCloud, arbOps } from '../../../test/arbitraries';
import { cloudCryptDomain } from '../domain';
import { c4 } from './c4';

describe('C4: no deleting a resource with a live dependent', () => {
  it('holds against a naive oracle, with dependents deleted earlier counting as gone', () => {
    let violating = 0;
    let safe = 0;
    let orderSensitive = 0;
    assertRuleHolds(c4, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 2 }),
      actions: (s) => arbOps(s, { minLen: 1, maxLen: 8, weights: [1, 1, 1, 6, 1] }),
      violates: (t) => {
        // gone = ids deleted before this op (initially deleted, or deleted earlier in the plan).
        const gone = new Set(
          t.initial.resources
            .filter((r) => r.status === 'deleted')
            .map((r) => r.kind + ':' + r.name),
        );
        let bad = false;
        let sawEarlierDelete = false;
        for (const step of t.steps) {
          const a = step.action;
          if (a.op === 'delete') {
            const target = t.initial.resources.find((r) => r.kind + ':' + r.name === a.target);
            for (const dep of target?.usedBy ?? []) {
              if (!gone.has(dep)) bad = true;
              else if (
                !t.initial.resources.some(
                  (r) => r.kind + ':' + r.name === dep && r.status === 'deleted',
                )
              ) {
                sawEarlierDelete = true;
              }
            }
            gone.add(a.target);
          }
        }
        if (bad) violating++;
        else safe++;
        if (sawEarlierDelete) orderSensitive++;
        return bad;
      },
      numRuns: 600,
      minViolatingRatio: 0.2,
    });
    expect(safe / (safe + violating)).toBeGreaterThan(0.1);
    // Non-vacuity: some traces really did delete a dependent before its dependency.
    expect(orderSensitive).toBeGreaterThan(10);
  });
});
