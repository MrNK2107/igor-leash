import { z } from 'zod';
import { createRng, planSchemaFor, replay, verify, type Violation } from '../core/index';
import { planIdOf, remember, type Session } from './session';

/** The only tools this server will ever have. None of them executes a plan. */
export const TOOL_NAMES = ['get_state', 'propose_plan', 'verify_plan', 'replay'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export type ToolOutput =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: { kind: string; message: string } };

export interface ToolDef<S, A> {
  name: ToolName;
  description: string;
  /** True when the call changes nothing at all (not even the plan notebook). */
  readOnly: boolean;
  input: z.ZodObject<z.ZodRawShape>;
  /** Validates `raw` with `input`, then runs the handler. Total: never throws. */
  run(session: Session<S, A>, raw: unknown): ToolOutput;
}

const MAX_ACTION_LINES = 100;
const MAX_GRANTS = 50;
const MAX_GRANT_CHARS = 200;
const PLAN_ID = z
  .string()
  .regex(/^[0-9a-f]{12}$/, 'planId is 12 lowercase hex characters, as returned by propose_plan');

function fail(kind: string, message: string): ToolOutput {
  return { ok: false, error: { kind, message } };
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function defineTool<S, A, I extends z.ZodObject<z.ZodRawShape>>(spec: {
  name: ToolName;
  description: string;
  readOnly: boolean;
  input: I;
  handler: (session: Session<S, A>, input: z.infer<I>) => ToolOutput;
}): ToolDef<S, A> {
  return {
    name: spec.name,
    description: spec.description,
    readOnly: spec.readOnly,
    input: spec.input,
    run(session, raw) {
      try {
        const parsed = spec.input.safeParse(raw ?? {});
        if (!parsed.success) {
          const detail = parsed.error.issues
            .slice(0, 5)
            .map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message))
            .join('; ');
          return fail('invalid_input', `Invalid input for ${spec.name}: ${detail}.`);
        }
        return spec.handler(session, parsed.data);
      } catch (e) {
        return fail('internal', `${spec.name} failed unexpectedly: ${messageOf(e)}`);
      }
    },
  };
}

function violationJson(v: Violation): Violation {
  const out: Violation = { rule: v.rule, message: v.message };
  if (v.step !== undefined) out.step = v.step;
  if (v.subject !== undefined) out.subject = v.subject;
  return out;
}

function schemaViolations(error: z.ZodError): Violation[] {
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

function describeAll<S, A>(
  session: Session<S, A>,
  actions: readonly A[],
): { lines: string[]; truncated: boolean } {
  const lines = actions.slice(0, MAX_ACTION_LINES).map((a) => session.domain.describeAction(a));
  return { lines, truncated: actions.length > MAX_ACTION_LINES };
}

export function createTools<S, A>(): readonly ToolDef<S, A>[] {
  const getState = defineTool<S, A, z.ZodObject<Record<string, never>>>({
    name: 'get_state',
    description:
      'Read the current world state, the catalog of verbs and names a plan may use, and the safety rules (id and description). Changes nothing.',
    readOnly: true,
    input: z.object({}).strict(),
    handler(session) {
      const parsed = session.domain.stateSchema.safeParse(session.state);
      if (!parsed.success) {
        return fail('invalid_state', 'The server state does not match the domain state schema.');
      }
      return {
        ok: true,
        data: {
          state: parsed.data,
          catalog: session.domain.catalog(session.state),
          rules: session.domain.rules.map((r) => ({ id: r.id, description: r.description })),
        },
      };
    },
  });

  const proposePlan = defineTool<
    S,
    A,
    z.ZodObject<{ plan: z.ZodRecord<z.ZodString, z.ZodUnknown> }>
  >({
    name: 'propose_plan',
    description:
      'Submit a plan ({summary, steps}) made only of catalog verbs and names. It is checked against the catalog and compiled, then stored under a deterministic planId. Returns the action count, a plain-English action summary and any schema/resolve violations. It does not run safety rules (use verify_plan) and does not execute anything.',
    readOnly: false,
    input: z
      .object({
        plan: z
          .record(z.string(), z.unknown())
          .describe(
            'The plan: { summary: string, steps: [{ verb, args }] }, names from get_state.',
          ),
      })
      .strict(),
    handler(session, input) {
      const parsed = planSchemaFor(session.domain.catalog(session.state)).safeParse(input.plan);
      if (!parsed.success) {
        return {
          ok: true,
          data: {
            planId: null,
            valid: false,
            actionCount: 0,
            actions: [],
            violations: schemaViolations(parsed.error).map(violationJson),
          },
        };
      }
      const plan = parsed.data;
      const planId = planIdOf(plan);
      const compiled = session.domain.compile(plan, session.state, {
        rng: createRng(session.seed),
        grants: new Set<string>(),
      });
      if (!compiled.ok) {
        remember(session, { planId, plan, violations: compiled.error });
        return {
          ok: true,
          data: {
            planId,
            valid: false,
            actionCount: 0,
            actions: [],
            violations: compiled.error.map(violationJson),
          },
        };
      }
      remember(session, { planId, plan, actions: compiled.value, violations: [] });
      const { lines, truncated } = describeAll(session, compiled.value);
      return {
        ok: true,
        data: {
          planId,
          valid: true,
          actionCount: compiled.value.length,
          actions: lines,
          actionsTruncated: truncated,
          violations: [],
        },
      };
    },
  });

  const verifyPlan = defineTool<
    S,
    A,
    z.ZodObject<{ planId: typeof PLAN_ID; grants: z.ZodOptional<z.ZodArray<z.ZodString>> }>
  >({
    name: 'verify_plan',
    description:
      'Run every safety rule on a proposed plan. Returns status "approved" or "rejected" with the violations (rule id, plain-English message, step). Optional grants are operator confirmations that count for this call only. Nothing is executed.',
    readOnly: false,
    input: z
      .object({
        planId: PLAN_ID,
        grants: z
          .array(z.string().min(1).max(MAX_GRANT_CHARS))
          .max(MAX_GRANTS)
          .optional()
          .describe(
            'Operator confirmations such as "confirm:delete:bucket:old-logs". This call only.',
          ),
      })
      .strict(),
    handler(session, input) {
      const stored = session.plans.get(input.planId);
      if (stored === undefined) {
        return fail(
          'unknown_plan',
          `No plan with id ${input.planId}. Call propose_plan first (the server keeps the most recent plans only).`,
        );
      }
      // Any earlier approval is void until this call approves again: grants never persist.
      delete stored.verified;
      const verdict = verify(session.domain, session.state, stored.plan, {
        grants: input.grants ?? [],
        seed: session.seed,
      });
      if (verdict.status === 'rejected') {
        return {
          ok: true,
          data: {
            status: 'rejected',
            planId: stored.planId,
            violations: verdict.violations.map(violationJson),
          },
        };
      }
      stored.verified = verdict.verified;
      const { lines, truncated } = describeAll(session, verdict.verified.actions);
      return {
        ok: true,
        data: {
          status: 'approved',
          planId: stored.planId,
          actionCount: verdict.verified.actions.length,
          actions: lines,
          actionsTruncated: truncated,
        },
      };
    },
  });

  const replayTool = defineTool<S, A, z.ZodObject<{ planId: typeof PLAN_ID }>>({
    name: 'replay',
    description:
      'Return the per-step states from a fresh run of a plan that the latest verify_plan approved. For an unknown, unverified or rejected plan it returns an error and no states. Nothing is executed or kept.',
    readOnly: true,
    input: z.object({ planId: PLAN_ID }).strict(),
    handler(session, input) {
      const stored = session.plans.get(input.planId);
      if (stored === undefined) {
        return fail('unknown_plan', `No plan with id ${input.planId}. Call propose_plan first.`);
      }
      if (stored.verified === undefined) {
        return fail(
          'not_approved',
          `Plan ${input.planId} has not been approved by verify_plan, so there is nothing to replay.`,
        );
      }
      const trace = replay(session.domain, session.state, stored.verified);
      return {
        ok: true,
        data: {
          planId: stored.planId,
          stepCount: trace.steps.length,
          steps: trace.steps.map((s, index) => ({
            index,
            action: session.domain.describeAction(s.action),
            state: s.state,
          })),
        },
      };
    },
  });

  return [getState, proposePlan, verifyPlan, replayTool] as readonly ToolDef<S, A>[];
}
