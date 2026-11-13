# cloud-crypt-domain-and-rules: design

## Files
```
apps/cloud-crypt/src/domain/
  types.ts          CloudState, Resource, Op zod schemas
  world.ts          seedWorld(): fixed fake infrastructure (data)
  apply.ts          pure Op transition
  cost.ts           monthlyCost(state)
  catalog.ts        catalog(state)
  compile.ts        Plan -> Op[]
  confirm.ts        confirmKey(op) = `confirm:${op.op}:${op.target}`; isDestructive(op, state)
  rules/c1..c6.ts   rules/index.ts
  domain.ts         cloudCryptDomain: Domain<CloudState, Op>
apps/cloud-crypt/src/scripted/scripts.ts
apps/cloud-crypt/src/mcp-server.ts
apps/cloud-crypt/test/
```

## Decisions
- Each plan step expands to one `Op` per resource; `Op` is the unit the rules see, so C4/C5 reason over the Trace (step order matters).
- Grants flow: verify without grants -> rejected C2 with message "Deleting bucket old-logs-2023 needs your confirmation." The UI turns each C2 violation's `subject` into a Confirm checkbox; Apply re-runs `verify` with `grants` set. The plan itself is never modified. Same flow over MCP via `verify_plan.grants`.
- Why this is a good skeleton test: actions are coarse single operations (not Ticks), safety depends on operator-supplied grants and on ordering inside the trace, and cost is a running aggregate. If the core needs any change here, record a `Finding:`.
- Rules operate on the Trace and use `perStep` where possible (C1, C2, C4, C3); C5 and C6 inspect the whole trace.
- C3 checks after each step so a plan cannot pass by deleting later what it created earlier; startup cost counted when scaling up.
- Property-test generators: `arbCloud` (random resources, envs, deps, budgets), `arbOps` biased to prod targets, destructive ops, deletes with live dependents, and cost spikes (non-vacuity). Oracles are naive loops over ops and a recomputed cost.
- Resource names in the catalog are `kind:name` (e.g. `bucket:old-logs-2023`) so the LLM cannot confuse kinds.
