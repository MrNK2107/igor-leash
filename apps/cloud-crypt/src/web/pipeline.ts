import { execute, verify, type Plan, type Violation } from 'leash';
import {
  planFromText,
  withFallback,
  type LlmAdapter,
  type LlmError,
  type PlanError,
  type Timer,
} from 'leash/llm';
import { apply } from '../domain/apply';
import { catalog } from '../domain/catalog';
import { compile } from '../domain/compile';
import { monthlyCost } from '../domain/cost';
import { cloudCryptDomain } from '../domain/domain';
import type { CloudState, Op } from '../domain/types';

/** Who answered, and why live mode was replaced (plain English), if it was. */
export interface ReplyMeta {
  mode: 'live' | 'scripted';
  reason?: string;
}

/** What the operator is shown for a plan that did not pass: its steps and where the cost would land. */
export interface Preview {
  ops: readonly Op[];
  /** Projected monthly cost if the plan ran as written; null if its names did not resolve. */
  projected: number | null;
}

export type Decision =
  | { kind: 'approved'; ops: readonly Op[]; finalWorld: CloudState }
  | { kind: 'rejected'; violations: readonly Violation[]; preview: Preview };

export type CommandOutcome =
  | { kind: 'approved'; plan: Plan; ops: readonly Op[]; finalWorld: CloudState; meta: ReplyMeta }
  | {
      kind: 'rejected';
      plan: Plan;
      violations: readonly Violation[];
      preview: Preview;
      meta: ReplyMeta;
    }
  | { kind: 'no-plan'; error: PlanError; meta: ReplyMeta };

export interface PipelineDeps {
  scripted: LlmAdapter;
  live?: LlmAdapter | undefined;
  timer?: Timer | undefined;
}

const CLIENT_ID = 'cloud-crypt-web';

/**
 * Display only: the steps of a rejected plan and the cost it would have had. Nothing here
 * decides anything; `verify` already did.
 */
export function previewOf(world: CloudState, plan: Plan): Preview {
  try {
    const compiled = compile(plan, world);
    if (!compiled.ok) return { ops: [], projected: null };
    const after = compiled.value.reduce(apply, world);
    return { ops: compiled.value, projected: monthlyCost(after) };
  } catch {
    return { ops: [], projected: null };
  }
}

/**
 * The one place the web layer asks the verifier. `grants` are operator confirmations that came
 * from clicks on Confirm controls; the plan and the LLM have no way to supply them.
 * `world` is never modified: only an approved plan produces a new world, via `execute`.
 */
export function decide(world: CloudState, plan: Plan, grants: readonly string[]): Decision {
  const verdict = verify(cloudCryptDomain, world, plan, { grants, seed: 1 });
  if (verdict.status === 'rejected') {
    return {
      kind: 'rejected',
      violations: verdict.violations,
      preview: previewOf(world, plan),
    };
  }
  return {
    kind: 'approved',
    ops: verdict.verified.actions,
    finalWorld: execute(cloudCryptDomain, world, verdict.verified),
  };
}

function failureReason(e: LlmError | PlanError): string {
  return `Live AI did not work (${e.message.replace(/\.$/, '')}), so demo mode answered instead.`;
}

/**
 * text -> planFromText -> verify. With `useLive`, a live failure degrades to the scripted
 * adapter and the outcome says why.
 */
export async function runCommand(
  deps: PipelineDeps,
  world: CloudState,
  text: string,
  useLive: boolean,
): Promise<CommandOutcome> {
  const live = useLive ? deps.live : undefined;
  const rec: { meta: ReplyMeta; liveFailure: LlmError | undefined } = {
    meta: { mode: 'scripted' },
    liveFailure: undefined,
  };

  const tap = (inner: LlmAdapter, onReply: (r: ReplyMeta) => void): LlmAdapter => ({
    name: inner.name,
    async complete(req, caller) {
      const r = await inner.complete(req, caller);
      if (r.ok) {
        onReply(
          r.value.reason === undefined
            ? { mode: r.value.mode }
            : { mode: r.value.mode, reason: r.value.reason },
        );
      }
      return r;
    },
  });

  let adapter: LlmAdapter = tap(deps.scripted, (r) => {
    rec.meta = r;
  });
  if (live !== undefined) {
    const watchedLive: LlmAdapter = {
      name: live.name,
      async complete(req, caller) {
        const r = await live.complete(req, caller);
        if (!r.ok) rec.liveFailure = r.error;
        return r;
      },
    };
    adapter = tap(
      withFallback(
        watchedLive,
        deps.scripted,
        deps.timer === undefined ? undefined : { timer: deps.timer },
      ),
      (r) => {
        rec.meta = r;
      },
    );
  }

  const catalogNow = catalog(world);
  let planned = await planFromText(adapter, text, catalogNow, { clientId: CLIENT_ID });

  if (!planned.ok && live !== undefined && planned.error.kind === 'bad_output') {
    // Live answered, but not with a usable plan (after planFromText's one repair): ask the
    // scripted adapter instead of failing.
    const reason =
      rec.liveFailure === undefined
        ? 'Live AI gave an unusable answer, so demo mode answered instead.'
        : failureReason(rec.liveFailure);
    const again = await planFromText(deps.scripted, text, catalogNow, { clientId: CLIENT_ID });
    rec.meta = { mode: 'scripted', reason };
    if (again.ok) planned = again;
    else return { kind: 'no-plan', error: again.error, meta: rec.meta };
  } else if (live !== undefined && rec.liveFailure !== undefined && rec.meta.reason === undefined) {
    rec.meta = { mode: 'scripted', reason: failureReason(rec.liveFailure) };
  }

  if (!planned.ok) return { kind: 'no-plan', error: planned.error, meta: rec.meta };
  const plan = planned.value;

  const decision = decide(world, plan, []);
  return decision.kind === 'approved'
    ? { kind: 'approved', plan, ops: decision.ops, finalWorld: decision.finalWorld, meta: rec.meta }
    : {
        kind: 'rejected',
        plan,
        violations: decision.violations,
        preview: decision.preview,
        meta: rec.meta,
      };
}
