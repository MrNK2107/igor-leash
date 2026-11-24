// Test-only generators for Cloud Crypt property tests (fast-check is banned in runtime code).
import fc from 'fast-check';
import {
  ENVS,
  KINDS,
  STATUSES,
  monthlyCost,
  resourceId,
  type CloudState,
  type Kind,
  type Op,
  type Resource,
} from '../src/domain/index';

/** Resource names are always r0..r(N-1), so grant keys can be enumerated without the state. */
export const NAME_POOL = 10;
export const nameOf = (i: number): string => `r${i}`;

export interface ArbCloudOptions {
  minResources?: number;
  maxResources?: number;
  /** Chance (out of 10) that a resource is already deleted. */
  deletedTenths?: number;
}

const arbResourceFor = (i: number, deletedTenths: number): fc.Arbitrary<Resource> =>
  fc
    .record({
      kind: fc.constantFrom<Kind>(...KINDS),
      env: fc.constantFrom(...ENVS),
      ageDays: fc.integer({ min: 0, max: 1200 }),
      costPerDay: fc.integer({ min: 0, max: 25 }),
      count: fc.integer({ min: 0, max: 8 }),
      status: fc.oneof(
        {
          weight: 10 - deletedTenths,
          arbitrary: fc.constantFrom(...STATUSES.filter((s) => s !== 'deleted')),
        },
        { weight: deletedTenths, arbitrary: fc.constant('deleted' as const) },
      ),
    })
    .map((r): Resource => {
      const common = {
        name: nameOf(i),
        env: r.env,
        ageDays: r.ageDays,
        costPerDay: r.costPerDay,
        status: r.status,
        usedBy: [] as string[],
      };
      if (r.kind === 'instance-group') return { kind: 'instance-group', count: r.count, ...common };
      return { kind: r.kind, ...common };
    });

/** Random valid worlds: unique ids, dependents that exist, budget caps near the real cost. */
export function arbCloud(opts: ArbCloudOptions = {}): fc.Arbitrary<CloudState> {
  const min = opts.minResources ?? 1;
  const max = opts.maxResources ?? 8;
  const deleted = opts.deletedTenths ?? 1;
  return fc
    .integer({ min, max })
    .chain((n) =>
      fc.tuple(
        fc.tuple(...Array.from({ length: n }, (_, i) => arbResourceFor(i, deleted))),
        fc.array(fc.tuple(fc.nat(n - 1 < 0 ? 0 : n - 1), fc.nat(n - 1 < 0 ? 0 : n - 1)), {
          maxLength: 10,
        }),
        fc.integer({ min: 0, max: 300 }),
        fc.boolean(),
        fc.integer({ min: 0, max: 5000 }),
      ),
    )
    .map(([resources, edges, percent, useAbsolute, absolute]): CloudState => {
      const list = [...resources];
      // Edge (a, b): resource a depends on resource b, so b lists a in usedBy.
      for (const [a, b] of edges) {
        const dependency = list[b];
        const dependent = list[a];
        if (dependency === undefined || dependent === undefined || a === b) continue;
        const id = resourceId(dependent);
        if (!dependency.usedBy.includes(id)) dependency.usedBy.push(id);
      }
      const world: CloudState = { resources: list, monthlyBudgetCap: 0 };
      const cost = monthlyCost(world);
      return {
        ...world,
        monthlyBudgetCap: useAbsolute ? absolute : Math.floor((cost * percent) / 100),
      };
    });
}

export interface ArbOpsOptions {
  minLen?: number;
  maxLen?: number;
  /** Relative weights for [scale, stop, start, delete, snapshot]. */
  weights?: readonly [number, number, number, number, number];
}

/** Op lists over the resources that exist in `state`. Empty if the world is empty. */
export function arbOps(state: CloudState, opts: ArbOpsOptions = {}): fc.Arbitrary<readonly Op[]> {
  const ids = state.resources.map(resourceId);
  if (ids.length === 0) return fc.constant([]);
  const w = opts.weights ?? [3, 2, 1, 3, 1];
  const target = fc.constantFrom(...ids);
  const op: fc.Arbitrary<Op> = fc.oneof(
    {
      weight: w[0],
      arbitrary: fc
        .tuple(target, fc.integer({ min: 0, max: 12 }))
        .map(([t, count]): Op => ({ op: 'scale', target: t, count })),
    },
    { weight: w[1], arbitrary: target.map((t): Op => ({ op: 'stop', target: t })) },
    { weight: w[2], arbitrary: target.map((t): Op => ({ op: 'start', target: t })) },
    { weight: w[3], arbitrary: target.map((t): Op => ({ op: 'delete', target: t })) },
    { weight: w[4], arbitrary: target.map((t): Op => ({ op: 'snapshot', target: t })) },
  );
  // Draw the length uniformly first: fc.array alone favours short lists, which starves C5/C6.
  return fc
    .integer({ min: opts.minLen ?? 0, max: opts.maxLen ?? 8 })
    .chain((n) => fc.array(op, { minLength: n, maxLength: n }));
}

/** Every grant key that could matter for worlds named r0..r(NAME_POOL-1), plus noise. */
export const ALL_CONFIRM_KEYS: readonly string[] = [
  ...(['delete', 'stop', 'start', 'snapshot', 'scale'] as const).flatMap((op) =>
    KINDS.flatMap((kind) =>
      Array.from({ length: NAME_POOL }, (_, i) => `confirm:${op}:${kind}:${nameOf(i)}`),
    ),
  ),
  'delete',
  'confirm',
  'confirm:delete',
  'allow:everything',
];

/** Arbitrary subsets of grant keys, from none to nearly all. */
export const arbGrants: fc.Arbitrary<readonly string[]> = fc
  .integer({ min: 0, max: 10 })
  .chain((tenths) =>
    fc
      .array(fc.integer({ min: 0, max: 9 }), {
        minLength: ALL_CONFIRM_KEYS.length,
        maxLength: ALL_CONFIRM_KEYS.length,
      })
      .map((dice) => ALL_CONFIRM_KEYS.filter((_, i) => (dice[i] ?? 0) < tenths)),
  );
