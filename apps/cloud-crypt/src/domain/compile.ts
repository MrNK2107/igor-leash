import { err, ok, type Plan, type PlanStep, type Result, type Violation } from 'leash';
import { apply } from './apply';
import { findResource, labelOfTarget } from './names';
import { MAX_SCALE, type CloudState, type Op, type OpName } from './types';

function resolveFailure(step: number, message: string, subject?: string): Violation {
  return subject === undefined
    ? { rule: 'resolve', step, message }
    : { rule: 'resolve', step, message, subject };
}

/** A `{ref}` argument value as a string, or undefined if it is anything else. */
function refName(v: unknown): string | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const ref = (v as { ref?: unknown }).ref;
  return typeof ref === 'string' ? ref : undefined;
}

function refNames(v: unknown): string[] | undefined {
  if (!Array.isArray(v) || v.length === 0) return undefined;
  const out: string[] = [];
  for (const item of v) {
    const name = refName(item);
    if (name === undefined) return undefined;
    out.push(name);
  }
  return out;
}

const OP_VERBS: readonly OpName[] = ['stop', 'start', 'delete', 'snapshot'];

/** Expand one plan step into ops, or say why it cannot be done. */
function expand(step: PlanStep, i: number): Result<Op[], Violation> {
  if (step.verb === 'scale') {
    const group = refName(step.args['group']);
    const count = step.args['count'];
    if (group === undefined) {
      return err(resolveFailure(i, 'Step needs the name of an instance group to scale.'));
    }
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > MAX_SCALE) {
      return err(
        resolveFailure(
          i,
          `Cannot scale ${labelOfTarget(group)} to ${String(count)} instances: the count must be a whole number from 1 to ${MAX_SCALE}.`,
          group,
        ),
      );
    }
    return ok([{ op: 'scale', target: group, count }]);
  }
  const verb = OP_VERBS.find((v) => v === step.verb);
  if (verb === undefined) {
    return err(resolveFailure(i, `Step ${i + 1} uses "${step.verb}", which is not an action.`));
  }
  const names = refNames(step.args['resources']);
  if (names === undefined) {
    return err(resolveFailure(i, `Step ${i + 1} needs at least one resource name.`));
  }
  return ok(names.map((target): Op => ({ op: verb, target })));
}

/**
 * Bind names to resources and expand each plan step into ops, in the given order.
 * Fails with rule `resolve` for unknown names, bad counts, buckets that cannot be
 * stopped or started, and anything that touches a resource deleted earlier in the plan.
 */
export function compile(
  plan: Plan,
  state: CloudState,
): Result<readonly Op[], readonly Violation[]> {
  const ops: Op[] = [];
  const problems: Violation[] = [];
  let current = state;
  plan.steps.forEach((step, i) => {
    const expanded = expand(step, i);
    if (!expanded.ok) {
      problems.push(expanded.error);
      return;
    }
    for (const op of expanded.value) {
      const target = findResource(current, op.target);
      if (target === undefined) {
        problems.push(
          resolveFailure(i, `There is no resource called ${labelOfTarget(op.target)}.`, op.target),
        );
        continue;
      }
      if (target.status === 'deleted') {
        problems.push(
          resolveFailure(
            i,
            `${labelOfTarget(op.target)} is already deleted, so it cannot be used again.`,
            op.target,
          ),
        );
        continue;
      }
      if (op.op === 'scale' && target.kind !== 'instance-group') {
        problems.push(
          resolveFailure(i, `${labelOfTarget(op.target)} is not an instance group.`, op.target),
        );
        continue;
      }
      if ((op.op === 'stop' || op.op === 'start') && target.kind === 'bucket') {
        problems.push(
          resolveFailure(
            i,
            `Bucket ${target.name} cannot be ${op.op === 'stop' ? 'stopped' : 'started'}; buckets can only be snapshotted or deleted.`,
            op.target,
          ),
        );
        continue;
      }
      ops.push(op);
      current = apply(current, op);
    }
  });
  return problems.length > 0 ? err(problems) : ok(ops);
}
