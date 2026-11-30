import fc from 'fast-check';
import type { Trace } from 'leash';
import { assertRuleHolds } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
import { ALL_CONFIRM_KEYS, arbCloud, arbGrants, arbOps } from '../../../test/arbitraries';
import { cloudCryptDomain } from '../domain';
import type { CloudState, Op } from '../types';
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

  it('with none of the grants, every destructive op is flagged', () => {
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

  it('with every possible grant, C2 approves, and the plans did contain destructive ops', () => {
    let destructiveOps = 0;
    fc.assert(
      fc.property(
        arbCloud({ minResources: 1 }).chain((s) =>
          fc.tuple(fc.constant(s), arbOps(s, { minLen: 1, maxLen: 6, weights: [1, 3, 0, 3, 1] })),
        ),
        ([state, ops]) => {
          let cur = state;
          const steps: { action: Op; state: CloudState }[] = [];
          for (const action of ops) {
            cur = cloudCryptDomain.apply(cur, action);
            steps.push({ action, state: cur });
          }
          const trace: Trace<CloudState, Op> = {
            initial: state,
            steps,
            grants: new Set(ALL_CONFIRM_KEYS),
          };
          for (const step of steps) {
            const kind = state.resources.find(
              (r) => r.kind + ':' + r.name === step.action.target,
            )?.kind;
            if (step.action.op === 'delete' || (step.action.op === 'stop' && kind === 'database'))
              destructiveOps++;
          }
          expect(c2.check(trace)).toEqual([]);
        },
      ),
      { numRuns: 300, seed: 20261201 },
    );
    expect(destructiveOps).toBeGreaterThan(100);
  });
});
