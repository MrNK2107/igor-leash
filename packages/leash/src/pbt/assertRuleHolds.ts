import * as fc from 'fast-check';
import type { Domain, Rule, Trace } from '../core/index';
import {
  DEFAULT_SEED,
  buildTrace,
  defaultRuns,
  formatTrace,
  show,
  violationProblem,
} from './trace';

export interface RuleHoldsConfig<S, A> {
  domain: Domain<S, A>;
  states: fc.Arbitrary<S>;
  actions: (s: S) => fc.Arbitrary<readonly A[]>;
  /** Independent, deliberately naive oracle. Write it without sharing helpers with the rule. */
  violates: (t: Trace<S, A>) => boolean;
  numRuns?: number;
  seed?: number;
  /** Non-vacuity: minimum fraction of generated traces the oracle must flag. Default 0.05. */
  minViolatingRatio?: number;
  /**
   * Operator grants to put on each trace (default: none). Needed for rules that depend on
   * `trace.grants`, such as confirmation rules.
   */
  grants?: fc.Arbitrary<readonly string[]>;
}

interface Case<S, A> {
  state: S;
  actions: readonly A[];
  grants: readonly string[];
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Check `rule` against the independent oracle on generated states and action lists.
 * Throws an Error with a shrunk counterexample if the rule misses a violation or
 * rejects a safe plan, if its violations are malformed, or if the generators rarely
 * produce violations at all (a vacuous test proves nothing).
 */
export function assertRuleHolds<S, A>(rule: Rule<S, A>, cfg: RuleHoldsConfig<S, A>): void {
  const numRuns = cfg.numRuns ?? defaultRuns();
  const seed = cfg.seed ?? DEFAULT_SEED;
  const minRatio = cfg.minViolatingRatio ?? 0.05;
  const grantsArb = cfg.grants ?? fc.constant<readonly string[]>([]);
  const { domain } = cfg;

  let executed = 0;
  let violating = 0;
  let skipped = 0;

  const cases = cfg.states.chain((state) =>
    fc
      .tuple(cfg.actions(state), grantsArb)
      .map(([actions, grants]): Case<S, A> => ({ state, actions, grants })),
  );

  const details = fc.check(
    fc.property(cases, (c) => {
      const trace = buildTrace(domain, c.state, c.actions, c.grants);
      if (trace === undefined) {
        skipped++;
        return;
      }
      executed++;
      const expected = cfg.violates(trace);
      if (expected) violating++;

      let got: ReturnType<Rule<S, A>['check']>;
      try {
        got = rule.check(trace);
      } catch (e) {
        throw new Error(`rule ${rule.id} threw instead of returning violations: ${messageOf(e)}`, {
          cause: e,
        });
      }
      if (expected && got.length === 0) throw new Error(`rule ${rule.id} missed a violation`);
      if (!expected && got.length > 0) {
        throw new Error(
          `rule ${rule.id} rejected a safe plan (it said: "${got[0]?.message ?? ''}")`,
        );
      }
      for (const v of got) {
        const problem = violationProblem(rule.id, v);
        if (problem !== undefined)
          throw new Error(`rule ${rule.id} gave a bad violation: ${problem}`);
      }
    }),
    { numRuns, seed },
  );

  if (details.failed) {
    const ce = details.counterexample?.[0];
    const shown =
      ce === undefined
        ? '    (no counterexample recorded)'
        : (() => {
            const t = buildTrace(domain, ce.state, ce.actions, ce.grants);
            return t === undefined ? `    ${show(ce)}` : formatTrace(domain, t);
          })();
    throw new Error(
      `${messageOf(details.errorInstance)}\n` +
        `  seed: ${seed} (run again with this seed to reproduce)\n` +
        `  counterexample (shrunk ${details.numShrinks} times):\n${shown}`,
    );
  }

  if (skipped * 2 > numRuns) {
    throw new Error(
      `generators for ${rule.id} are mostly unusable: apply threw on ${skipped} of ${numRuns} cases (seed ${seed})`,
    );
  }
  const ratio = executed === 0 ? 0 : violating / executed;
  if (ratio < minRatio) {
    throw new Error(
      `generators rarely produce violations for ${rule.id}: ${violating} of ${executed} traces violated, ` +
        `need at least ${Math.round(minRatio * 100)}% (seed ${seed}). The test would prove nothing.`,
    );
  }
}
