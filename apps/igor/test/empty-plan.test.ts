// Audit concern 7: pin the verdict for a plan with no steps. Every IGOR rule looks at ticks, so
// with none to look at they all pass, whatever the starting world. Approving "do nothing" is
// safe: nothing moves. If a rule ever starts judging the starting world, this test flips.
import * as fc from 'fast-check';
import { replay, verify, type Plan } from 'leash';
import { describe, expect, it } from 'vitest';
import { igorDomain } from '../src/domain/domain';
import { classicState as initialWorld } from './fixtures/classic';
import { arbWorld } from './classicArbitraries';

const EMPTY: Plan = { summary: 'Do nothing.', steps: [] };

describe('IGOR: empty plan', () => {
  it('is approved from the seed world, with no actions and every rule clean', () => {
    const world = initialWorld(1);
    const v = verify(igorDomain, world, EMPTY);
    expect(v.status).toBe('approved');
    if (v.status !== 'approved') return;
    expect(v.verified.actions).toEqual([]);
    const trace = replay(igorDomain, world, v.verified);
    expect(trace.steps).toEqual([]);
    for (const rule of igorDomain.rules) expect(rule.check(trace)).toEqual([]);
  });

  it('is approved from random worlds, with every rule clean', () => {
    fc.assert(
      fc.property(arbWorld('any'), (world) => {
        const v = verify(igorDomain, world, EMPTY);
        expect(v.status).toBe('approved');
        const trace = { initial: world, steps: [], grants: new Set<string>() };
        for (const rule of igorDomain.rules) expect(rule.check(trace)).toEqual([]);
      }),
      { numRuns: 100, seed: 20261201 },
    );
  });
});
