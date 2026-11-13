import { z } from 'zod';
import { err, ok, type Result } from '../core/index';
import type { FetchLike, FetchResponseLike, LlmAdapter, LlmError, LlmReply } from './types';

const replySchema = z.object({
  text: z.string(),
  costUsd: z.number().finite().min(0),
  mode: z.enum(['live', 'scripted']),
  reason: z.string().optional(),
});
const errorBodySchema = z.object({ retryAfterSec: z.number().finite().positive().optional() });

const MAX_RETRY_AFTER_SEC = 2 * 86_400;

/** Seconds to wait, from the standard Retry-After header or the proxy's JSON body. */
export async function retryAfterOf(res: FetchResponseLike): Promise<number | undefined> {
  const fromHeader = Number(res.headers?.get('retry-after') ?? '');
  if (Number.isFinite(fromHeader) && fromHeader > 0) {
    return Math.min(Math.ceil(fromHeader), MAX_RETRY_AFTER_SEC);
  }
  try {
    const body = errorBodySchema.safeParse(await res.json());
    if (body.success && body.data.retryAfterSec !== undefined) {
      return Math.min(Math.ceil(body.data.retryAfterSec), MAX_RETRY_AFTER_SEC);
    }
  } catch {
    // no usable body: no retry hint
  }
  return undefined;
}

/** Map a failed HTTP status to an operator-friendly error. Never includes response bodies. */
export async function errorFromStatus(res: FetchResponseLike): Promise<LlmError> {
  if (res.status === 429) {
    const error: LlmError = {
      kind: 'rate_limited',
      message: 'Too many requests right now. Please wait a moment.',
    };
    const retry = await retryAfterOf(res);
    if (retry !== undefined) error.retryAfterSec = retry;
    return error;
  }
  if (res.status === 402) {
    return { kind: 'budget_exhausted', message: 'The live AI budget is used up for now.' };
  }
  return {
    kind: 'unavailable',
    message: `The live AI service is unavailable (HTTP ${res.status}).`,
  };
}

/** Browser -> proxy. The request carries no client identity: the proxy derives it. */
export function httpProxyAdapter(url: string, fetchFn: FetchLike): LlmAdapter {
  return {
    name: 'http-proxy',
    async complete(req): Promise<Result<LlmReply, LlmError>> {
      let res: FetchResponseLike;
      try {
        res = await fetchFn(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            system: req.system,
            user: req.user,
            maxOutputTokens: req.maxOutputTokens,
          }),
        });
      } catch {
        return err({ kind: 'unavailable', message: 'Could not reach the live AI service.' });
      }
      if (!res.ok) return err(await errorFromStatus(res));
      try {
        const parsed = replySchema.safeParse(await res.json());
        if (parsed.success) {
          const { text, costUsd, mode, reason } = parsed.data;
          return ok(
            reason === undefined ? { text, costUsd, mode } : { text, costUsd, mode, reason },
          );
        }
      } catch {
        // fall through: unreadable body
      }
      return err({
        kind: 'unavailable',
        message: 'The live AI service sent an answer that could not be read.',
      });
    },
  };
}
