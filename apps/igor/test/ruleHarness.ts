import * as fc from 'fast-check';
import type { Rule, Trace } from 'leash';
import { assertRuleHolds } from 'leash/pbt';
import { expect } from 'vitest';
import { apply } from '../src/domain/apply';
import { igorDomain } from '../src/domain/domain';
import type { Tick, WarehouseState } from '../src/domain/types';
import { arbTicks, type Focus, type TickOptions } from './arbitraries';
import { arbWorld as classicWorld } from './classicArbitraries';

export interface RuleCase {
  focus: Focus;
  /** Where the states come from (default: the classic fixture). */
  worlds?: (focus: Focus) => fc.Arbitrary<WarehouseState>;
  ticks?: TickOptions;
  /** Tick options that depend on the generated world (e.g. cells of a random zone). */
  ticksFor?: (s: WarehouseState) => TickOptions;
}

type T = Trace<WarehouseState, Tick>;

function worldsOf(c: RuleCase): fc.Arbitrary<WarehouseState> {
  return (c.worlds ?? classicWorld)(c.focus);
}

function ticksOf(c: RuleCase, s: WarehouseState): TickOptions | undefined {
  return c.ticksFor === undefined ? c.ticks : c.ticksFor(s);
}

/** Sampled traces (state plus applied ticks) for counters and message checks. */
export function sampleTraces(c: RuleCase, n = 300, seed = 20261201): T[] {
  const cases = worldsOf(c).chain((s) => fc.tuple(fc.constant(s), arbTicks(s, ticksOf(c, s))));
  return fc.sample(cases, { numRuns: n, seed }).map(([state, ticks]) => {
    const steps: { action: Tick; state: WarehouseState }[] = [];
    let cur = state;
    for (const action of ticks) {
      cur = apply(cur, action);
      steps.push({ action, state: cur });
    }
    return { initial: state, steps, grants: new Set<string>() };
  });
}

/** `assertRuleHolds` for an IGOR rule: random worlds near the thing the rule guards. */
export function checkRule(
  rule: Rule<WarehouseState, Tick>,
  violates: (t: T) => boolean,
  c: RuleCase,
  numRuns?: number,
): void {
  assertRuleHolds(rule, {
    domain: igorDomain,
    states: worldsOf(c),
    actions: (s) => arbTicks(s, ticksOf(c, s)),
    violates,
    ...(numRuns === undefined ? {} : { numRuns }),
  });
}

/**
 * Extra non-vacuity check, on top of the harness: the generators must produce both violating
 * and safe traces in healthy numbers, otherwise "the rule agrees with the oracle" proves little
 * (a rule that always fires, or never fires, would agree with a lopsided oracle).
 */
export function expectBalancedTraces(
  violates: (t: T) => boolean,
  c: RuleCase,
  bounds: { min?: number; max?: number } = {},
): { ratio: number } {
  const cases = worldsOf(c).chain((s) => fc.tuple(fc.constant(s), arbTicks(s, ticksOf(c, s))));
  const samples = fc.sample(cases, { numRuns: 300, seed: 20261124 });
  let bad = 0;
  for (const [state, ticks] of samples) {
    const steps: { action: Tick; state: WarehouseState }[] = [];
    let cur = state;
    for (const action of ticks) {
      cur = apply(cur, action);
      steps.push({ action, state: cur });
    }
    if (violates({ initial: state, steps, grants: new Set() })) bad++;
  }
  const ratio = bad / samples.length;
  expect(ratio).toBeGreaterThanOrEqual(bounds.min ?? 0.1);
  expect(ratio).toBeLessThanOrEqual(bounds.max ?? 0.9);
  return { ratio };
}
