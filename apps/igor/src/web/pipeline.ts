import {
  execute,
  replay,
  verify,
  type Plan,
  type Result,
  type VerifiedPlan,
  type Violation,
} from 'leash';
import {
  planFromText,
  withFallback,
  type LlmAdapter,
  type LlmError,
  type PlanError,
  type LlmReply,
  type Timer,
} from 'leash/llm';
import { catalog } from '../domain/catalog';
import { igorDomain } from '../domain/domain';
import type { Tick, WarehouseState } from '../domain/types';
import { locateFocus, type Focus } from './highlight';

/** Who answered, and why live mode was replaced (plain English), if it was. */
export interface ReplyMeta {
  mode: 'live' | 'scripted';
  reason?: string;
}

export type CommandOutcome =
  | {
      kind: 'approved';
      plan: Plan;
      verified: VerifiedPlan<Tick>;
      /** frames[0] is the world before the plan; frames[i] is the world after tick i. */
      frames: readonly WarehouseState[];
      finalWorld: WarehouseState;
      meta: ReplyMeta;
    }
  | {
      kind: 'rejected';
      plan: Plan;
      violations: readonly Violation[];
      focus: Focus | null;
      meta: ReplyMeta;
    }
  | { kind: 'no-plan'; error: PlanError; meta: ReplyMeta };

export interface PipelineDeps {
  scripted: LlmAdapter;
  live?: LlmAdapter | undefined;
  timer?: Timer | undefined;
}

const CLIENT_ID = 'igor-web';

const LIVE_TIMEOUT_MS = 6000;
const TIMED_OUT: LlmError = {
  kind: 'unavailable',
  message: 'The language model took longer than 6000 ms.',
};
const UNREACHABLE: LlmError = {
  kind: 'unavailable',
  message: 'The language model could not be reached.',
};

function failureReason(e: LlmError | PlanError): string {
  return `Live AI did not work (${e.message.replace(/\.$/, '')}), so demo mode answered instead.`;
}

/**
 * text -> planFromText -> verify -> (replay, execute). Every decision is `verify`'s.
 * `world` is never modified. With `useLive`, a live failure degrades to the scripted adapter
 * and the outcome says why.
 */
export async function runCommand(
  deps: PipelineDeps,
  world: WarehouseState,
  text: string,
  useLive: boolean,
): Promise<CommandOutcome> {
  const live = useLive ? deps.live : undefined;
  const rec: {
    meta: ReplyMeta;
    liveFailure: LlmError | undefined;
    failure: 'timeout' | 'threw' | undefined;
    /** The scripted adapter was already asked (by withFallback). */
    scriptedAsked: boolean;
  } = {
    meta: { mode: 'scripted' },
    liveFailure: undefined,
    failure: undefined,
    scriptedAsked: false,
  };
  const liveReason = (e: LlmError): string =>
    rec.failure === 'timeout'
      ? 'Live AI did not answer in time, so demo mode answered instead.'
      : rec.failure === 'threw'
        ? 'Live AI could not be reached, so demo mode answered instead.'
        : failureReason(e);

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
        // withFallback degrades silently on a timeout or a throw, so record them here to
        // be able to name the real reason.
        const timer = deps.timer;
        const pending = (async () => live.complete(req, caller))();
        const guarded = pending.catch((): Result<LlmReply, LlmError> => {
          rec.failure ??= 'threw';
          return { ok: false, error: UNREACHABLE };
        });
        let r: Result<LlmReply, LlmError>;
        if (timer === undefined) {
          r = await guarded;
        } else {
          r = await new Promise<Result<LlmReply, LlmError>>((resolve) => {
            const handle = timer.setTimeout(() => {
              rec.failure = 'timeout';
              resolve({ ok: false, error: TIMED_OUT });
            }, LIVE_TIMEOUT_MS);
            void guarded.then((x) => {
              timer.clearTimeout(handle);
              resolve(x);
            });
          });
        }
        if (!r.ok) rec.liveFailure = r.error;
        return r;
      },
    };
    adapter = tap(
      withFallback(
        watchedLive,
        {
          name: deps.scripted.name,
          complete(req, caller) {
            rec.scriptedAsked = true;
            return deps.scripted.complete(req, caller);
          },
        },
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
    // Live answered but not with a usable plan (after planFromText's one repair): ask the
    // scripted adapter instead of failing.
    const reason =
      rec.liveFailure === undefined
        ? 'Live AI gave an unusable answer, so demo mode answered instead.'
        : liveReason(rec.liveFailure);
    // When the fallback already asked the scripted adapter, asking it again would give the
    // same reply.
    const again = rec.scriptedAsked
      ? planned
      : await planFromText(deps.scripted, text, catalogNow, { clientId: CLIENT_ID });
    rec.meta = { mode: 'scripted', reason };
    if (again.ok) planned = again;
    else return { kind: 'no-plan', error: again.error, meta: rec.meta };
  } else if (
    live !== undefined &&
    rec.liveFailure !== undefined &&
    (rec.failure !== undefined || rec.meta.reason === undefined)
  ) {
    rec.meta = { mode: 'scripted', reason: liveReason(rec.liveFailure) };
  }

  if (!planned.ok) return { kind: 'no-plan', error: planned.error, meta: rec.meta };
  const plan = planned.value;

  const verdict = verify(igorDomain, world, plan, { grants: [], seed: world.seed });
  if (verdict.status === 'rejected') {
    const first = verdict.violations[0];
    const focus = first === undefined ? null : locateFocus(world, plan, first, world.seed);
    return { kind: 'rejected', plan, violations: verdict.violations, focus, meta: rec.meta };
  }

  const trace = replay(igorDomain, world, verdict.verified);
  const frames = [trace.initial, ...trace.steps.map((s) => s.state)];
  const finalWorld = execute(igorDomain, world, verdict.verified);
  return { kind: 'approved', plan, verified: verdict.verified, frames, finalWorld, meta: rec.meta };
}
