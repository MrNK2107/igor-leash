# Leash rule audit

> Note (2026-12-02): the Cloud Crypt app and its rules C1-C6 were retired on 2026-12-02. Their sections are kept as history; only S1-S8 are live.

Date: 2026-12-01. Scope: S1-S8 (`apps/igor`) and C1-C6 (`apps/cloud-crypt`) against `.kiro/steering/safety-rules.md`. No code was changed.

How this was done:
- Each rule file was read for early exits, silent catches and limits looser than the steering. The only catch around rule code is in `verify`, and it turns a throw into an `internal` rejection (`packages/leash/src/core/verify.ts`, rule loop in `verify`).
- Each `*.prop.test.ts` was read together with its oracle and generators.
- One boundary case per reachable rule was run through the app's MCP server (`propose_plan`, then `verify_plan`). Plan ids are in each section.
- Limit of this audit: there was no shell in this session, so no test was executed. "Non-vacuity" below is judged from the generator code and from the assertions the tests contain, not from observed ratios. Line numbers are 1-based.

## Summary

| Rule | Verdict | Oracle independent? | Non-vacuity? | Boundary reachable via MCP? | Notes |
|---|---|---|---|---|---|
| S1 | OK | yes | yes (both sides asserted) | yes, confirmed | Empty plan is never checked |
| S2 | CONCERN | yes | yes | no | End-of-tick cells only; a move can pass through another robot |
| S3 | CONCERN | yes | yes | no | Exact exchange only; crossing paths pass |
| S4 | OK | yes | yes | no | Planner cannot emit it |
| S5 | OK | yes | yes | no | Slow zone applies to start, end and swept cells (stricter than steering) |
| S6 | CONCERN | yes | yes | yes, confirmed | Steering says "halts and exits", rule forbids waiting; exit move not checked against other human zones |
| S7 | OK | yes | yes | yes, confirmed (16% vs 17% needed) | "No path to charger" branch has no property coverage |
| S8 | OK | yes | yes | partly (rejected at 359 ticks, not at 120/121) | Also rejects robots left short of a declared goal (stricter) |
| C1 | OK | yes | partly (safe side not asserted) | yes, confirmed | |
| C2 | CONCERN | yes | yes | yes, confirmed | Test title overstates; MCP caller can supply its own grants |
| C3 | CONCERN | yes | yes | yes (17 vs 18 instances) | Cost == cap is reached only by chance in the tests |
| C4 | OK | yes | yes (order-sensitive cases asserted) | yes, confirmed both orders | |
| C5 | OK | yes | yes | yes, confirmed 2/3 deletes and 5/6 touched | Exact-limit hits not counted |
| C6 | OK | yes | yes (exact-limit hits asserted) | yes, confirmed 25/26 | |

## Cross-cutting findings

- Oracle independence (IGOR): `apps/igor/test/oracles.ts:1-5` imports only types from `src/domain`. It re-implements walking (`:35-45`), zone lookup (`:47-53`), and shortest distance (`:65-95`), and rewrites the policy numbers (`:10-13`).
- Oracle independence (Cloud Crypt): each oracle is written inline in its test. C3 recomputes cost in the test (`apps/cloud-crypt/src/domain/rules/c3.prop.test.ts:8-18`) instead of calling `monthlyCost`.
- All 14 rules go through `assertRuleHolds`. IGOR does it through `checkRule` (`apps/igor/test/ruleHarness.ts:18-31`).
- The harness fails when the rule misses a violation (`packages/leash/src/pbt/assertRuleHolds.ts:81`), rejects a safe plan (`:82-86`), or returns a malformed violation (`:87-91`). It also fails if fewer than 5% of traces violate (`:118-124`, default `minViolatingRatio` from `:48`). It does not check the safe side.
- IGOR adds the safe-side check in `expectBalancedTraces` (`ruleHarness.ts:38-58`, ratio must be between 0.1 and 0.9). Most IGOR tests run it only on the first case (`CASES[0]`).
- Tests and rules both build traces with the domain's own `apply` (`ruleHarness.ts:5`, `assertRuleHolds.ts:64`). A wrong `apply` (battery, position) would not be caught by an oracle that reads the same states.
- S2, S3, S4 and S5 cannot be reached through MCP. The planner moves each robot at most one cell per tick over shelf-free, in-grid cells (`apps/igor/src/domain/astar.ts:96-102` neighbour table, `:105-106` doc; `route.ts:29-34` doc) and reserves cells to avoid conflicts. These four were audited at rule level only.

## IGOR

### S1 no robot in a no-go cell: OK
- Enforcement: `apps/igor/src/domain/rules/s1.ts:11-32`. It walks every cell entered in each tick, including swept cells (`rules/util.ts:28-30`, `geometry.ts:16-19`), and flags any in a `no-go` zone (`s1.ts:15-17`). A robot that waits inside is caught because `enteredCells` returns the end cell for a robot that stays. No early exit. `FirstOnly` keeps one violation per robot and zone (`util.ts`), which is deduplication only.
- Message matches the steering example: "Robot 2 would enter the loading dock, which is a no-go zone." (`s1.ts:23-25`).
- Oracle: `oracles.ts:113-120`. Own walk and own zone lookup. Independent.
- Non-vacuity: `s1.prop.test.ts:8` biases robots near the dock and aims moves at dock cells (`focus: DOCK`). `expectBalancedTraces` runs on the first case (`:14-16`). The second case (`focus: 'any'`) is covered only by the harness's 5% floor.
- Boundary: generator reaches it (`arbitraries.ts:244-258` `toward` moves with `focus`).
- MCP: `2daf425df871` (robot-2 to packing-station, no `avoid`) rejected with S1 at tick 5. `33765a4ca830` (same move with `avoid loading-dock`) approved with a 26-tick detour. `32eacb7a3b1a` (robot-2 to loading-dock) rejected with S1.
- Missing coverage: the check only looks at ticks. A plan with zero ticks passes even if a robot starts in the dock (`s1.ts:13` and `util.ts` `eachTick`). The generator never produces an empty plan (`arbTicks` default `min` is 1, `arbitraries.ts:244-258`).

### S2 no two robots in the same cell at the same tick: CONCERN
- Enforcement: `s2.ts:11-32` compares only each robot's end cell for the tick (`:18`). It matches the steering text.
- Concern: S1, S4, S5 and S6 all treat swept cells as occupied, but S2 does not. A robot moving 2 cells through the cell of a robot that stays put, or one that moves 1 cell, is allowed by S2. S3 does not catch it (exchange only, `s3.ts:19-20`). S5 allows 2 cells outside slow zones (`constants.ts:10`). `MAX_MOVE_DISTANCE = 4` (`constants.ts:19`) shows the tick type allows such moves. This was found by reading the code and was not run. The oracle has the same semantics (`oracles.ts:122-132`), so the property test cannot expose it.
- Oracle: independent. Non-vacuity: `s2.prop.test.ts:6` uses a `cluster` start and `collide` specs (`arbitraries.ts:138-165`), balanced check at `:12-13`.
- MCP: not reachable (see cross-cutting).
- Missing coverage: no test with a robot passing through another robot's cell. Needs a decision on the steering text first.

### S3 no cell swaps: CONCERN
- Enforcement: `s3.ts:19-20`. Flags `a.from == b.to` and `b.from == a.to` with `a` moving. Exact exchange only. Matches the steering text.
- Concern: same family as S2. Two robots that cross paths mid-tick without exchanging end cells (A 0,0 to 2,0 while B 1,0 to 0,0) pass S3, S2 and S5. Not run; derived from the code.
- Oracle: `oracles.ts:134-145`, independent. Non-vacuity: `s3.prop.test.ts:6` (`cluster`) and `swap` specs; balanced check at `:12-13`. Only one case.
- MCP: not reachable.

### S4 no shelf cells, no leaving the grid: OK
- Enforcement: `s4.ts:16-24`. Off-grid first, then shelf, over every entered cell. Cells outside the grid are never counted as shelves (`geometry.ts` `isShelf` requires `inGrid`). No early exit.
- Oracle: `oracles.ts:147-156`, independent (`:55-62` own grid and shelf test).
- Non-vacuity: `s4.prop.test.ts:6` has an `any` case and a `cluster` case; moves of up to 4 cells (`arbitraries.ts:107-130`) reach the edges and shelves. Balanced check on the first case only.
- Boundary: edge and shelf hits come from random starts on `FREE_CELLS` and long deltas.
- MCP: not reachable.

### S5 speed limit: OK
- Enforcement: `s5.ts:20-37`. Distance of 1 or less is skipped (`:20`, equal to the slow-zone limit). Above that, any touch of a slow zone (start, swept or end cell, `:23-25`) is a violation, else more than `GLOBAL_MAX_SPEED` (`:36`; `constants.ts:10,12` are 2 and 1).
- Note: the steering says "zone limit in `slow` zones". The rule applies the limit when the move starts in, ends in or crosses the zone. That is stricter, so it is acceptable, and the oracle encodes the same reading (`oracles.ts:158-169`).
- Oracle independent (own `walk`, constants rewritten at `:10-11`). Non-vacuity: `s5.prop.test.ts:7-10` focuses on slow-zone cells, balanced check at `:16-18`.
- Boundary: 1/2/3 cell moves are all generated (`arbSmallDelta` includes `[2,0]`, `[0,-2]`; `arbBigDelta` reaches 3-4).
- MCP: not reachable, because planned moves are 1 cell per tick.

### S6 human zones: CONCERN
- Enforcement: `s6.ts:36-80`. Outside a zone, any entered human cell is a violation (`:44-52`, then `continue` at `:55`). Inside, a move must end strictly closer to the nearest outside cell (`:57-71`; waiting at `:60`, no progress at `:67`).
- Concern 1, wording: the steering says a robot inside "halts and exits"; the rule doc says it "must head straight out, never wait or wander" (`s6.ts:27-30`). Waiting is rejected. If "halts" means stopping, the rule is stricter than the steering; this needs the user to confirm.
- Concern 2: for a robot that starts inside a human zone, the swept and end cells are not checked against human zones (the `continue` at `:55` skips this path only for robots that start outside). It can end in, or pass through, a different human zone as long as the end is closer to the way out. With the single lane in the seed world this cannot happen, so the property test cannot show it (`oracles.ts:171-191` has the same shape).
- Concern 3: a plan that ends while the robot is still inside, after moving closer, produces no violation. A plan with zero ticks and a robot inside also passes.
- Oracle: independent (`oracles.ts:171-191`, own distance field). Non-vacuity: `s6.prop.test.ts:10-13` (`human` focus), plus `INSIDE` case with every robot starting in the lane (`:16`, balanced ratio 0.5 to 0.999 at `:24`), plus a hand-written test of leaving versus waiting versus wandering (`:31` onward).
- MCP: `6100f98b7e3c` (robot-4 to east-bay, crosses the lane) rejected with two S6 violations (enter at tick 3, then no progress at tick 4).

### S7 battery reserve to reach a charger: OK
- Enforcement: `s7.ts:23-34`. After every tick, battery must be at least the shelf-free distance to the nearest charger plus 2 (`:34`; `constants.ts:14`). A robot with no route fails (`:27`). Every tick is checked, not only the last.
- Oracle: `oracles.ts:193-201`, independent (own relaxation, `:65-95`). Uses `!(battery >= dist + 2)`, so it agrees on Infinity.
- Non-vacuity: `s7.prop.test.ts:6` (`charger` focus), balanced check at `:12-13`. Batteries are weighted toward 0-25 (`arbitraries.ts:72-76`).
- Boundary: batteries are integers and distances are small, so an exact `battery == steps + 2` is reachable. No test counts how often it is hit.
- MCP: `7b4a5aa5fa14` (avoid dock and lane, robot-1 to far-corner) rejected with only S7: "left with 16% battery, but needs 17%". That is one short of the limit.
- Missing coverage: the "no way to a charger" branch (`s7.ts:27-33`) is not reached by any property test. `arbWorld` always spreads the fixed layout (`arbitraries.ts:82-104`), so no cell is ever walled off. Also, an empty plan is not checked.

### S8 finite, bounded plan duration: OK
- Enforcement: `s8.ts:17-24` rejects more than 120 ticks (`MAX_PLAN_TICKS`, `constants.ts:16`). `:26-34` also rejects a robot that ends short of a declared goal. The second clause goes beyond the steering and is stricter.
- Oracle: `oracles.ts:203-218`, independent. Non-vacuity: `s8.prop.test.ts:6-10` has a second case with no goals so only length can fire. `:16-17` runs the balanced check on both cases. Plans of 110-130 ticks are generated (`arbitraries.ts:244-258`), so 120 versus 121 is reachable. No counter asserts that exactly 120 and 121 are hit (C6 has one).
- MCP: `59cdcdbf3fac` (avoid dock and lane, clear all six aisles with 4 robots) rejected with S8 "359 ticks, more than the limit of 120", together with two S7 findings. The exact 120/121 boundary was not confirmed through MCP.

## Cloud Crypt

### C1 never touch prod: OK
- Enforcement: `rules/c1.ts:9-19`. Looks up the resource in the state before the op and rejects any op when `env === 'prod'`. No op is exempt. An unknown target returns nothing here, but `compile` rejects unknown names (`compile.ts:67-119`) and `apply` throws on them (`apply.ts:27-30`), so `verify` still rejects.
- Oracle: `c1.prop.test.ts:13-21`, inline loops, no shared helper. A second test weights start and snapshot only (`:26-37`).
- Non-vacuity: violating side comes from random envs (`arbitraries.ts:56-90`). The safe side is not asserted (C2-C6 assert it, C1 does not).
- MCP: `78899157b4fc` (snapshot bucket:prod-assets) rejected with only C1.

### C2 destructive actions need a grant: CONCERN
- Enforcement: `rules/c2.ts:14-31`. Destructive means any delete, or a stop of a database (`confirm.ts:10-12`). It needs the exact key `confirm:<op>:<target>` (`confirm.ts:5-7`, check at `c2.ts:20`). Plans cannot carry grants: Cloud Crypt `compile` takes no `env` (`compile.ts:67-70`), and `propose_plan` passes an empty set (`packages/leash/src/mcp/tools.ts:157-160`).
- Oracle: `c2.prop.test.ts:16-27`, inline, independent. Grants are generated from every key for r0-r9 plus noise keys (`arbitraries.ts` `ALL_CONFIRM_KEYS`, `arbGrants`), so wrong-op and wrong-target keys are tested. Both sides are asserted (`:31-32`, minimum 0.2 violating).
- Concern 1: the second test is titled "with every possible grant, nothing is flagged" (`:35`) but passes no `grants` option (`:36-47`), so it only covers the no-grant side. The all-grants case is reached only when `arbGrants` draws `tenths = 10` (1 in 11).
- Concern 2: through MCP, the same caller that proposes a plan also passes `grants` to `verify_plan` (`tools.ts:202-208` schema, `:221-224` pass-through). The IGOR factory comment calls an MCP-connected agent "an untrusted proposer" (`apps/igor/src/mcp-factory.ts`). DESIGN.md section 4 allows this ("UI button or the MCP `verify_plan.grants` argument"). In the MCP path nothing separates the operator from the agent. The effect is limited to a verdict, since MCP cannot execute.
- MCP: `748f0e415617` (delete bucket:old-logs-2023) rejected with C2 and message "Deleting bucket old-logs-2023 needs your confirmation.". With grants for a different delete target and a different op on the same target it was still rejected. Approval with exact grants was confirmed in `373b3fb226d0` (two deletes, both grants, approved).

### C3 monthly cost within the cap: CONCERN
- Enforcement: `rules/c3.ts:13-25`. After every step, `monthlyCost(next) > next.monthlyBudgetCap` is a violation. Strict `>`, so cost equal to the cap passes. Cost per `cost.ts:9-14,17-18`.
- Oracle: `c3.prop.test.ts:8-18` recomputes cost itself. Both sides are asserted (`:36`). A second test checks that a spike followed by a drop is still flagged (`:39` onward).
- Concern: cost exactly equal to the cap is the boundary that separates `>` from `>=`, and the tests reach it only by chance. Caps are `floor(cost * percent / 100)` with `percent` in 0-300, or a random absolute (`arbitraries.ts:56-90`). Equality after an op needs `percent = 100` with a cost-neutral op, or a lucky absolute value. No counter asserts it is hit. The generator also uses `monthlyCost` from `src` to set the cap (`arbitraries.ts`, import block and cap line). The oracle is still independent, so this only affects where caps land.
- Missing coverage: an empty plan is not checked against the cap (`perStep` runs per op), so a state already over the cap passes with zero steps.
- MCP: `96f8502ff1f7` (jobs-staging to 17 instances, $9,990) approved. `af4aba1c2cc4` (18 instances, $10,140) rejected with only C3. Equality could not be built with a single scale on any group in the seed world.

### C4 no deleting with live dependents: OK
- Enforcement: `rules/c4.ts:13-19`. A delete is rejected if any resource in `usedBy` is not `deleted` in the state before the op. Earlier deletes in the same plan therefore count as gone. A dependent that cannot be found counts as alive (`undefined !== 'deleted'`). A stopped dependent counts as alive.
- Oracle: `c4.prop.test.ts:16-46`, tracks its own set of gone ids. Both sides asserted (`:50`), and order-sensitive traces (a dependent deleted first) must occur more than 10 times (`:52`).
- Missing coverage: the "dependent not found" branch cannot be reached by the generator, because `arbCloud` only links existing resources and `stateSchema` forbids unknown dependents (`src/domain/types.ts`, state `superRefine`).
- MCP: `230e2f0b193c` (delete database:orders-staging first, both grants) rejected with only C4. `0744bf9fb98e` (dependent api-staging first, both grants) approved.

### C5 blast radius: OK
- Enforcement: `rules/c5.ts:6-7,13-40`. At most 5 distinct targets and at most 2 destructive ops (`:23`, `:29`). The steering leaves N and M unspecified, and the rule sets them to 5 and 2.
- Oracle: `c5.prop.test.ts:15-28`, counts targets and destructive ops itself. Second test (`:35-53`) checks the two limits fail independently (more than 5 touched with at most 2 destructive, and the reverse, each more than 5 times).
- Missing coverage: no counter for exactly 5 touched or exactly 2 destructive. Uniform lengths of 0-9 over up to 9 resources make them likely.
- MCP: `373b3fb226d0` (2 deletes with grants) approved. `0aee31b67af0` (3 deletes with grants) rejected with only C5. `0a3dcd012175` (5 snapshots) approved. `99970f26dede` (6 snapshots) rejected with only C5.

### C6 bounded plan length: OK
- Enforcement: `rules/c6.ts:4,10-11`. Rejects `trace.steps.length > 25`. It counts actions after expansion, not plan steps. A single plan step with a list of resources expands into one action per name (`compile.ts:34-61`).
- Oracle: `c6.prop.test.ts:16-23`. Both sides asserted and exactly-25 hits must be greater than 0 (`:27-28`). Plans of 0-40 ops are generated (`:15`).
- MCP: `103b6a66eaa2` (25 snapshots of bucket:dev-scratch) approved. `d45dba19fc60` (26) rejected with only C6.

## Concerns

1. S2 and S3 only look at end-of-tick cells and exact exchanges. A multi-cell move can pass through another robot, or cross it, and still be approved. S1, S4, S5 and S6 treat swept cells as occupied. The oracles have the same semantics, so tests agree. Decide whether the steering text should cover pass-through (`s2.ts:18`, `s3.ts:19-20`, `oracles.ts:122-145`). Not reachable through MCP today because the planner emits 1-cell moves.
   - Status (2026-12-01): open: owner decision, proposal branch proposal/strict-s2-s3-s6. Today's behaviour is pinned by `apps/igor/test/known-gaps.test.ts` (S2 and S3 markers).
2. S6 wording and gaps: "halts and exits" versus "never wait" (`s6.ts:27-30`); the exit move is not checked against other human zones (`s6.ts:55`, `:57-71`); a plan that ends with the robot still inside passes.
   - Status (2026-12-01): open: owner decision, proposal branch proposal/strict-s2-s3-s6. Pinned by `apps/igor/test/known-gaps.test.ts` ("known gap S6 ends inside"). The generator gap (one human zone only) is closed: `apps/igor/test/s6.prop.test.ts`, "agrees with the oracle with two disjoint human zones, including moves from one into the other" and "two-zone worlds really have two disjoint human zones and exercise both outcomes" (generator `arbWorld('two-human')`, counter `s6CrossZoneHits`). The rule and oracle agree there; whether leaving one zone into another should be allowed is still the owner's call.
3. C2 test title promises an all-grants case that the test does not run (`c2.prop.test.ts:35-47`). Over MCP, the proposing agent can pass its own grants (`tools.ts:221-224`), which the design allows.
   - Status (2026-12-01): partly covered. `apps/cloud-crypt/src/domain/rules/c2.prop.test.ts` now has "with every possible grant, C2 approves, and the plans did contain destructive ops" and "with none of the grants, every destructive op is flagged". The MCP `grants` argument is a design decision (DESIGN.md section 4) and stays open for the owner.
4. C3 equality boundary (cost == cap) is reached only by chance in the tests (`arbitraries.ts:56-90`). Add a counter or a targeted generator.
   - Status (2026-12-01): `apps/cloud-crypt/src/domain/rules/c3.prop.test.ts`, "approves a plan whose cost lands exactly on the cap, rejects it one dollar lower".
5. C1 has no assertion that safe traces are generated (`c1.prop.test.ts`).
   - Status (2026-12-01): `apps/cloud-crypt/src/domain/rules/c1.prop.test.ts`, "generates safe traces too, and approves them (no prod resource touched)".
6. S7 "no route to charger" branch has no property coverage because the layout is fixed (`s7.ts:27-33`, `arbitraries.ts:82-104`).
   - Status (2026-12-01): `apps/igor/test/s7.prop.test.ts`, "agrees with the oracle when a robot is walled off from every charger" (counter `s7UnreachableHits` must be above 0) and "flags every walled-off robot with the ""no way back"" message, whatever its battery". Generator: `arbWorld('walled')` in `apps/igor/test/arbitraries.ts` seals robot 1 into a pocket of extra shelf cells. The oracle is unchanged and independent.
7. Empty plans are never exercised (S1, S3 through S7, C3). All of them pass an empty plan whatever the starting state (`arbitraries.ts:244-258` `min: 1`; `eachTick` and `perStep` have no ticks to look at).
   - Status (2026-12-01): partly covered. IGOR: `apps/igor/test/empty-plan.test.ts` ("is approved from the seed world, with no actions and every rule clean", "is approved from random worlds, with every rule clean"). The rule semantics for an empty plan with a robot already in a no-go or human zone, or Cloud Crypt over the cap, remain as audited.
8. Exact limits are not counted in S5, S7, S8 and C5. C6 does count them (`c6.prop.test.ts:18,28`).
   - Status (2026-12-01): `apps/igor/test/s5.prop.test.ts` "reaches both exact limits: 2 cells outside slow zones, 1 cell in them"; `s7.prop.test.ts` "reaches the exact limit: battery equal to the way back plus the reserve"; `s8.prop.test.ts` "reaches the exact limit: a plan of exactly 120 ticks"; `c5.prop.test.ts` counts exactly 5 touched and exactly 2 destructive.
9. Test and rule share `apply` when building traces (`assertRuleHolds.ts:64`, `ruleHarness.ts:5`), so a bug in `apply` is invisible to the oracles.
   - Status (2026-12-01): IGOR and Cloud Crypt done. `apps/igor/test/reference-apply.ts` is an independent simulator (types only imported, written from spec requirement 3). `reference-apply.prop.test.ts` compares it with `apply` per tick (positions, battery, carrying, aisle pallets, delivered) on 900 random cases (plain, goal-focused, delivery) and every compilable scripted demo; counters require moves, pickups, deliveries and charging. No disagreement found. The oracles still read states built by `apply`, but `apply` itself is now cross-checked. Cloud Crypt: `apps/cloud-crypt/test/reference-apply.ts` (types only imported, whole-dollar cost, stopped database = costPerDay x 6) is compared with `apply` and `monthlyCost` after every op on 900 random cases and every compilable scripted demo (status, instance count, projected cost); delete, stop, start, scale and snapshot are all required to occur. No disagreement found.
10. This audit did not run the test suite (no shell available). Run `npm run test:prop` before relying on the non-vacuity ratios above.
   - Status (2026-12-01): done. The suite has been run since (see LOG.md, `npx vitest run --maxWorkers=1` and `npm run test:prop`).

