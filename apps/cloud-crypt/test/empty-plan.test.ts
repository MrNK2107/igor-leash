// Audit concern 7: pin the verdict for a plan with no steps. Every Cloud Crypt rule looks at
// steps, so with none to look at they all pass, whatever the starting world (even one already
// over its budget cap). Approving "do nothing" is safe: nothing changes.
import * as fc from 'fast-check';
import { replay, verify, type Plan } from 'leash';
import { describe, expect, it } from 'vitest';
import { cloudCryptDomain } from '../src/domain/index';
import { seedWorld } from '../src/domain/world';
import { arbCloud } from './arbitraries';

const EMPTY: Plan = { summary: 'Do nothing.', steps: [] };

describe('Cloud Crypt: empty plan', () => {
  it('is approved from the seed world, with no actions and every rule clean', () => {
    const world = seedWorld();
    const v = verify(cloudCryptDomain, world, EMPTY);
    expect(v.status).toBe('approved');
    if (v.status !== 'approved') return;
    expect(v.verified.actions).toEqual([]);
    const trace = replay(cloudCryptDomain, world, v.verified);
    expect(trace.steps).toEqual([]);
    for (const rule of cloudCryptDomain.rules) expect(rule.check(trace)).toEqual([]);
  });

  it('is approved from random worlds, with every rule clean', () => {
    fc.assert(
      fc.property(arbCloud({ minResources: 0 }), (world) => {
        const v = verify(cloudCryptDomain, world, EMPTY);
        expect(v.status).toBe('approved');
        const trace = { initial: world, steps: [], grants: new Set<string>() };
        for (const rule of cloudCryptDomain.rules) expect(rule.check(trace)).toEqual([]);
      }),
      { numRuns: 100, seed: 20261201 },
    );
  });
});
