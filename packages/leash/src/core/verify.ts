import type { z } from 'zod';
import { RESERVED_RULE_IDS, type Domain, type Trace, type Violation } from './domain';
import { planSchemaFor, type Plan } from './plan';
import { createRng } from './rng';

declare const verifiedBrand: unique symbol;

/** Only `verify` can produce one. `execute` and `replay` accept nothing else. */
export interface VerifiedPlan<A> {
  readonly [verifiedBrand]: true;
  readonly plan: Plan;
  readonly actions: readonly A[];
}

export type Verdict<A> =
  | { status: 'approved'; verified: VerifiedPlan<A> }
  | { status: 'rejected'; violations: readonly Violation[] };

// Module-private registry: what verify() issued, and the grants it was verified under.
const issued = new WeakMap<object, { grants: ReadonlySet<string> }>();

function issue<A>(plan: Plan, actions: readonly A[], grants: ReadonlySet<string>): VerifiedPlan<A> {
  const v = Object.freeze({ plan, actions: Object.freeze([...actions]) });
  issued.set(v, { grants });
  return v as unknown as VerifiedPlan<A>;
}

function grantsOf<A>(v: VerifiedPlan<A>): ReadonlySet<string> {
  const entry = issued.get(v);
  if (entry === undefined) {
    throw new Error(
      'Not a VerifiedPlan: only plans returned by verify() can be executed or replayed.',
    );
  }
  return entry.grants;
}

function compareViolations(a: Violation, b: Violation): number {
  const byStep = (a.step ?? -1) - (b.step ?? -1);
  if (byStep !== 0) return byStep;
  return cmp(a.rule, b.rule) || cmp(a.subject ?? '', b.subject ?? '') || cmp(a.message, b.message);
}
function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Order by step then rule id (then subject, message) and drop exact duplicates. */
function normalize(vs: readonly Violation[]): Violation[] {
  const seen = new Set<string>();
  const out: Violation[] = [];
  for (const v of [...vs].sort(compareViolations)) {
    const key = JSON.stringify([v.rule, v.step ?? null, v.subject ?? null, v.message]);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

function reject<A>(vs: readonly Violation[]): Verdict<A> {
  return { status: 'rejected', violations: normalize(vs) };
}

function internal(message: string, subject?: string): Violation {
  return subject === undefined
    ? { rule: 'internal', message }
    : { rule: 'internal', message, subject };
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function describeSchemaIssues(error: z.ZodError): Violation[] {
  return error.issues.slice(0, 20).map((zi) => {
    const path = zi.path;
    const stepIndex = path[0] === 'steps' && typeof path[1] === 'number' ? path[1] : undefined;
    const detail = path.length > 0 ? ` (at ${path.join('.')})` : '';
    const v: Violation = {
      rule: 'schema',
      message:
        stepIndex === undefined
          ? `The plan is not valid: ${zi.message}${detail}.`
          : `Step ${stepIndex + 1} is not valid: ${zi.message}${detail}. Plans may only use verbs and names from the catalog.`,
    };
    if (stepIndex !== undefined) v.step = stepIndex;
    return v;
  });
}

function checkDomainRules<S, A>(d: Domain<S, A>): Violation[] {
  const out: Violation[] = [];
  const seen = new Set<string>();
  for (const r of d.rules) {
    if (RESERVED_RULE_IDS.includes(r.id)) {
      out.push(internal(`The domain defines a rule with the reserved id "${r.id}".`, r.id));
    } else if (seen.has(r.id)) {
      out.push(internal(`The domain defines the rule id "${r.id}" more than once.`, r.id));
    }
    seen.add(r.id);
  }
  return out;
}

/**
 * Total: never throws. Anything that goes wrong (bad plan, unbound name, a throwing
 * compile/apply/rule) becomes a rejection. Rejecting on doubt is deliberate.
 */
export function verify<S, A>(
  d: Domain<S, A>,
  state: S,
  plan: unknown,
  opts?: { grants?: Iterable<string>; seed?: number },
): Verdict<A> {
  try {
    const bad = checkDomainRules(d);
    if (bad.length > 0) return reject(bad);

    const parsed = planSchemaFor(d.catalog(state)).safeParse(plan);
    if (!parsed.success) return reject(describeSchemaIssues(parsed.error));
    const parsedPlan = parsed.data;

    const grants: ReadonlySet<string> = new Set(opts?.grants ?? []);
    const compiled = d.compile(parsedPlan, state, { rng: createRng(opts?.seed ?? 0), grants });
    if (!compiled.ok) {
      return compiled.error.length > 0
        ? reject(compiled.error)
        : reject([internal('The plan could not be compiled and no reason was given.')]);
    }

    const steps: { action: A; state: S }[] = [];
    let current = state;
    for (const action of compiled.value) {
      current = d.apply(current, action);
      steps.push({ action, state: current });
    }
    const trace: Trace<S, A> = { initial: state, steps, grants };

    const found: Violation[] = [];
    for (const rule of d.rules) {
      try {
        found.push(...rule.check(trace));
      } catch (e) {
        found.push(
          internal(
            `Safety rule ${rule.id} failed to run (${messageOf(e)}), so the plan was rejected.`,
            rule.id,
          ),
        );
      }
    }
    if (found.length > 0) return reject(found);

    return { status: 'approved', verified: issue(parsedPlan, compiled.value, grants) };
  } catch (e) {
    return reject([
      internal(`The plan could not be checked safely (${messageOf(e)}), so it was rejected.`),
    ]);
  }
}

/** The trace of a verified plan, folded from `state`, with the grants it was verified under. */
export function replay<S, A>(d: Domain<S, A>, state: S, v: VerifiedPlan<A>): Trace<S, A> {
  const grants = grantsOf(v);
  const steps: { action: A; state: S }[] = [];
  let current = state;
  for (const action of v.actions) {
    current = d.apply(current, action);
    steps.push({ action, state: current });
  }
  return { initial: state, steps, grants };
}

/** Final state after applying a verified plan. Throws only if given a forged (non-verified) value. */
export function execute<S, A>(d: Domain<S, A>, state: S, v: VerifiedPlan<A>): S {
  grantsOf(v);
  let current = state;
  for (const action of v.actions) current = d.apply(current, action);
  return current;
}
