import {
  BRIDGE_URL,
  createBridgeClient,
  type BridgeClient,
  type BridgeFetch,
  type BridgeResult,
  type GateVerdict,
  type PlanRequest,
} from './bridge';
import { sendBlock, type RosLive } from './rosSlice';

/**
 * The console's way to the leash-bridge HTTP API in ROS live mode (igor-ros2 design 9). The
 * HTTP client itself is `bridge.ts` (state, e-stop, reset, plan, all zod-parsed); this adds the
 * one rule the browser enforces before sending: no plan goes out while the ROS world is not the
 * one on screen. The bridge and the gate refuse such a plan too; the browser just says so first.
 */

export { BRIDGE_URL, createBridgeClient };
export type { BridgeClient, BridgeFetch, GateVerdict, PlanRequest };

/** Send an approved plan to ROS unless the live slice says not to (the reason comes back). */
export async function sendPlan(
  client: BridgeClient,
  live: RosLive,
  req: PlanRequest,
): Promise<BridgeResult<GateVerdict>> {
  const block = sendBlock(live);
  if (block !== null) return { ok: false, reason: block };
  return client.plan(req);
}
