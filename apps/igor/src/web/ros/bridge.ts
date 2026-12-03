import { z } from 'zod';

/**
 * Browser client for the local leash-bridge (deploy/leash-bridge, igor-amr design 12): read the
 * state, engage the e-stop, request a reset, forward an approved plan to the ROS gate. Every
 * response is parsed with zod; anything unexpected becomes a plain-English reason, never a throw.
 * The bridge listens on 127.0.0.1 only and its CORS allows only the Vite dev and preview origins.
 */

export const BRIDGE_URL = 'http://127.0.0.1:8787';

export interface BridgeResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}
export type BridgeFetch = (
  url: string,
  init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string },
) => Promise<BridgeResponse>;

export type BridgeResult<T> = { ok: true; value: T } | { ok: false; reason: string };

const reasonText = z.string().max(500);

export const estopStateSchema = z.object({
  engaged: z.boolean(),
  reason: z.string().max(500),
  source: z.string().max(64).optional(),
});

/** `GET /state`: only the fields the console reads; the rest is ignored. */
export const bridgeStateSchema = z.object({
  map: z.string().max(64),
  scenario: z.string().max(64),
  seed: z.number().int(),
  connected: z.boolean(),
  estop: estopStateSchema,
});
export type BridgeState = z.infer<typeof bridgeStateSchema>;

const engagedSchema = z.object({ status: z.literal('engaged'), reason: reasonText });
const resetSentSchema = z.object({
  status: z.literal('sent'),
  target: z.string().max(32),
  seq: z.number().int().min(0),
});
const refusedSchema = z.object({ status: z.enum(['refused', 'error']), reason: reasonText });

const violationSchema = z.object({
  rule: z.string().max(64),
  message: z.string().max(1000),
  step: z.number().int().optional(),
  subject: z.string().max(64).optional(),
});

export const proofSummarySchema = z.object({
  status: z.enum(['proved', 'counterexample', 'timeout', 'skipped']),
  checked: z.number().int().min(0),
  proved: z.number().int().min(0),
  ms: z.number().int().min(0),
  z3_version: z.string().max(32),
});
export type ProofSummary = z.infer<typeof proofSummarySchema>;

/**
 * A ROS-side verdict: the bridge's `POST /plan` reply (`source` "gate" or "leash") or a
 * recorded `Verdict` event (`plan_id`). `proofs` is null when the gate did not run Z3.
 */
export const gateVerdictSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  source: z.string().max(16),
  planId: z.string().max(32).optional(),
  plan_id: z.string().max(32).optional(),
  violations: z.array(violationSchema).max(200),
  proofs: proofSummarySchema.nullable().optional(),
  /**
   * Rule ids the bridge's Leash checked. Recordings made before S9 do not carry it: their Leash
   * checked S1-S8, and the console says S9 was not checked rather than showing a tick for it.
   */
  rules: z.array(z.string().max(16)).max(32).optional(),
});
export type GateVerdict = z.infer<typeof gateVerdictSchema>;

export interface PlanRequest {
  map: string;
  scenario: string;
  seed: number;
  plan: unknown;
}

export interface BridgeClient {
  state(): Promise<BridgeResult<BridgeState>>;
  estop(reason?: string): Promise<BridgeResult<{ reason: string }>>;
  reset(reason: string): Promise<BridgeResult<{ seq: number }>>;
  plan(req: PlanRequest): Promise<BridgeResult<GateVerdict>>;
}

const OFFLINE = 'The leash-bridge is not reachable on 127.0.0.1:8787.';

export function createBridgeClient(fetchFn: BridgeFetch, base = BRIDGE_URL): BridgeClient {
  const call = async <T>(
    path: string,
    method: 'GET' | 'POST',
    body: unknown,
    ok: z.ZodType<T>,
  ): Promise<BridgeResult<T>> => {
    let res: BridgeResponse;
    try {
      res = await fetchFn(`${base}${path}`, {
        method,
        ...(method === 'POST'
          ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }
          : {}),
      });
    } catch {
      return { ok: false, reason: OFFLINE };
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return { ok: false, reason: `The bridge answered ${res.status} without JSON.` };
    }
    const good = ok.safeParse(json);
    if (res.ok && good.success) return { ok: true, value: good.data };
    const refused = refusedSchema.safeParse(json);
    if (refused.success) return { ok: false, reason: refused.data.reason };
    return { ok: false, reason: `The bridge sent an unexpected answer (${res.status}).` };
  };

  return {
    state: () => call('/state', 'GET', undefined, bridgeStateSchema),
    async estop(reason) {
      const r = await call('/estop', 'POST', reason === undefined ? {} : { reason }, engagedSchema);
      return r.ok ? { ok: true, value: { reason: r.value.reason } } : r;
    },
    async reset(reason) {
      const r = await call('/reset', 'POST', { target: 'fleet', reason }, resetSentSchema);
      return r.ok ? { ok: true, value: { seq: r.value.seq } } : r;
    },
    plan: (req) => call('/plan', 'POST', req, gateVerdictSchema),
  };
}
