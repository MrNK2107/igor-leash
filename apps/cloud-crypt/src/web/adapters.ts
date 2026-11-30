import {
  createScriptedAdapter,
  httpProxyAdapter,
  type FetchLike,
  type FetchResponseLike,
  type LlmAdapter,
  type Timer,
} from 'leash/llm';
import { z } from 'zod';
import { cloudCryptScripts } from '../scripted/scripts';

/** The scripted adapter: no key, no network. This is the default mode. */
export function createCloudCryptScriptedAdapter(): LlmAdapter {
  return createScriptedAdapter(cloudCryptScripts);
}

/** One example phrase per script, in script order: these are the chips. */
export const EXAMPLE_PHRASES: readonly string[] = cloudCryptScripts.flatMap((s) =>
  s.phrases[0] === undefined ? [] : [s.phrases[0]],
);

/** `fetch` reduced to a GET with an abort signal; the real `fetch` is assignable. */
export type HealthFetch = (
  url: string,
  init: { method: 'GET'; signal?: AbortSignal },
) => Promise<FetchResponseLike>;

const proxyUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((u) => /^https?:\/\//i.test(u), 'must be an http(s) URL');

/**
 * `VITE_PROXY_URL` is the base URL of the proxy Worker. Anything missing or malformed means
 * "no live mode": the site keeps working in scripted mode.
 */
export function readProxyUrl(env: Readonly<Record<string, unknown>>): string | undefined {
  const parsed = proxyUrlSchema.safeParse(env['VITE_PROXY_URL']);
  return parsed.success ? parsed.data.replace(/\/+$/, '') : undefined;
}

/** `GET /health` answers `{ live: boolean, remainingToday?: number }`. */
const healthSchema = z.object({ live: z.boolean(), remainingToday: z.number().optional() });

export type HealthResult = { live: true } | { live: false; reason: string };

export const HEALTH_TIMEOUT_MS = 4000;

export const NO_PROXY_REASON = 'Live AI is not set up for this build (no proxy URL).';

/** Never throws. Live is offered only when the proxy says `{live: true}`. */
export async function checkProxyHealth(
  proxyUrl: string | undefined,
  fetchFn: HealthFetch,
  timer?: Timer,
): Promise<HealthResult> {
  if (proxyUrl === undefined) return { live: false, reason: NO_PROXY_REASON };
  const controller = typeof AbortController === 'undefined' ? undefined : new AbortController();
  const handle =
    timer === undefined || controller === undefined
      ? undefined
      : timer.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetchFn(
      `${proxyUrl}/health`,
      controller === undefined ? { method: 'GET' } : { method: 'GET', signal: controller.signal },
    );
    if (!res.ok) {
      return {
        live: false,
        reason: `Live AI is off right now (health check: HTTP ${res.status}).`,
      };
    }
    const parsed = healthSchema.safeParse(await res.json());
    if (!parsed.success) {
      return { live: false, reason: 'Live AI is off right now (unreadable health answer).' };
    }
    return parsed.data.live
      ? { live: true }
      : { live: false, reason: 'Live AI is switched off or out of budget right now.' };
  } catch {
    return { live: false, reason: 'Live AI could not be reached.' };
  } finally {
    if (timer !== undefined && handle !== undefined) timer.clearTimeout(handle);
  }
}

/** Browser to proxy, `POST <base>/plan`. */
export function createCloudCryptLiveAdapter(proxyUrl: string, fetchFn: FetchLike): LlmAdapter {
  return httpProxyAdapter(`${proxyUrl}/plan`, fetchFn);
}

/** Timer backed by the browser clock; kept here so the store can be tested with a fake. */
export function browserTimer(): Timer {
  return {
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
  };
}
