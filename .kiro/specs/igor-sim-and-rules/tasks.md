# igor-sim-and-rules: tasks

- [x] 1. `types.ts`, `world.ts`, `geometry.ts` with unit tests (sweptCells, bfsDistance, layout sanity: chargers reachable, no robot on shelf).
  Done when: tests pass; `stateSchema.parse(initialWorld(1))` succeeds.
- [x] 2. `apply.ts` (move, battery, charge, pickup/deliver).
  Done when: unit tests per effect pass; property test: `apply` is pure (input state unchanged) and deterministic.
- [x] 3. `catalog.ts` and `compile.ts` binding only (no planner): unknown/unsatisfiable requests yield `resolve` violations.
  Done when: tests for "5 robots", unknown aisle, missing `to` pass.
- [x] 4. `astar.ts` with reservation table.
  Done when: unit tests (corridor swap avoided, wait used) and property test (no vertex/swap conflicts, deterministic by seed) pass.
- [x] 5. Wire planner into `compile` incl. `avoid`.
  Done when: golden: "clear aisle 4, keep out of loading dock" compiles to Ticks that never touch the dock; without `avoid`, dock-bound request compiles through the dock.
- [x] 6. Rules S1, S2, S3 + `*.prop.test.ts` each using `assertRuleHolds` with naive oracles.
  Done when: `npm run test:prop` green; non-vacuity ratio asserted.
- [x] 7. Rules S4, S5, S6 + prop tests.
  Done when: green; S6 test includes robots starting inside the human zone.
- [x] 8. Rules S7, S8 + prop tests.
  Done when: green.
- [x] 9. `igorDomain` assembly + `assertVerifyInvariants` run.
  Done when: invariants test passes with 500 runs.
- [x] 10. Goldens: demo peak rejected with exact plain-English message and S1 (and S6 where applicable); approved headline command; each rejected scripted demo hits its stated rule.
  Done when: golden tests green; no state change observed after rejection.
- [x] 11. `src/scripted/scripts.ts` (>= 7 scripts, several phrasings each) and `src/mcp-server.ts`.
  Done when: scripted adapter test maps each phrase to a plan that `verify` judges as specified; MCP smoke test lists four tools.
- [x] 12. Purity/import test for `src/domain`.
  Done when: test fails on an added DOM/Node/`Math.random` use, passes otherwise.
