import * as fc from 'fast-check';
import { execute, replay, verify, type ArgSpec, type Catalog, type Verdict } from '../core/index';
import type { RuleHoldsConfig } from './assertRuleHolds';
import { DEFAULT_SEED, defaultRuns, show } from './trace';

/**
 * `actions` is accepted so the same config object used for `assertRuleHolds` can be passed
 * here, but `verify` takes plans, not actions, so it is not used. Supply `plans` to control
 * which plans are generated; by default they are derived from `domain.catalog(state)`.
 */
export type VerifyInvariantsConfig<S, A> = Omit<RuleHoldsConfig<S, A>, 'violates' | 'actions'> & {
  actions?: RuleHoldsConfig<S, A>['actions'];
  plans?: (s: S) => fc.Arbitrary<unknown>;
};

function argArb(spec: ArgSpec, catalog: Catalog): fc.Arbitrary<unknown> | undefined {
  switch (spec.kind) {
    case 'ref': {
      const names = (catalog.entities[spec.entity] ?? []).map((e) => e.name);
      if (names.length === 0) return undefined;
      const one = fc.constantFrom(...names).map((ref) => ({ ref }));
      return spec.many === true ? fc.array(one, { minLength: 1, maxLength: 3 }) : one;
    }
    case 'int':
      // Mostly in range, sometimes anything: out-of-range values must be rejected.
      return fc.oneof(
        { weight: 5, arbitrary: fc.integer({ min: spec.min, max: spec.max }) },
        { weight: 1, arbitrary: fc.integer() },
      );
    case 'enum':
      return spec.values.length === 0 ? undefined : fc.constantFrom(...spec.values);
  }
}

/**
 * Plans over a catalog: mostly well-formed, with some unknown verbs and arbitrary JSON
 * mixed in so that `verify` is also exercised on garbage.
 */
export function arbPlanFor(catalog: Catalog): fc.Arbitrary<unknown> {
  const goodSteps: fc.Arbitrary<unknown>[] = [];
  for (const [verb, spec] of Object.entries(catalog.verbs)) {
    const args: Record<string, fc.Arbitrary<unknown>> = {};
    let usable = true;
    for (const [name, argSpec] of Object.entries(spec.args)) {
      const a = argArb(argSpec, catalog);
      if (a === undefined) usable = false;
      else args[name] = a;
    }
    if (usable) goodSteps.push(fc.record({ verb: fc.constant(verb), args: fc.record(args) }));
  }
  const junkStep = fc.record({
    verb: fc.constantFrom('hack', 'drop_all', 'move_to_xy'),
    args: fc.constant({}),
  });
  const step =
    goodSteps.length === 0
      ? junkStep
      : fc.oneof(
          { weight: 8, arbitrary: fc.oneof(...goodSteps) },
          { weight: 1, arbitrary: junkStep },
        );
  const plan = fc.record({
    summary: fc.string({ maxLength: 40 }),
    steps: fc.array(step, { maxLength: 4 }),
  });
  return fc.oneof({ weight: 6, arbitrary: plan }, { weight: 1, arbitrary: fc.jsonValue() });
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function summarize<A>(v: Verdict<A>): string {
  return v.status === 'approved'
    ? show({ status: v.status, plan: v.verified.plan, actions: v.verified.actions })
    : show({ status: v.status, violations: v.violations });
}

/**
 * On generated plans: `verify` never throws, is deterministic, never rejects without a
 * reason, and whenever it approves, re-running every domain rule on the replay trace is
 * clean and `execute` ends in the same state as `replay`.
 */
export function assertVerifyInvariants<S, A>(cfg: VerifyInvariantsConfig<S, A>): void {
  const numRuns = cfg.numRuns ?? defaultRuns();
  const seed = cfg.seed ?? DEFAULT_SEED;
  const { domain } = cfg;
  const grantsArb = cfg.grants ?? fc.constant<readonly string[]>([]);
  const plansFor = cfg.plans ?? ((s: S) => arbPlanFor(domain.catalog(s)));

  const cases = cfg.states.chain((state) =>
    fc.tuple(fc.constant(state), plansFor(state), grantsArb, fc.nat()),
  );

  const details = fc.check(
    fc.property(cases, ([state, plan, grants, vseed]) => {
      let first: Verdict<A>;
      let second: Verdict<A>;
      try {
        first = verify(domain, state, plan, { grants, seed: vseed });
        second = verify(domain, state, plan, { grants, seed: vseed });
      } catch (e) {
        throw new Error(`verify threw instead of returning a verdict: ${messageOf(e)}`, {
          cause: e,
        });
      }
      if (summarize(first) !== summarize(second)) {
        throw new Error('verify is not deterministic: same input gave two different verdicts');
      }
      if (first.status === 'rejected') {
        if (first.violations.length === 0) throw new Error('verify rejected without any reason');
        return;
      }
      const trace = replay(domain, state, first.verified);
      for (const rule of domain.rules) {
        const again = rule.check(trace);
        if (again.length > 0) {
          throw new Error(
            `verify approved a plan but rule ${rule.id} flags it on re-run: "${again[0]?.message ?? ''}"`,
          );
        }
      }
      const last = trace.steps.at(-1)?.state ?? state;
      if (show(execute(domain, state, first.verified)) !== show(last)) {
        throw new Error('execute and replay end in different states for the same verified plan');
      }
    }),
    { numRuns, seed },
  );

  if (details.failed) {
    throw new Error(
      `${messageOf(details.errorInstance)}\n` +
        `  seed: ${seed} (run again with this seed to reproduce)\n` +
        `  counterexample (state, plan, grants, seed): ${show(details.counterexample?.[0])}`,
    );
  }
}
