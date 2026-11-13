# cloud-crypt-domain-and-rules: tasks

- [ ] 1. `types.ts`, `world.ts`, `cost.ts` with unit tests (seed world validates, costs add up).
  Done when: `stateSchema.parse(seedWorld())` passes; cost tests pass.
- [ ] 2. `apply.ts` for scale/stop/start/delete/snapshot.
  Done when: unit tests per op; property test: `apply` pure and deterministic.
- [ ] 3. `catalog.ts`, `compile.ts` (binding, expansion, `resolve` failures).
  Done when: tests for unknown names, negative counts, ordered expansion pass.
- [ ] 4. Rules C1, C2 (+ `confirm.ts`) with prop tests via `assertRuleHolds`.
  Done when: `npm run test:prop` green; C2 test covers grants present/absent and a plan trying to smuggle a grant-like arg (rejected by schema).
- [ ] 5. Rules C3, C4 + prop tests.
  Done when: green; C4 covers dependents deleted earlier in the same plan.
- [ ] 6. Rules C5, C6 + prop tests.
  Done when: green with non-vacuity ratio asserted.
- [ ] 7. `cloudCryptDomain` assembly + `assertVerifyInvariants`.
  Done when: invariants test passes with 500 runs.
- [ ] 8. Goldens for all scripted demos in requirement 13, including grant flow.
  Done when: golden tests assert rule ids and exact plain-English messages.
- [ ] 9. `scripts.ts` (>= 7 scripts, multiple phrasings) and `mcp-server.ts`.
  Done when: scripted adapter and MCP smoke tests pass.
- [ ] 10. Skeleton reuse check: run `scripts/check-leash-frozen.mjs` against `leash-v1`.
  Done when: no diff in `packages/leash/src`, or each change has a `Finding:` line (script exits 0). Record result in LOG.md.
- [ ] 11. Purity/import test for `src/domain` and "no import from apps/igor".
  Done when: tests pass.
