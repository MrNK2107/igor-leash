import { z } from 'zod';
import { err, ok, type Result } from 'leash';

/** Node name -> what the operator calls it, in the order they are checked. */
export const SAFETY_NODES = [
  ['leash_gate', 'The gate'],
  ['igor_executor', 'The executor'],
  ['igor_monitor', 'The monitor'],
] as const;

/** A lifecycle report older than this (sim time) counts as no report. */
export const LIFECYCLE_MAX_AGE_MS = 3000;

/**
 * `/igor/ui/lifecycle` (std_msgs/String JSON from igor_ui_relay, 2 Hz):
 * `{"t": <sim ms>, "nodes": {"leash_gate": "active", ...}}`.
 */
export const lifecycleSchema = z.object({
  t: z.number().int().min(0),
  nodes: z.record(z.string().max(64), z.string().max(32)),
});
export type LifecycleReport = z.infer<typeof lifecycleSchema>;

export function parseLifecycle(text: string): LifecycleReport | undefined {
  try {
    const parsed = lifecycleSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Refuses unless gate, executor and monitor are all `active`, naming the first that is not. */
export function checkLifecycle(
  report: LifecycleReport | undefined,
  nowMs: number,
): Result<true, string> {
  if (report === undefined) return err('No lifecycle report from ROS yet, so no plan is sent.');
  if (nowMs - report.t > LIFECYCLE_MAX_AGE_MS) {
    return err('The lifecycle report from ROS is older than 3 s, so no plan is sent.');
  }
  for (const [node, label] of SAFETY_NODES) {
    const state = report.nodes[node] ?? 'unknown';
    if (state !== 'active') return err(`${label} is not active (state: ${state}).`);
  }
  return ok(true);
}
