import { err, type Result } from '../core/index';
import type { LlmAdapter, LlmError, LlmReply, LlmRequest, Timer } from './types';

export const DEFAULT_TIMEOUT_MS = 6000;

const REASONS: Record<LlmError['kind'], string> = {
  rate_limited: 'Live AI is busy (too many requests)',
  budget_exhausted: 'Live AI budget is used up',
  unavailable: 'Live AI is unavailable',
  bad_output: 'Live AI gave an unusable answer',
};

/** Race `p` against the injected timer. Without a timer there is no timeout. */
function withTimeout(
  p: Promise<Result<LlmReply, LlmError>>,
  timer: Timer | undefined,
  ms: number,
): Promise<Result<LlmReply, LlmError>> {
  const guarded = p.catch((): Result<LlmReply, LlmError> =>
    err({ kind: 'unavailable', message: 'The language model could not be reached.' }),
  );
  if (timer === undefined) return guarded;
  return new Promise((resolve) => {
    const handle = timer.setTimeout(() => {
      resolve(
        err({ kind: 'unavailable', message: `The language model took longer than ${ms} ms.` }),
      );
    }, ms);
    void guarded.then((r) => {
      timer.clearTimeout(handle);
      resolve(r);
    });
  });
}

/**
 * Degrade, never fail: if the primary errors or times out, answer from the scripted
 * adapter with `mode: 'scripted'` and a plain-English `reason`.
 * If the scripted adapter cannot answer either, its own error is returned.
 */
export function withFallback(
  primary: LlmAdapter,
  scripted: LlmAdapter,
  opts?: { timeoutMs?: number; timer?: Timer },
): LlmAdapter {
  const ms = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    name: `fallback(${primary.name}, ${scripted.name})`,
    async complete(req: LlmRequest, caller) {
      // async wrapper: a synchronous throw from the primary becomes a rejection
      const run = async () => primary.complete(req, caller);
      const first = await withTimeout(run(), opts?.timer, ms);
      if (first.ok) return first;
      const second = await scripted.complete(req, caller);
      if (!second.ok) return second;
      return {
        ok: true,
        value: {
          ...second.value,
          mode: 'scripted',
          reason: `${REASONS[first.error.kind]}, so demo mode answered instead.`,
        },
      };
    },
  };
}
