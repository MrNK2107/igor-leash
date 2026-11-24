import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { arbCloud, arbOps } from '../../test/arbitraries';
import { apply } from './apply';
import { monthlyCost } from './cost';
import { resourceId } from './types';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('apply properties', () => {
  const cases = arbCloud({ minResources: 1 }).chain((state) =>
    fc.tuple(fc.constant(state), arbOps(state, { minLen: 1, maxLen: 6 })),
  );

  it('is pure and deterministic: equal inputs give equal outputs and inputs are never mutated', () => {
    fc.assert(
      fc.property(cases, ([state, ops]) => {
        const frozen = clone(state);
        let a = state;
        let b = clone(state);
        for (const op of ops) {
          a = apply(a, op);
          b = apply(b, clone(op));
        }
        expect(a).toEqual(b);
        expect(state).toEqual(frozen);
      }),
      { numRuns: 300 },
    );
  });

  it('only ever changes the target, never adds or removes resources', () => {
    fc.assert(
      fc.property(cases, ([state, ops]) => {
        let current = state;
        for (const op of ops) {
          const next = apply(current, op);
          expect(next.resources.map(resourceId)).toEqual(current.resources.map(resourceId));
          next.resources.forEach((r, i) => {
            if (resourceId(r) !== op.target) expect(r).toBe(current.resources[i]);
          });
          expect(next.monthlyBudgetCap).toBe(state.monthlyBudgetCap);
          current = next;
        }
      }),
      { numRuns: 300 },
    );
  });

  it('never makes a deleted resource come back, and deleting never raises cost', () => {
    fc.assert(
      fc.property(cases, ([state, ops]) => {
        let current = state;
        for (const op of ops) {
          const before = current.resources.filter((r) => r.status === 'deleted').map(resourceId);
          const next = apply(current, op);
          for (const id of before) {
            expect(next.resources.find((r) => resourceId(r) === id)?.status).toBe('deleted');
          }
          if (op.op === 'delete') {
            expect(monthlyCost(next)).toBeLessThanOrEqual(monthlyCost(current));
          }
          current = next;
        }
      }),
      { numRuns: 300 },
    );
  });
});
