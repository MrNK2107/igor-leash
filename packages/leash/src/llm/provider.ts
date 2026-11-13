// Server side only (deploy/proxy). Deliberately NOT exported from `leash/llm`, so provider
// keys cannot reach a web bundle. Import it as `leash/llm/provider`.
import { z } from 'zod';
import { err, ok, type Result } from '../core/index';
import { worstCaseUsd, type Pricing } from './budget';
import { errorFromStatus } from './http';
import type { FetchLike, FetchResponseLike, LlmAdapter, LlmError, LlmReply } from './types';

export const DEFAULT_PROVIDER_BASE_URL = 'https://api.openai.com/v1';

/** OpenAI-compatible chat completions response (also served by several other providers). */
const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
  usage: z
    .object({
      prompt_tokens: z.number().int().min(0),
      completion_tokens: z.number().int().min(0),
    })
    .optional(),
});

/**
 * One cheap-model HTTP call. `apiKey` goes only into the Authorization header; it is never
 * logged, returned, or put in an error message. Cost comes from the reported token usage;
 * if the provider omits usage, the worst case for this request is charged instead.
 */
export function providerAdapter(
  fetchFn: FetchLike,
  apiKey: string,
  model: string,
  opts: { pricing: Pricing; baseUrl?: string },
): LlmAdapter {
  const base = (opts.baseUrl ?? DEFAULT_PROVIDER_BASE_URL).replace(/\/+$/, '');
  return {
    name: `provider(${model})`,
    async complete(req): Promise<Result<LlmReply, LlmError>> {
      let res: FetchResponseLike;
      try {
        res = await fetchFn(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            temperature: 0,
            max_tokens: req.maxOutputTokens,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: req.system },
              { role: 'user', content: req.user },
            ],
          }),
        });
      } catch {
        return err({ kind: 'unavailable', message: 'Could not reach the language model.' });
      }
      if (!res.ok) return err(await errorFromStatus(res));

      let parsed;
      try {
        parsed = completionSchema.safeParse(await res.json());
      } catch {
        parsed = undefined;
      }
      const first = parsed?.success === true ? parsed.data.choices[0] : undefined;
      if (parsed?.success !== true || first === undefined) {
        return err({
          kind: 'bad_output',
          message: 'The language model sent an answer that could not be read.',
        });
      }
      const usage = parsed.data.usage;
      const costUsd =
        usage === undefined
          ? worstCaseUsd(opts.pricing, req.system.length + req.user.length, req.maxOutputTokens)
          : (usage.prompt_tokens * opts.pricing.inputUsdPerMTok +
              usage.completion_tokens * opts.pricing.outputUsdPerMTok) /
            1e6;
      return ok({ text: first.message.content, costUsd, mode: 'live' });
    },
  };
}
