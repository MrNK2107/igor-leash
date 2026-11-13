# igor-sim-and-rules: requirements

Folder: `apps/igor/src/domain` (+ `src/scripted`, `src/mcp-server.ts`). Imports `leash` + `zod` only. Pure: no DOM, Node APIs, `Date.now`, `Math.random`.

## Simulation
1. THE system SHALL model a 20x14 grid warehouse with shelves, aisles (`aisle-1`..`aisle-6`, holding pallets), a packing station, two chargers, 4 robots (`robot-1`..`robot-4`, each with cell, battery 0-100, carrying flag) and zones: `loading-dock` (`no-go`), `forklift-lane` (`human`), `slick-floor` (`slow`).
2. THE system SHALL define an action `Tick`: a list of robot moves `{robot, to}`; unlisted robots wait. A move may cover Manhattan distance up to 4 (so rules have something to catch); cells are swept x then y.
3. WHEN `apply` runs a Tick, THE system SHALL update positions, spend 1 battery per cell moved, add 5 battery per tick at a charger while waiting, pick up a pallet on arrival at a non-empty aisle end, and deliver at the packing station.
4. THE system SHALL be deterministic for equal seed and commands; seed is used only for A* tie-breaking.

## Planning
5. WHEN a plan step `move_robots`, `clear_aisle` or `charge` is compiled, THE system SHALL bind every `ref` to a catalog entity and fail with rule `resolve` and a plain-English message for any name that does not bind or any request that cannot be satisfied (e.g. asks for 5 robots when 4 exist).
6. THE planner SHALL use A* per robot over shelf-free in-grid cells with a space-time reservation table, so planned Ticks have no vertex or swap conflicts between robots it plans.
7. THE planner SHALL treat zones as passable unless an `avoid` step names them; with `avoid`, it SHALL route around those zones when a route exists, and otherwise fail with `resolve`.
8. THE planner SHALL NOT perform safety checking beyond shelves and grid bounds; the verifier is the only authority on zones, speed and battery.

## Rules (each is a `Rule`, id appears in `Violation.rule`)
9. S1: THE system SHALL reject any plan in which a robot occupies, or sweeps through, a `no-go` cell at any tick, with a message naming the robot, tick and zone.
10. S2: THE system SHALL reject any plan in which two robots share a cell at the same tick.
11. S3: THE system SHALL reject any plan in which two robots exchange cells between consecutive ticks.
12. S4: THE system SHALL reject any move that enters or sweeps a shelf cell or leaves the grid.
13. S5: THE system SHALL reject any move with distance greater than the global max speed (2), or greater than 1 if its start, end or swept cells are in a `slow` zone.
14. S6: THE system SHALL reject any move that enters a `human` zone; and WHEN a robot starts a tick inside one, THE system SHALL require its move to strictly reduce its walking distance to the nearest outside cell (it never waits or wanders inside).
15. S7: THE system SHALL reject any plan after which a robot's battery is below the cost of the shortest shelf-free path to the nearest charger plus a reserve of 2.
16. S8: THE system SHALL reject any plan longer than 120 ticks, and any plan whose final tick still has a robot mid-path to a declared goal.
17. WHEN several rules fail, THE system SHALL return all violations, each message plain English naming robot, tick and reason (examples in `.kiro/steering/safety-rules.md`).

## Demo and scripts
18. THE system SHALL ship scripted demo plans (data) for: "send two robots to clear aisle 4, keep everyone out of the loading dock" (approved), "send robot 2 through the loading dock to the charger" (rejected S1), "send robot 3 across the forklift lane" (rejected S6), "send robot 1 to the far corner on low battery" (rejected S7), plus 3 other approved ones.
19. THE system SHALL expose `igorDomain` and `src/mcp-server.ts` using only `createMcpServer`.
