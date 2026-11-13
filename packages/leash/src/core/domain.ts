import type { z } from 'zod';
import type { Catalog, Plan } from './plan';
import type { Result } from './result';
import type { Rng } from './rng';

/** Reserved rule ids: "schema" (bad plan), "resolve" (name did not bind), "internal" (something threw). */
export const RESERVED_RULE_IDS: readonly string[] = ['schema', 'resolve', 'internal'];

export interface Violation {
  rule: string;
  message: string;
  step?: number;
  subject?: string;
}

export interface Trace<S, A> {
  initial: S;
  steps: readonly { action: A; state: S }[];
  /** Operator confirmations, supplied out-of-band, never by the LLM. */
  grants: ReadonlySet<string>;
}

export interface Rule<S, A> {
  /** Stable, e.g. "S1", "C2". */
  id: string;
  /** One line, shown in docs and MCP. */
  description: string;
  check(trace: Trace<S, A>): readonly Violation[];
}

/**
 * Build a rule from a per-transition function. The returned violations get this
 * rule's id and the step index of the transition they were found in.
 */
export function perStep<S, A>(
  id: string,
  description: string,
  f: (prev: S, action: A, next: S, i: number) => readonly Violation[],
): Rule<S, A> {
  return {
    id,
    description,
    check(trace) {
      const out: Violation[] = [];
      let prev = trace.initial;
      trace.steps.forEach((step, i) => {
        for (const v of f(prev, step.action, step.state, i)) {
          out.push({ ...v, rule: id, step: i });
        }
        prev = step.state;
      });
      return out;
    },
  };
}

export interface Env {
  rng: Rng;
  grants: ReadonlySet<string>;
}

export interface Domain<S, A> {
  readonly id: string;
  readonly stateSchema: z.ZodType<S>;
  readonly actionSchema: z.ZodType<A>;
  readonly rules: readonly Rule<S, A>[];
  /** What the LLM may name. */
  catalog(state: S): Catalog;
  /** Bind names, plan actions. */
  compile(plan: Plan, state: S, env: Env): Result<readonly A[], readonly Violation[]>;
  /** Pure transition. */
  apply(state: S, action: A): S;
  /** Plain English. */
  describeAction(a: A): string;
}
