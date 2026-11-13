import * as fc from 'fast-check';
import type { Domain, Trace, Violation } from '../core/index';

/** Default seed: fixed so a plain run is reproducible. Pass `seed` to explore other runs. */
export const DEFAULT_SEED = 20261113;

/** `PBT_RUNS` overrides the default of 200 runs (CI / nightly use 1000). */
export function defaultRuns(): number {
  // `process` is not typed here on purpose (this package is built without Node types).
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  const n = Number.parseInt(env?.['PBT_RUNS'] ?? '', 10);
  return Number.isInteger(n) && n > 0 ? n : 200;
}

/** Fold `actions` over `initial` with `domain.apply`. Returns undefined if `apply` throws. */
export function buildTrace<S, A>(
  domain: Domain<S, A>,
  initial: S,
  actions: readonly A[],
  grants: Iterable<string>,
): Trace<S, A> | undefined {
  const steps: { action: A; state: S }[] = [];
  let current = initial;
  try {
    for (const action of actions) {
      current = domain.apply(current, action);
      steps.push({ action, state: current });
    }
  } catch {
    return undefined;
  }
  return { initial, steps, grants: new Set(grants) };
}

function describe<S, A>(domain: Domain<S, A>, action: A): string {
  try {
    return domain.describeAction(action);
  } catch {
    return show(action);
  }
}

/** Compact, readable rendering of any value (fast-check's own prints `__proto__:null`). */
export function show(value: unknown): string {
  try {
    const text = JSON.stringify(value, (_k, v: unknown) => {
      if (v instanceof Set) return { set: [...v] };
      if (v instanceof Map) return { map: [...v] };
      if (typeof v === 'bigint') return `${v}n`;
      return v;
    });
    if (text !== undefined) return text;
  } catch {
    // fall through to fast-check's printer (handles cycles and exotic values)
  }
  return fc.stringify(value);
}

/** Human-readable minimal trace for failure messages. */
export function formatTrace<S, A>(domain: Domain<S, A>, trace: Trace<S, A>): string {
  const lines = [`    initial: ${show(trace.initial)}`];
  trace.steps.forEach((s, i) => {
    lines.push(`    step ${i}: ${describe(domain, s.action)} -> ${show(s.state)}`);
  });
  lines.push(`    grants: [${[...trace.grants].join(', ')}]`);
  return lines.join('\n');
}

/** A problem with a violation's shape (requirement 5), or undefined if it is fine. */
export function violationProblem(ruleId: string, v: Violation): string | undefined {
  if (v.rule !== ruleId) return `violation is reported under "${String(v.rule)}", not "${ruleId}"`;
  if (typeof v.message !== 'string' || v.message.trim() === '') return 'violation has no message';
  if (/\bundefined\b|\[object /.test(v.message)) {
    return `violation message contains placeholder text: "${v.message}"`;
  }
  return undefined;
}
