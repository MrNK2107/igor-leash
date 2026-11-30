import { assertRuleHolds } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
import { arbCloud, arbOps } from '../../../test/arbitraries';
import { cloudCryptDomain } from '../domain';
import { c5 } from './c5';

describe('C5: blast radius', () => {
  it('holds against a naive oracle: more than 5 distinct resources or more than 2 destructive ops', () => {
    let violating = 0;
    let safe = 0;
    let exactTouched = 0;
    let exactDestructive = 0;
    assertRuleHolds(c5, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 2, maxResources: 9 }),
      actions: (s) => arbOps(s, { minLen: 0, maxLen: 9 }),
      violates: (t) => {
        const targets: string[] = [];
        let destructive = 0;
        for (const step of t.steps) {
          const a = step.action;
          if (!targets.includes(a.target)) targets.push(a.target);
          const kind = t.initial.resources.find((r) => r.kind + ':' + r.name === a.target)?.kind;
          if (a.op === 'delete' || (a.op === 'stop' && kind === 'database')) destructive++;
        }
        if (targets.length === 5) exactTouched++;
        if (destructive === 2) exactDestructive++;
        const bad = targets.length > 5 || destructive > 2;
        if (bad) violating++;
        else safe++;
        return bad;
      },
      numRuns: 600,
      minViolatingRatio: 0.2,
    });
    expect(safe / (safe + violating)).toBeGreaterThan(0.2);
    // The boundaries themselves (exactly N touched, exactly M destructive) must be generated.
    expect(exactTouched).toBeGreaterThan(0);
    expect(exactDestructive).toBeGreaterThan(0);
  });

  it('keeps the two limits independent: many touches without destructive ops, and the reverse', () => {
    let touchOnly = 0;
    let destructiveOnly = 0;
    assertRuleHolds(c5, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 2, maxResources: 9 }),
      actions: (s) => arbOps(s, { minLen: 0, maxLen: 9, weights: [2, 0, 1, 2, 2] }),
      violates: (t) => {
        const distinct = new Set(t.steps.map((s) => s.action.target)).size;
        const destructive = t.steps.filter((s) => s.action.op === 'delete').length;
        if (distinct > 5 && destructive <= 2) touchOnly++;
        if (distinct <= 5 && destructive > 2) destructiveOnly++;
        return distinct > 5 || destructive > 2;
      },
      numRuns: 600,
    });
    expect(touchOnly).toBeGreaterThan(5);
    expect(destructiveOnly).toBeGreaterThan(5);
  });
});
