import type { Violation } from 'leash';
import { labelOfTarget } from '../domain/names';
import type { Op } from '../domain/types';

/** A Confirm control the operator may tick: one per C2 violation, keyed by the grant it unlocks. */
export interface Confirmable {
  /** The grant string `verify` asked for, e.g. `confirm:delete:bucket:old-logs-2023`. */
  key: string;
  /** Text after "Confirm ", e.g. `delete bucket old-logs-2023`. */
  label: string;
  /** Resource id the confirmation is about, e.g. `bucket:old-logs-2023`. */
  target: string;
}

const GRANT = /^confirm:([a-z]+):(.+)$/;

/** Turn the grant keys in C2 violations into Confirm controls. Order and duplicates follow `verify`. */
export function confirmablesOf(violations: readonly Violation[]): Confirmable[] {
  const seen = new Set<string>();
  const out: Confirmable[] = [];
  for (const v of violations) {
    if (v.rule !== 'C2' || v.subject === undefined || seen.has(v.subject)) continue;
    const m = GRANT.exec(v.subject);
    if (m === null) continue;
    const [, op, target] = m;
    if (op === undefined || target === undefined) continue;
    seen.add(v.subject);
    out.push({ key: v.subject, label: `${op} ${labelOfTarget(target)}`, target });
  }
  return out;
}

/** Short reason shown after the rule id on an offending card. */
const TAG_TEXT: Readonly<Record<string, string>> = {
  C1: 'prod',
  C2: 'needs confirm',
  C3: 'over budget',
  C4: 'in use',
  resolve: 'not possible',
};

export interface CardTag {
  /** e.g. `C1 prod`. */
  text: string;
  /** `confirmed` once the operator ticked the matching Confirm control. */
  tone: 'violation' | 'confirmed';
}

/**
 * Which resource cards to tag after a rejection, from the violations alone. Rules with no
 * resource subject (C5, C6) tag nothing. `grants` only restyles C2 tags the operator ticked.
 */
export function cardTags(
  violations: readonly Violation[],
  resourceIds: ReadonlySet<string>,
  grants: ReadonlySet<string>,
): ReadonlyMap<string, readonly CardTag[]> {
  const out = new Map<string, CardTag[]>();
  for (const v of violations) {
    if (v.subject === undefined) continue;
    let id = v.subject;
    let confirmed = false;
    if (v.rule === 'C2') {
      const m = GRANT.exec(v.subject);
      if (m?.[2] === undefined) continue;
      id = m[2];
      confirmed = grants.has(v.subject);
    }
    if (!resourceIds.has(id)) continue;
    const text = confirmed ? 'C2 confirmed' : `${v.rule} ${TAG_TEXT[v.rule] ?? 'blocked'}`;
    const tags = out.get(id) ?? [];
    if (!tags.some((t) => t.text === text))
      tags.push({ text, tone: confirmed ? 'confirmed' : 'violation' });
    out.set(id, tags);
  }
  return out;
}

/** Index of the first op that touches each resource, for staggering the apply animation. */
export function touchedBy(ops: readonly Op[]): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  ops.forEach((op, i) => {
    if (!out.has(op.target)) out.set(op.target, i);
  });
  return out;
}
