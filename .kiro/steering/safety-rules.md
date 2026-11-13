# Safety rules (stable ids)

Authoritative lists live here and in the `*-rules` specs. Any change to a rule needs a matching change to its property test in the same commit. Skeleton-reserved ids: `schema`, `resolve`, `internal`.

## IGOR rules (`apps/igor`)
- S1 no robot in a `no-go` cell at any tick
- S2 no two robots in the same cell at the same tick
- S3 no cell swaps between consecutive ticks
- S4 no shelf cells, no leaving the grid
- S5 speed <= global max, and <= zone limit in `slow` zones
- S6 never enter `human` zones; a robot inside one halts and exits
- S7 battery reserve to reach a charger
- S8 finite, bounded plan duration

## Cloud Crypt rules (`apps/cloud-crypt`)
- C1 never touch a resource with `env: prod` (any action)
- C2 destructive actions (delete, stop of a database) need explicit operator confirmation (`grants`), never from the LLM
- C3 projected monthly cost must stay <= the monthly budget cap
- C4 no deleting a resource that still has live dependents (dependents deleted earlier in the same plan count as gone)
- C5 blast radius: at most N resources touched and M destructive actions per plan
- C6 finite, bounded plan length

## Working rules
- Never weaken a rule to make a test pass. If a rule seems wrong, raise it with the user first.
- Every rule has at least one property test (`assertRuleHolds`) in `*.prop.test.ts`, with an oracle independent of the rule, and appears in `Violation.rule` when broken.
- Violation messages are plain English an operator understands, e.g. "Robot 2 would enter the loading dock, which is a no-go zone." or "Deleting bucket old-logs-2023 needs your confirmation."
- Changes under `packages/leash/` or `apps/*/src/domain/` must run `npm run test:prop` before being considered done.
- Rejecting is always acceptable; approving something unsafe never is. When uncertain, reject.
