# leash-core: requirements

Package: `packages/leash/src/core` (export `leash`). Imports only `zod`.

1. WHEN a plan value is passed to `verify`, THE system SHALL parse it with `planSchemaFor(domain.catalog(state))` and, on failure, return `rejected` with a violation whose `rule` is `schema` and whose message is plain English.
2. WHEN a plan contains a verb, entity name or enum value not in the catalog, or any numeric/string value in a `ref` position, THE system SHALL reject it with rule `schema`.
3. WHEN `Domain.compile` returns an error, THE system SHALL return `rejected` with those violations (rule `resolve` for unbound names) and SHALL NOT call `apply`.
4. WHEN compile succeeds, THE system SHALL build a `Trace` by folding `apply` over the actions and run every `Rule.check` on it.
5. IF any rule returns one or more violations, THEN THE system SHALL return `rejected` with all violations, ordered by `step` then `rule` id, with no duplicates.
6. IF `compile`, `apply` or any `Rule.check` throws, THEN THE system SHALL return `rejected` with rule `internal` and SHALL NOT rethrow.
7. WHEN no rule reports a violation, THE system SHALL return `approved` carrying a branded `VerifiedPlan`.
8. THE system SHALL make `execute` and `replay` accept only a `VerifiedPlan` (compile-time brand), and `execute` SHALL return the same final state as the last step of `replay`.
9. WHEN `verify` is called twice with equal domain, state, plan, grants and seed, THE system SHALL return deeply equal verdicts.
10. THE system SHALL provide `createRng(seed)` (mulberry32) whose sequence is identical for equal seeds, and SHALL contain no use of `Date.now`, `Math.random`, DOM or Node APIs.
11. WHEN `grants` is supplied, THE system SHALL expose it read-only on `Trace.grants`; the plan SHALL have no way to set it.
12. THE system SHALL provide `perStep` to build a rule from a per-transition function, attaching the step index to each violation.
13. THE system SHALL reserve rule ids `schema`, `resolve`, `internal` and reject a domain whose rule ids are duplicated or use a reserved id (at `verify` time: rejected with `internal`).
