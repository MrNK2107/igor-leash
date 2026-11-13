import { z } from 'zod';

/** A catalog name, e.g. "aisle-4". The LLM may only emit these, never ids or coordinates. */
export type Ref = { ref: string };
/** `string` is only valid for enum args. */
export type ArgValue = Ref | readonly Ref[] | number | boolean | string;
export interface PlanStep {
  verb: string;
  args: Record<string, ArgValue>;
}
export interface Plan {
  summary: string;
  steps: readonly PlanStep[];
}

export type ArgSpec =
  | { kind: 'ref'; entity: string; many?: boolean }
  | { kind: 'int'; min: number; max: number }
  | { kind: 'enum'; values: readonly string[] };
export interface VerbSpec {
  description: string;
  args: Record<string, ArgSpec>;
}
export interface Catalog {
  verbs: Record<string, VerbSpec>;
  entities: Record<string, readonly { name: string; summary: string }[]>;
}

const MAX_SUMMARY_CHARS = 500;

function argSchema(spec: ArgSpec, catalog: Catalog): z.ZodType {
  switch (spec.kind) {
    case 'ref': {
      const names = (catalog.entities[spec.entity] ?? []).map((e) => e.name);
      // An entity with no names can never be referenced: nothing validates.
      if (names.length === 0) return z.never();
      const one = z.object({ ref: z.enum(names as [string, ...string[]]) }).strict();
      return spec.many === true ? z.array(one).min(1) : one;
    }
    case 'int':
      return z.number().int().min(spec.min).max(spec.max);
    case 'enum':
      if (spec.values.length === 0) return z.never();
      return z.enum(spec.values as [string, ...string[]]);
  }
}

/**
 * Zod schema for plans over `catalog`. Unknown verbs, unknown names, extra keys
 * (such as `x`/`y`), and numbers or strings in a ref position all fail to parse.
 */
export function planSchemaFor(catalog: Catalog): z.ZodType<Plan> {
  const stepSchemas = Object.entries(catalog.verbs).map(([verb, spec]) => {
    const shape: Record<string, z.ZodType> = {};
    for (const [argName, argSpec] of Object.entries(spec.args)) {
      shape[argName] = argSchema(argSpec, catalog);
    }
    return z.object({ verb: z.literal(verb), args: z.object(shape).strict() }).strict();
  });
  const step =
    stepSchemas.length === 0
      ? z.never()
      : z.discriminatedUnion(
          'verb',
          stepSchemas as [(typeof stepSchemas)[number], ...typeof stepSchemas],
        );
  const schema = z
    .object({ summary: z.string().max(MAX_SUMMARY_CHARS), steps: z.array(step) })
    .strict();
  // The parsed shape is structurally a Plan; zod's inferred output is just wider.
  return schema as unknown as z.ZodType<Plan>;
}
