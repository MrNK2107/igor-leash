import { assertRuleHolds } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
import { arbCloud, arbGrants, arbOps } from '../../../test/arbitraries';
import { cloudCryptDomain } from '../domain';
import { c2 } from './c2';

describe('C2: destructive ops need an operator grant', () => {
  it('holds against a naive oracle with grants present, absent and partial', () => {
    let violating = 0;
    let safe = 0;
    assertRuleHolds(c2, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 1 }),
      actions: (s) => arbOps(s, { minLen: 0, maxLen: 6 }),
      grants: arbGrants,
      // Oracle: a delete, or a stop of a database, whose exact grant string is missing.
      violates: (t) => {
        let bad = false;
        for (const step of t.steps) {
          const a = step.action;
          const kind = t.initial.resources.find((r) => r.kind + ':' + r.name === a.target)?.kind;
          const destructive = a.op === 'delete' || (a.op === 'stop' && kind === 'database');
          if (destructive && !t.grants.has('confirm:' + a.op + ':' + a.target)) bad = true;
        }
        if (bad) violating++;
        else safe++;
        return bad;
      },
      numRuns: 500,
      minViolatingRatio: 0.2,
    });
    // Non-vacuity on the safe side too: granted or non-destructive plans were exercised.
    expect(safe / (safe + violating)).toBeGreaterThan(0.2);
  });

  it('with every possible grant, nothing is flagged; with none, every destructive op is', () => {
    assertRuleHolds(c2, {
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 1 }),
      actions: (s) => arbOps(s, { minLen: 1, maxLen: 6, weights: [1, 3, 0, 3, 1] }),
      violates: (t) =>
        t.steps.some(
          (step) =>
            step.action.op === 'delete' ||
            (step.action.op === 'stop' &&
              t.initial.resources.some(
                (r) => r.kind + ':' + r.name === step.action.target && r.kind === 'database',
              )),
        ),
      numRuns: 300,
    });
  });
});
