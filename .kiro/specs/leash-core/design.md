# leash-core: design

Signatures: `DESIGN.md` section 3 (core block). This doc records decisions.

## Files
```
src/core/result.ts      Result, ok(), err()
src/core/plan.ts        Ref, Plan, Catalog, ArgSpec, planSchemaFor
src/core/domain.ts      Domain, Env, Rule, Trace, Violation, perStep
src/core/rng.ts         Rng, createRng (mulberry32)
src/core/verify.ts      verify, execute, replay, VerifiedPlan brand
src/core/index.ts       public exports only
```

## Decisions
- `planSchemaFor` builds a `z.discriminatedUnion` over verbs from the catalog; ref args become `z.object({ref: z.enum(names)}).strict()` so extra keys like `x`/`y` fail.
- Rules see the whole `Trace`, not one step, so C4 (dependents deleted earlier) and S3 (swaps) need no special API. `perStep` covers the common case.
- Actions can be coarse (IGOR: one joint Tick; a coarse action can also be one operation). The skeleton does not care.
- Operator confirmation is `grants: ReadonlySet<string>`, a plain string namespace owned by each domain. Core never interprets it.
- `verify` is total: one try/catch around the pipeline, converting throws to `internal`. Rejecting on uncertainty is a feature.
- `VerifiedPlan` is created only inside `verify.ts` via a module-private factory; the brand is a `unique symbol` not exported.
- Violations sorted with a stable comparator (step asc, rule id, subject) for determinism.
- Result and error types use discriminated unions; no classes.
