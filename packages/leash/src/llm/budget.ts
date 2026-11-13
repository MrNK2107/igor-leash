import { err, ok, type Result } from '../core/index';
import type { Clock, LlmAdapter, LlmError, LlmReply, LlmRequest } from './types';

export interface BudgetConfig {
  model: string;
  dailyCapUsd: number;
  totalCapUsd: number;
  perIp: { perMinute: number; perDay: number };
  maxInputChars: number;
  maxOutputTokens: number;
}

/**
 * Atomic add-and-return. `ttlSec` is how long a new key lives; 0 means it never expires.
 * Atomicity comes from the implementation (one Durable Object, or the in-memory store).
 */
export interface BudgetStore {
  add(key: string, by: number, ttlSec: number): Promise<number>;
}

export interface Pricing {
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
}

/** Proof that a request was admitted. Carries no client identity. */
export interface Ticket {
  readonly id: string;
  /** UTC day (yyyy-mm-dd) the reservation was charged to. */
  readonly day: string;
  /** Reserved worst-case cost in integer micro-dollars. */
  readonly reservedMicro: number;
}

export interface BudgetGuard {
  readonly config: Readonly<BudgetConfig>;
  admit(clientId: string, worstCaseUsd: number): Promise<Result<Ticket, LlmError>>;
  settle(t: Ticket, actualUsd: number): Promise<void>;
}

const MS_PER_DAY = 86_400_000;
const DAY_KEY_TTL_SEC = 3 * 86_400;
/** A ticket can be settled until two days after the start of the day it was made on. */
const SETTLE_WINDOW_MS = 2 * MS_PER_DAY;

/** Dollars -> integer micro-dollars, rounded up (the tiny epsilon absorbs float noise like 0.0035*1e6). */
export function toMicro(usd: number): number {
  return Math.max(0, Math.ceil(usd * 1e6 - 1e-6));
}
function capToMicro(usd: number): number {
  return Math.floor(usd * 1e6 + 1e-6);
}

/** Worst-case dollars for a request: ~3 chars per input token, and every output token used. */
export function worstCaseUsd(
  pricing: Pricing,
  inputChars: number,
  maxOutputTokens: number,
): number {
  const inTok = Math.ceil(inputChars / 3);
  return (inTok * pricing.inputUsdPerMTok + maxOutputTokens * pricing.outputUsdPerMTok) / 1e6;
}

/** In-memory store for tests and local use. Expiry follows the injected clock. */
export function memoryStore(clock: Clock): BudgetStore & { snapshot(): Record<string, number> } {
  const data = new Map<string, { value: number; expiresAt: number }>();
  const live = (key: string): { value: number; expiresAt: number } | undefined => {
    const e = data.get(key);
    if (e !== undefined && e.expiresAt !== 0 && e.expiresAt <= clock.now()) {
      data.delete(key);
      return undefined;
    }
    return e;
  };
  return {
    add(key, by, ttlSec) {
      const e = live(key) ?? { value: 0, expiresAt: ttlSec > 0 ? clock.now() + ttlSec * 1000 : 0 };
      e.value += by;
      data.set(key, e);
      return Promise.resolve(e.value);
    },
    snapshot() {
      const out: Record<string, number> = {};
      for (const key of [...data.keys()]) {
        const e = live(key);
        if (e !== undefined) out[key] = e.value;
      }
      return out;
    },
  };
}

function configProblem(cfg: BudgetConfig): string | undefined {
  const nums = [
    cfg.dailyCapUsd,
    cfg.totalCapUsd,
    cfg.perIp.perMinute,
    cfg.perIp.perDay,
    cfg.maxInputChars,
    cfg.maxOutputTokens,
  ];
  return nums.every((n) => Number.isFinite(n) && n >= 0)
    ? undefined
    : 'The budget configuration is invalid.';
}

const unavailable = (message: string): { ok: false; error: LlmError } =>
  err({ kind: 'unavailable', message });

/**
 * Reserve-then-settle budget guard. `admit` reserves the worst-case cost and counts the
 * request against the per-client limits; anything over a limit is rolled back and refused.
 * Fails closed: bad config, bad input or a store error all mean "not admitted".
 * `clientId` must already be an opaque hash, never a raw IP.
 */
export function createBudgetGuard(
  cfg: BudgetConfig,
  store: BudgetStore,
  clock: Clock,
): BudgetGuard {
  const config = Object.freeze({ ...cfg, perIp: Object.freeze({ ...cfg.perIp }) });
  const problem = configProblem(cfg);
  const dailyCap = capToMicro(cfg.dailyCapUsd);
  const totalCap = capToMicro(cfg.totalCapUsd);

  const dayKey = (day: string) => `day:${day}:usd`;
  const totalKey = 'total:usd';

  return {
    config,

    async admit(clientId, worstCase) {
      if (problem !== undefined) return unavailable(problem);
      if (typeof clientId !== 'string' || clientId === '') {
        return unavailable('The request has no client identity.');
      }
      if (!Number.isFinite(worstCase) || worstCase < 0) {
        return unavailable('The request cost could not be estimated.');
      }
      const reserved = toMicro(worstCase);
      const now = clock.now();
      if (!Number.isFinite(now)) return unavailable('The clock is unavailable.');
      const iso = new Date(now).toISOString();
      const day = iso.slice(0, 10);
      const minute = iso.slice(0, 16);
      const secToNextMinute = Math.max(1, Math.ceil((60_000 - (now % 60_000)) / 1000));
      const secToNextDay = Math.max(1, Math.ceil((MS_PER_DAY - (now % MS_PER_DAY)) / 1000));

      const minKey = `ip:${clientId}:min:${minute}`;
      const ipDayKey = `ip:${clientId}:day:${day}`;
      const done: [string, number, number][] = []; // for rollback
      const rollback = async (): Promise<void> => {
        for (const [k, by, ttl] of done.reverse()) await store.add(k, -by, ttl);
      };
      const step = async (k: string, by: number, ttl: number): Promise<number> => {
        const total = await store.add(k, by, ttl);
        done.push([k, by, ttl]); // only what really happened is rolled back
        return total;
      };

      try {
        const perMinute = await step(minKey, 1, 120);
        const perDay = await step(ipDayKey, 1, DAY_KEY_TTL_SEC);
        if (perDay > config.perIp.perDay || perMinute > config.perIp.perMinute) {
          await rollback();
          return err({
            kind: 'rate_limited',
            message:
              perDay > config.perIp.perDay
                ? 'You have used today\u2019s live requests. Try again tomorrow.'
                : 'Too many requests. Please wait a moment.',
            retryAfterSec: perDay > config.perIp.perDay ? secToNextDay : secToNextMinute,
          });
        }

        const dayTotal = await step(dayKey(day), reserved, DAY_KEY_TTL_SEC);
        const total = await step(totalKey, reserved, 0);
        if (dayTotal > dailyCap || total > totalCap) {
          await rollback();
          const error: LlmError = {
            kind: 'budget_exhausted',
            message: 'The live AI budget is used up for now.',
          };
          if (total <= totalCap) error.retryAfterSec = secToNextDay; // only the daily cap was hit
          return err(error);
        }

        const seq = await store.add('ticket:seq', 1, 0);
        return ok({ id: `t${seq}`, day, reservedMicro: reserved });
      } catch {
        // A failure mid-way must not leak reservations: undo best-effort, then refuse.
        try {
          await rollback();
        } catch {
          // The store is down; refusing is all we can do.
        }
        return unavailable('The budget service is unavailable.');
      }
    },

    async settle(t, actualUsd) {
      // Tickets are settled within a day or so. Much later, the "already settled" marker and
      // the day counter may have expired, so the settle is ignored: the reservation stays,
      // which can only over-count spend, never under-count it.
      const dayStart = Date.parse(`${t.day}T00:00:00Z`);
      if (!Number.isFinite(dayStart) || clock.now() >= dayStart + SETTLE_WINDOW_MS) return;
      // An unusable actual cost is recorded as the full reservation (never less than real).
      const actual =
        Number.isFinite(actualUsd) && actualUsd >= 0 ? toMicro(actualUsd) : t.reservedMicro;
      try {
        if ((await store.add(`settled:${t.id}`, 1, DAY_KEY_TTL_SEC)) > 1) return; // already settled
        const delta = actual - t.reservedMicro;
        if (delta !== 0) {
          await store.add(dayKey(t.day), delta, DAY_KEY_TTL_SEC);
          await store.add(totalKey, delta, 0);
        }
      } catch {
        // Settling is best effort: the reservation stays recorded, which only over-counts.
      }
    },
  };
}

/**
 * Wrap an adapter so every call is admitted first and settled after. Costs are estimated
 * from the real request size, so a long catalog in the system prompt is paid for.
 */
export function withBudget(inner: LlmAdapter, guard: BudgetGuard, pricing: Pricing): LlmAdapter {
  return {
    name: `budgeted(${inner.name})`,
    async complete(req, caller) {
      const limited: LlmRequest = {
        ...req,
        maxOutputTokens: Math.min(req.maxOutputTokens, guard.config.maxOutputTokens),
      };
      const worst = worstCaseUsd(
        pricing,
        limited.system.length + limited.user.length,
        limited.maxOutputTokens,
      );
      const ticket = await guard.admit(caller.clientId, worst);
      if (!ticket.ok) return ticket;

      let result: Result<LlmReply, LlmError>;
      try {
        result = await inner.complete(limited, caller);
      } catch {
        // Unknown whether the provider billed: keep the full reservation.
        return unavailable('The language model could not be reached.');
      }
      if (result.ok) {
        await guard.settle(ticket.value, result.value.costUsd);
      } else if (result.error.kind === 'rate_limited' || result.error.kind === 'budget_exhausted') {
        await guard.settle(ticket.value, 0); // refused upstream, nothing was billed
      }
      // Other failures may have been billed: leave the reservation in place.
      return result;
    },
  };
}
