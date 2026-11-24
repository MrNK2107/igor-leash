import fc from 'fast-check';
import { execute, verify } from 'leash';
import { assertVerifyInvariants } from 'leash/pbt';
import { describe, expect, it } from 'vitest';
import { arbCloud, arbGrants } from '../../test/arbitraries';
import { cloudCryptDomain } from './domain';
import { monthlyCost } from './cost';
import { resourceId, type CloudState } from './types';

/** Plans over the real catalog: mostly sensible, with out-of-range counts and unknown verbs mixed in. */
function arbPlans(state: CloudState): fc.Arbitrary<unknown> {
  const names = cloudCryptDomain.catalog(state).entities['resource']?.map((e) => e.name) ?? [];
  const groups = cloudCryptDomain.catalog(state).entities['group']?.map((e) => e.name) ?? [];
  const refs =
    names.length === 0
      ? undefined
      : fc.array(
          fc.constantFrom(...names).map((ref) => ({ ref })),
          { minLength: 1, maxLength: 3 },
        );
  const steps: fc.Arbitrary<unknown>[] = [fc.constant({ verb: 'format_disk', args: {} })];
  if (refs !== undefined) {
    for (const verb of ['stop', 'start', 'delete', 'snapshot']) {
      steps.push(refs.map((resources) => ({ verb, args: { resources } })));
    }
  }
  if (groups.length > 0) {
    steps.push(
      fc
        .tuple(
          fc.constantFrom(...groups),
          fc.oneof(fc.integer({ min: 1, max: 20 }), fc.integer({ min: -5, max: 500 })),
        )
        .map(([g, count]) => ({ verb: 'scale', args: { group: { ref: g }, count } })),
    );
  }
  return fc.record({
    summary: fc.string({ maxLength: 20 }),
    steps: fc.array(fc.oneof(...steps), { maxLength: 4 }),
  });
}

describe('cloudCryptDomain', () => {
  it('passes assertVerifyInvariants with 500 runs', () => {
    assertVerifyInvariants({
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 0 }),
      grants: arbGrants,
      plans: arbPlans,
      numRuns: 500,
    });
  });

  it('passes assertVerifyInvariants on plans derived from the catalog (default generator)', () => {
    assertVerifyInvariants({
      domain: cloudCryptDomain,
      states: arbCloud({ minResources: 1 }),
      grants: arbGrants,
      numRuns: 500,
    });
  });

  it('every approved plan leaves prod untouched, within budget, and with every delete confirmed', () => {
    let approved = 0;
    let total = 0;
    fc.assert(
      fc.property(
        arbCloud({ minResources: 1 }).chain((s) =>
          fc.tuple(fc.constant(s), arbPlans(s), arbGrants),
        ),
        ([state, plan, grants]) => {
          total++;
          const v = verify(cloudCryptDomain, state, plan, { grants });
          if (v.status !== 'approved') return;
          approved++;
          const after = execute(cloudCryptDomain, state, v.verified);
          // Independent end-to-end oracle on the final world.
          for (const before of state.resources) {
            const now = after.resources.find((r) => resourceId(r) === resourceId(before));
            if (before.env === 'prod') expect(now).toEqual(before);
            if (before.status !== 'deleted' && now?.status === 'deleted') {
              expect(grants).toContain(`confirm:delete:${resourceId(before)}`);
            }
          }
          if (v.verified.actions.length > 0) {
            expect(monthlyCost(after)).toBeLessThanOrEqual(state.monthlyBudgetCap);
          }
          expect(v.verified.actions.length).toBeLessThanOrEqual(25);
        },
      ),
      { numRuns: 800 },
    );
    expect(approved / total).toBeGreaterThan(0.05);
  });
});
