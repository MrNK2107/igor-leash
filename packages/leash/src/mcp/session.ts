import { createHash } from 'node:crypto';
import type { Domain, Plan, VerifiedPlan, Violation } from '../core/index';

/** What the server remembers about one proposed plan. */
export interface StoredPlan<A> {
  planId: string;
  plan: Plan;
  /** Present when `compile` succeeded. */
  actions?: readonly A[];
  /** `resolve` violations from `compile` (empty when it compiled). */
  violations: readonly Violation[];
  /** Present only while the most recent `verify_plan` call for this plan approved it. */
  verified?: VerifiedPlan<A>;
}

/**
 * Everything a tool handler needs. `state` is never replaced: no tool executes a plan,
 * so the world the server describes stays the one it was created with.
 */
export interface Session<S, A> {
  readonly domain: Domain<S, A>;
  readonly state: S;
  readonly seed: number;
  readonly plans: Map<string, StoredPlan<A>>;
}

/** Oldest plans are forgotten beyond this many, so a chatty client cannot grow memory forever. */
export const MAX_STORED_PLANS = 200;

export function createSession<S, A>(
  domain: Domain<S, A>,
  opts: { initialState: () => S; seed: number },
): Session<S, A> {
  return { domain, state: opts.initialState(), seed: opts.seed, plans: new Map() };
}

export function remember<S, A>(session: Session<S, A>, stored: StoredPlan<A>): void {
  // Re-inserting keeps the Map in "last proposed" order, so eviction drops the stalest plan.
  session.plans.delete(stored.planId);
  session.plans.set(stored.planId, stored);
  while (session.plans.size > MAX_STORED_PLANS) {
    const oldest = session.plans.keys().next();
    if (oldest.done === true) break;
    session.plans.delete(oldest.value);
  }
}

/** JSON with object keys sorted at every depth, so equal data gives equal text. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const text = JSON.stringify(value);
    return text === undefined ? 'null' : text;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  const parts = Object.keys(record)
    .sort()
    .filter((k) => record[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`);
  return `{${parts.join(',')}}`;
}

/** First 12 hex characters of SHA-256 over the canonical JSON of the plan. */
export function planIdOf(plan: Plan): string {
  return createHash('sha256').update(canonicalJson(plan)).digest('hex').slice(0, 12);
}
