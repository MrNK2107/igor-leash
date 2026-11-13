import type { Result } from '../core/index';

/** Injected time source (milliseconds since the Unix epoch). The llm package never reads the clock itself. */
export interface Clock {
  now(): number;
}

/** Injected timer, used only for timeouts. Without one, no timeout is applied. */
export interface Timer {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/**
 * The slice of `fetch` this package needs. The real `fetch` is assignable to it.
 * (The package is built without DOM or Node types, so `typeof fetch` is not available.)
 */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
}
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<FetchResponseLike>;

export interface LlmRequest {
  system: string;
  user: string;
  maxOutputTokens: number;
}

export interface LlmReply {
  text: string;
  costUsd: number;
  mode: 'live' | 'scripted';
  /** Set when a live call was replaced by a scripted answer: why, in plain English. */
  reason?: string;
}

export interface LlmError {
  kind: 'rate_limited' | 'budget_exhausted' | 'unavailable' | 'bad_output';
  message: string;
  retryAfterSec?: number;
}

export interface LlmAdapter {
  readonly name: string;
  /** `clientId` is opaque and already hashed by the caller; it is never a raw IP. */
  complete(req: LlmRequest, caller: { clientId: string }): Promise<Result<LlmReply, LlmError>>;
}

/** Everything `planFromText` can fail with: adapter errors plus oversize input. */
export type PlanError = LlmError | { kind: 'input_too_long'; message: string };
