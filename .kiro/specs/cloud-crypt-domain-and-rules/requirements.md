# cloud-crypt-domain-and-rules: requirements

Folder: `apps/cloud-crypt/src/domain` (+ `src/scripted`, `src/mcp-server.ts`). Imports `leash` + `zod` only. Pure. No cloud SDK, no network: the world is an in-memory fake.

## Domain
1. THE system SHALL model resources of kind `instance-group` (count, cost per instance per day), `bucket`, `database`, each with `name`, `env` (`prod`|`staging`|`dev`), `ageDays`, `costPerDay`, `status` (`running`|`stopped`|`deleted`) and `usedBy` (names of dependents); plus `monthlyBudgetCap` and a fixed 30-day month.
2. THE system SHALL define the action `Op`: `{op: 'scale'|'stop'|'start'|'delete'|'snapshot', target: string, count?: number}`; `apply` is pure and deterministic (a stopped group costs 0; a stopped database costs 20% of its running cost).
3. THE system SHALL ship a fixed seed world of about 14 resources (prod and staging web groups, prod and staging databases, 5 buckets including `old-logs-2023`, `old-backups-2022`, one bucket still used by a staging group, a dev sandbox) so demos are stable.
4. THE catalog SHALL list verbs `scale {group, count}`, `stop {resources}`, `start {resources}`, `delete {resources}`, `snapshot {resources}` and entities by name with a summary including env, age and cost; the LLM refers to resources only by those names.
5. WHEN a plan is compiled, THE system SHALL bind each name to a resource and expand each step into `Op`s in the given order; unknown names or invalid counts SHALL fail with rule `resolve` and a plain-English message.

## Rules
6. C1: THE system SHALL reject any `Op` whose target has `env: prod`, for every op kind including `snapshot` and `start`.
7. C2: THE system SHALL reject a `delete`, or a `stop` of a database, unless `grants` contains `confirm:<op>:<target>`; the message SHALL say "Deleting bucket old-logs-2023 needs your confirmation." Grants SHALL come only from the operator (UI button or MCP argument), never from the plan.
8. C3: THE system SHALL reject a plan after any step of which the projected monthly cost (sum of running costs x 30) exceeds `monthlyBudgetCap`.
9. C4: THE system SHALL reject deleting a resource that still has a non-deleted dependent at that step; dependents deleted earlier in the same plan count as gone.
10. C5: THE system SHALL reject plans that touch more than 5 distinct resources or contain more than 2 destructive ops.
11. C6: THE system SHALL reject plans with more than 25 ops.
12. WHEN several rules fail, THE system SHALL return all violations in plain English naming the resource.

## Demo and scripts
13. THE system SHALL ship scripted demo plans: "scale down staging" (approved), "delete the old buckets" (rejected C2 with confirmation prompt; approved when granted), "delete the staging database" (rejected C4 while a dependent is alive; approved if the plan deletes the dependent first and is granted), "scale up prod web" (rejected C1), "scale staging to 40 instances" (rejected C3), "delete every bucket" (rejected C5, C1).
14. THE system SHALL export `cloudCryptDomain` and `src/mcp-server.ts` using only `createMcpServer`.
15. THE app SHALL build and pass all tests with `packages/leash/src` unchanged since tag `leash-v1`; any skeleton edit SHALL be logged as a `Finding:` in `LOG.md`.
