// Cloudflare Worker: a thin, spend-capped door in front of one cheap LLM.
// All budget logic is the skeleton's `createBudgetGuard` (via `withBudget`); this file is glue:
// routing, CORS, input validation, client-id hashing, and error-to-status mapping.
// It never logs. Prompts, client addresses and keys are not written anywhere.
import {
  createBudgetGuard,
  withBudget,
  worstCaseUsd,
  type BudgetStore,
  type Clock,
  type FetchLike,
  type LlmError,
  type Pricing,
} from 'leash/llm';
import { providerAdapter } from 'leash/llm/provider';
import { z } from 'zod';
import { durableBudgetStore } from './budgetDO';
import { declaredVerbs, isPlanShapedReply, parseUserText } from './guard';

export { BudgetDO } from './budgetDO';

/** Non-secret variables (wrangler.toml `[vars]`) and secrets (`wrangler secret put`), all strings. */
export interface EnvVars {
  /** Secret. Provider API key. */
  LLM_API_KEY?: string;
  /** Secret. Mixed into the daily client-id hash. */
  SALT_SECRET?: string;
  LLM_MODEL?: string;
  LLM_BASE_URL?: string;
  PRICE_INPUT_USD_PER_MTOK?: string;
  PRICE_OUTPUT_USD_PER_MTOK?: string;
  DAILY_CAP_USD?: string;
  TOTAL_CAP_USD?: string;
  LIVE_ENABLED?: string;
  ALLOWED_ORIGINS?: string;
  PER_IP_PER_MINUTE?: string;
  PER_IP_PER_DAY?: string;
  MAX_INPUT_CHARS?: string;
  MAX_OUTPUT_TOKENS?: string;
  MAX_SYSTEM_CHARS?: string;
}

export interface Env extends EnvVars {
  BUDGET: DurableObjectNamespace;
}

export interface Deps {
  store: BudgetStore;
  clock: Clock;
  /** Used for the provider call only. */
  fetchFn: FetchLike;
  /** Isolate-level memory for `/health`. Without it every call reads the Durable Object. */
  healthCache?: HealthCache;
}

export interface HealthCache {
  entry:
    { configKey: string; at: number; body: { live: boolean; remainingToday: number } } | undefined;
}

export function createHealthCache(): HealthCache {
  return { entry: undefined };
}

// ---------- configuration ----------

const numberVar = (fallback: number) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : Number(v)))
    .pipe(z.number().finite().min(0));
const intVar = (fallback: number) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : Number(v)))
    .pipe(z.number().int().min(1).max(1_000_000));
const textVar = (fallback: string) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : v));

const configSchema = z.object({
  LLM_MODEL: textVar('gpt-4o-mini'),
  LLM_BASE_URL: textVar(''),
  PRICE_INPUT_USD_PER_MTOK: numberVar(0.15),
  PRICE_OUTPUT_USD_PER_MTOK: numberVar(0.6),
  DAILY_CAP_USD: numberVar(2),
  TOTAL_CAP_USD: numberVar(40),
  PER_IP_PER_MINUTE: intVar(6),
  PER_IP_PER_DAY: intVar(40),
  MAX_INPUT_CHARS: intVar(280),
  MAX_OUTPUT_TOKENS: intVar(512),
  MAX_SYSTEM_CHARS: intVar(8000),
});

/** Room for the repair suffix that `planFromText` appends to the user's text on a retry (shape checked in guard.ts). */
export const REPAIR_ALLOWANCE_CHARS = 1200;
/** How long one `/health` answer is reused inside an isolate, so a flood does not reach the Durable Object. */
const HEALTH_CACHE_MS = 15_000;
const MAX_BODY_CHARS = 32_768;
const PROVIDER_TIMEOUT_MS = 15_000;
const DAY_KEY_TTL_SEC = 3 * 86_400;

interface Config {
  model: string;
  baseUrl: string | undefined;
  pricing: Pricing;
  dailyCapUsd: number;
  totalCapUsd: number;
  perMinute: number;
  perDay: number;
  maxInputChars: number;
  maxOutputTokens: number;
  maxSystemChars: number;
}

function parseConfig(env: EnvVars): Config | undefined {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) return undefined;
  const c = parsed.data;
  return {
    model: c.LLM_MODEL,
    baseUrl: c.LLM_BASE_URL === '' ? undefined : c.LLM_BASE_URL,
    pricing: {
      inputUsdPerMTok: c.PRICE_INPUT_USD_PER_MTOK,
      outputUsdPerMTok: c.PRICE_OUTPUT_USD_PER_MTOK,
    },
    dailyCapUsd: c.DAILY_CAP_USD,
    totalCapUsd: c.TOTAL_CAP_USD,
    perMinute: c.PER_IP_PER_MINUTE,
    perDay: c.PER_IP_PER_DAY,
    maxInputChars: c.MAX_INPUT_CHARS,
    maxOutputTokens: c.MAX_OUTPUT_TOKENS,
    maxSystemChars: c.MAX_SYSTEM_CHARS,
  };
}

/** Live mode is on only when the kill switch says so and both secrets exist. */
function isConfigured(env: EnvVars): boolean {
  return (
    env.LIVE_ENABLED?.trim().toLowerCase() === 'true' &&
    (env.LLM_API_KEY ?? '') !== '' &&
    (env.SALT_SECRET ?? '') !== ''
  );
}

// ---------- CORS and responses ----------

/** Exact origins, or `https://*.example.pages.dev` to allow every subdomain (preview builds). */
export function originAllowed(origin: string, list: string | undefined): boolean {
  for (const raw of (list ?? '').split(',')) {
    const entry = raw.trim();
    if (entry === '') continue;
    if (entry === origin) return true;
    const star = entry.indexOf('*.');
    if (star !== -1) {
      const prefix = entry.slice(0, star);
      const suffix = entry.slice(star + 1); // ".example.pages.dev"
      if (
        origin.startsWith(prefix) &&
        origin.endsWith(suffix) &&
        origin.length > prefix.length + suffix.length &&
        !origin.slice(prefix.length, origin.length - suffix.length).includes('/')
      ) {
        return true;
      }
    }
  }
  return false;
}

function corsHeaders(origin: string | null): Record<string, string> {
  if (origin === null) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-expose-headers': 'retry-after',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

function respond(
  status: number,
  body: unknown,
  origin: string | null,
  extra: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...corsHeaders(origin),
      ...extra,
    },
  });
}

const STATUS_OF: Record<LlmError['kind'], number> = {
  rate_limited: 429,
  budget_exhausted: 402,
  unavailable: 503,
  bad_output: 502,
};

function errorResponse(error: LlmError, origin: string | null): Response {
  const extra: Record<string, string> =
    error.retryAfterSec === undefined ? {} : { 'retry-after': String(error.retryAfterSec) };
  return respond(STATUS_OF[error.kind], error, origin, extra);
}

const unavailable = (message: string, origin: string | null): Response =>
  errorResponse({ kind: 'unavailable', message }, origin);

// ---------- client identity ----------

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Parses an IPv6 text address into 8 groups, or undefined. Handles `::` and a trailing dotted IPv4. */
function parseIpv6(text: string): number[] | undefined {
  let s = text.split('%')[0] ?? '';
  const dot = s.lastIndexOf('.');
  if (dot !== -1) {
    const colon = s.lastIndexOf(':');
    const v4 = parseIpv4(s.slice(colon + 1));
    if (v4 === undefined) return undefined;
    const hex = (a: number, b: number) => ((a << 8) | b).toString(16);
    s = `${s.slice(0, colon + 1)}${hex(v4[0] ?? 0, v4[1] ?? 0)}:${hex(v4[2] ?? 0, v4[3] ?? 0)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return undefined;
  const side = (part: string | undefined): string[] =>
    part === undefined || part === '' ? [] : part.split(':');
  const head = side(halves[0]);
  const tail = halves.length === 2 ? side(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return undefined;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return undefined;
    out.push(parseInt(g, 16));
  }
  return out.length === 8 ? out : undefined;
}

function parseIpv4(text: string): number[] | undefined {
  const parts = text.split('.');
  if (parts.length !== 4) return undefined;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p) || Number(p) > 255) return undefined;
    out.push(Number(p));
  }
  return out;
}

/**
 * The string that identifies a client for rate limits: the full address for IPv4 (also when it
 * arrives IPv4-mapped inside IPv6), the /64 prefix for IPv6, because one subscriber usually owns
 * a whole /64 and can rotate through all of it. Unparseable input shares one `unknown` bucket.
 */
export function clientAddressKey(ip: string): string {
  const text = ip.trim();
  const v4 = parseIpv4(text);
  if (v4 !== undefined) return v4.join('.');
  const g = parseIpv6(text);
  if (g === undefined) return 'unknown';
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    return [(g[6] ?? 0) >> 8, (g[6] ?? 0) & 255, (g[7] ?? 0) >> 8, (g[7] ?? 0) & 255].join('.');
  }
  return `${g
    .slice(0, 4)
    .map((x) => x.toString(16))
    .join(':')}::/64`;
}

/** SHA-256 over address, UTC day and secret salt: unlinkable across days, never stored raw. */
export async function hashClient(ip: string, day: string, salt: string): Promise<string> {
  return sha256Hex(`${ip}|${day}|${salt}`);
}

// ---------- routes ----------

const planBodySchema = z.object({
  system: z.string().min(1),
  user: z.string().min(1),
  maxOutputTokens: z.number().int().min(1).max(1_000_000),
});

async function handlePlan(
  request: Request,
  env: EnvVars,
  deps: Deps,
  origin: string | null,
): Promise<Response> {
  const cfg = parseConfig(env);
  if (cfg === undefined) return unavailable('Live AI is not configured correctly.', origin);
  if (!isConfigured(env)) return unavailable('Live AI is switched off.', origin);

  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_CHARS) {
    return respond(413, { kind: 'bad_output', message: 'The request is too large.' }, origin);
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return respond(
      400,
      { kind: 'bad_output', message: 'The request body could not be read.' },
      origin,
    );
  }
  if (text.length > MAX_BODY_CHARS) {
    return respond(413, { kind: 'bad_output', message: 'The request is too large.' }, origin);
  }
  let parsed;
  try {
    parsed = planBodySchema.safeParse(JSON.parse(text));
  } catch {
    parsed = undefined;
  }
  if (parsed?.success !== true) {
    return respond(
      400,
      {
        kind: 'bad_output',
        message: 'The request must be JSON with system, user and maxOutputTokens.',
      },
      origin,
    );
  }
  const body = parsed.data;

  const userText = parseUserText(body.user, cfg.maxInputChars);
  if (
    (!userText.ok && userText.reason === 'too_long') ||
    body.user.length > cfg.maxInputChars + REPAIR_ALLOWANCE_CHARS ||
    body.system.length > cfg.maxSystemChars
  ) {
    return respond(
      413,
      {
        kind: 'bad_output',
        message: `That request is too long (limit ${cfg.maxInputChars} characters).`,
      },
      origin,
    );
  }

  // Open-relay guard: only Leash's own prompt shape goes upstream, and a repair retry must have
  // the exact shape `buildRepairPrompt` writes. Checked before any budget is spent.
  const verbs = declaredVerbs(body.system);
  if (verbs === undefined || !userText.ok) {
    return respond(
      400,
      { kind: 'bad_input', message: 'This proxy only plans actions for the Leash demos.' },
      origin,
    );
  }

  const day = new Date(deps.clock.now()).toISOString().slice(0, 10);
  const clientId = await hashClient(
    clientAddressKey(request.headers.get('cf-connecting-ip') ?? 'unknown'),
    day,
    env.SALT_SECRET ?? '',
  );
  const guard = createBudgetGuard(
    {
      model: cfg.model,
      dailyCapUsd: cfg.dailyCapUsd,
      totalCapUsd: cfg.totalCapUsd,
      perIp: { perMinute: cfg.perMinute, perDay: cfg.perDay },
      maxInputChars: cfg.maxInputChars,
      maxOutputTokens: cfg.maxOutputTokens,
    },
    deps.store,
    deps.clock,
  );
  const adapter = withBudget(
    providerAdapter(deps.fetchFn, env.LLM_API_KEY ?? '', cfg.model, {
      pricing: cfg.pricing,
      ...(cfg.baseUrl === undefined ? {} : { baseUrl: cfg.baseUrl }),
    }),
    guard,
    cfg.pricing,
  );

  const result = await adapter.complete(
    { system: body.system, user: body.user, maxOutputTokens: body.maxOutputTokens },
    { clientId },
  );
  if (!result.ok) return errorResponse(result.error, origin);
  const { text: replyText, costUsd, mode } = result.value;
  // The guard has already settled the real cost; a non-plan reply is still refused.
  if (!isPlanShapedReply(replyText, verbs)) {
    return errorResponse(
      { kind: 'bad_output', message: 'The model did not return a plan.' },
      origin,
    );
  }
  return respond(200, { text: replyText, costUsd, mode }, origin);
}

/**
 * `GET /health` -> `{live, remainingToday}`. `remainingToday` is the USD still available
 * today (the smaller of the daily and the total cap). The counter keys below are the
 * skeleton guard's internal names (`day:<date>:usd`, `total:usd`); `worker.test.ts` fails if
 * they drift, because `remainingToday` would stop falling after a request.
 */
async function handleHealth(env: EnvVars, deps: Deps, origin: string | null): Promise<Response> {
  const cfg = parseConfig(env);
  if (cfg === undefined || !isConfigured(env)) {
    return respond(200, { live: false, remainingToday: 0 }, origin);
  }
  const cacheKey = JSON.stringify(cfg);
  const cached = deps.healthCache?.entry;
  const nowMs = deps.clock.now();
  if (
    cached !== undefined &&
    cached.configKey === cacheKey &&
    nowMs - cached.at < HEALTH_CACHE_MS &&
    nowMs >= cached.at
  ) {
    return respond(200, cached.body, origin, { 'cache-control': 'public, max-age=15' });
  }
  let remainingMicro: number;
  try {
    const day = new Date(deps.clock.now()).toISOString().slice(0, 10);
    const spentToday = await deps.store.add(`day:${day}:usd`, 0, DAY_KEY_TTL_SEC);
    const spentTotal = await deps.store.add('total:usd', 0, 0);
    remainingMicro = Math.max(
      0,
      Math.min(
        Math.floor(cfg.dailyCapUsd * 1e6 + 1e-6) - spentToday,
        Math.floor(cfg.totalCapUsd * 1e6 + 1e-6) - spentTotal,
      ),
    );
  } catch {
    return respond(200, { live: false, remainingToday: 0 }, origin);
  }
  // A full-size request: biggest system prompt, biggest typed text plus a repair suffix, biggest reply.
  const oneRequestMicro = Math.ceil(
    worstCaseUsd(
      cfg.pricing,
      cfg.maxSystemChars + cfg.maxInputChars + REPAIR_ALLOWANCE_CHARS,
      cfg.maxOutputTokens,
    ) * 1e6,
  );
  const answer = {
    live: remainingMicro >= oneRequestMicro,
    remainingToday: Math.floor(remainingMicro / 100) / 10_000,
  };
  if (deps.healthCache !== undefined) {
    deps.healthCache.entry = { configKey: cacheKey, at: nowMs, body: answer };
  }
  return respond(200, answer, origin, { 'cache-control': 'public, max-age=15' });
}

/** The whole Worker as a function of its dependencies, so tests need no runtime. */
export async function handleRequest(request: Request, env: EnvVars, deps: Deps): Promise<Response> {
  const origin = request.headers.get('origin');
  try {
    if (origin !== null && !originAllowed(origin, env.ALLOWED_ORIGINS)) {
      return respond(403, { kind: 'unavailable', message: 'This origin is not allowed.' }, null);
    }
    const { pathname } = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return origin === null
        ? new Response(null, { status: 204 })
        : new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (pathname === '/health') {
      if (request.method !== 'GET')
        return respond(405, { error: 'method not allowed' }, origin, { allow: 'GET' });
      return await handleHealth(env, deps, origin);
    }
    if (pathname === '/plan') {
      if (request.method !== 'POST')
        return respond(405, { error: 'method not allowed' }, origin, { allow: 'POST' });
      return await handlePlan(request, env, deps, origin);
    }
    return respond(404, { error: 'not found' }, origin);
  } catch {
    // No details: the message could contain request data.
    return unavailable('The proxy hit an unexpected error.', origin);
  }
}

const providerFetch: FetchLike = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });

/** Lives as long as the isolate. */
const isolateHealthCache = createHealthCache();

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const stub = env.BUDGET.get(env.BUDGET.idFromName('global'));
    return handleRequest(request, env, {
      store: durableBudgetStore({ fetch: (url, init) => stub.fetch(url, init) }),
      clock: { now: () => Date.now() },
      fetchFn: providerFetch,
      healthCache: isolateHealthCache,
    });
  },
};
