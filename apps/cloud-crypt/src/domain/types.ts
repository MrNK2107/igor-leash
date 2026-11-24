import { z } from 'zod';

/** A fixed 30-day month, so projected cost is a plain sum of running costs times 30. */
export const DAYS_PER_MONTH = 30;
/** Most instances one scale op may ask for. */
export const MAX_SCALE = 100;

export const ENVS = ['prod', 'staging', 'dev'] as const;
export const KINDS = ['instance-group', 'bucket', 'database'] as const;
export const STATUSES = ['running', 'stopped', 'deleted'] as const;
export const OPS = ['scale', 'stop', 'start', 'delete', 'snapshot'] as const;

export type Env = (typeof ENVS)[number];
export type Kind = (typeof KINDS)[number];
export type Status = (typeof STATUSES)[number];
export type OpName = (typeof OPS)[number];

/**
 * Whole US dollars. `costPerDay` of an instance group is per instance.
 * `usedBy` lists the ids (`kind:name`) of the resources that depend on this one.
 */
const common = {
  name: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  env: z.enum(ENVS),
  ageDays: z.number().int().min(0),
  costPerDay: z.number().int().min(0),
  status: z.enum(STATUSES),
  usedBy: z.array(z.string().min(1)),
};

export const resourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('instance-group'), count: z.number().int().min(0), ...common }),
  z.object({ kind: z.literal('bucket'), ...common }),
  z.object({ kind: z.literal('database'), ...common }),
]);
export type Resource = z.infer<typeof resourceSchema>;

/** Stable id of a resource: `kind:name`, e.g. `bucket:old-logs-2023`. Ops and grants use it. */
export function resourceId(r: { kind: Kind; name: string }): string {
  return `${r.kind}:${r.name}`;
}

export const stateSchema = z
  .object({
    resources: z.array(resourceSchema),
    monthlyBudgetCap: z.number().int().min(0),
  })
  .superRefine((s, ctx) => {
    const ids = new Set<string>();
    for (const r of s.resources) {
      const id = resourceId(r);
      if (ids.has(id)) ctx.addIssue({ code: 'custom', message: `Duplicate resource ${id}.` });
      ids.add(id);
    }
    for (const r of s.resources) {
      for (const dep of r.usedBy) {
        if (!ids.has(dep)) {
          ctx.addIssue({
            code: 'custom',
            message: `${resourceId(r)} is used by unknown resource ${dep}.`,
          });
        }
        if (dep === resourceId(r)) {
          ctx.addIssue({ code: 'custom', message: `${dep} cannot use itself.` });
        }
      }
    }
  });
export type CloudState = z.infer<typeof stateSchema>;

/** The unit the rules see: one operation on one resource. `count` is for `scale` only. */
export const opSchema = z
  .object({
    op: z.enum(OPS),
    target: z.string().min(1),
    count: z.number().int().min(0).max(MAX_SCALE).optional(),
  })
  .strict();
export type Op = z.infer<typeof opSchema>;
