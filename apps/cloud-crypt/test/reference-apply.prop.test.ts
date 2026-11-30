import { createRng } from 'leash';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { apply, compile, monthlyCost, resourceId, seedWorld } from '../src/domain/index';
import type { CloudState, Op } from '../src/domain/types';
import { cloudCryptScripts } from '../src/scripted/scripts';
import { arbCloud, arbOps } from './arbitraries';
import { refCost, refRun, refStart } from './reference-apply';

const SEED = 20261201;

interface Counts {
  ops: number;
  delete: number;
  stop: number;
  start: number;
  scale: number;
  snapshot: number;
  statusChanges: number;
}
const newCounts = (): Counts => ({
  ops: 0,
  delete: 0,
  stop: 0,
  start: 0,
  scale: 0,
  snapshot: 0,
  statusChanges: 0,
});

/** Compares the domain's `apply` with the reference after every op. */
function compareRun(world: CloudState, ops: readonly Op[], counts: Counts): void {
  expect(refCost(refStart(world))).toBe(monthlyCost(world));
  const ref = refRun(world, ops);
  let cur = world;
  ops.forEach((op, i) => {
    const prev = cur;
    cur = apply(prev, op);
    const r = ref[i]!;
    expect(cur.resources.map((x) => [resourceId(x), x.status])).toEqual(
      r.map((x) => [x.id, x.status]),
    );
    expect(cur.resources.map((x) => (x.kind === 'instance-group' ? x.count : 0))).toEqual(
      r.map((x) => x.count),
    );
    expect(monthlyCost(cur)).toBe(refCost(r));
    counts.ops++;
    counts[op.op]++;
    cur.resources.forEach((x, k) => {
      if (x.status !== prev.resources[k]!.status) counts.statusChanges++;
    });
  });
}

const arbCase = (weights?: readonly [number, number, number, number, number]) =>
  arbCloud({ maxResources: 8 }).chain((state) =>
    fc.tuple(fc.constant(state), arbOps(state, { minLen: 1, maxLen: 10, weights })),
  );

describe('reference simulator agrees with apply (rule-audit concern 9)', () => {
  it('random worlds and op lists: status, instance count, projected monthly cost', () => {
    const total = newCounts();
    let cases = 0;
    for (const arb of [arbCase(), arbCase([1, 3, 3, 1, 1]), arbCase([4, 1, 1, 1, 3])]) {
      fc.assert(
        fc.property(arb, ([world, ops]) => {
          compareRun(world, ops, total);
          cases++;
        }),
        { numRuns: 300, seed: SEED },
      );
    }
    expect(cases).toBe(900);
    expect(total.delete).toBeGreaterThan(0);
    expect(total.stop).toBeGreaterThan(0);
    expect(total.start).toBeGreaterThan(0);
    expect(total.scale).toBeGreaterThan(0);
    expect(total.snapshot).toBeGreaterThan(0);
    expect(total.statusChanges).toBeGreaterThan(100);
  });

  it('every scripted demo plan, compiled from the seed world', () => {
    const total = newCounts();
    let compiled = 0;
    for (const script of cloudCryptScripts) {
      const world = seedWorld();
      const r = compile(script.plan, world, { rng: createRng(1), grants: new Set() });
      if (!r.ok) continue;
      compiled++;
      compareRun(world, r.value, total);
    }
    expect(compiled).toBeGreaterThanOrEqual(6);
    expect(total.scale).toBeGreaterThan(0);
    expect(total.delete).toBeGreaterThan(0);
    expect(total.stop).toBeGreaterThan(0);
    expect(total.snapshot).toBeGreaterThan(0);
  });
});
