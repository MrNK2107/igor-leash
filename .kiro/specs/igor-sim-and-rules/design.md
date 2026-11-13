# igor-sim-and-rules: design

## Files
```
apps/igor/src/domain/
  types.ts          WarehouseState, Tick, Cell, Zone zod schemas
  world.ts          initialWorld(seed): fixed layout (data), zones, chargers
  apply.ts          pure Tick transition
  catalog.ts        catalog(state): verbs + entities
  astar.ts          A* with reservation table (space-time)
  compile.ts        Plan -> Tick[] (bind refs, call planner, merge robot paths)
  rules/s1..s8.ts   one file per rule, exported via rules/index.ts
  geometry.ts       sweptCells(from,to), bfsDistance(grid, from, targets)
  domain.ts         igorDomain: Domain<WarehouseState, Tick>
apps/igor/src/scripted/scripts.ts   Script[] for createScriptedAdapter
apps/igor/src/mcp-server.ts
apps/igor/test/ *.test.ts, *.prop.test.ts
```

## Decisions
- Layout is fixed data, not random, so videos and goldens are stable. Seed only breaks A* ties.
- Verbs: `move_robots {robots: robot[], to: place}`, `clear_aisle {aisle: aisle, robots: int 1-4}`, `charge {robots: robot[]}`, `avoid {zones: zone[]}`. `avoid` is a constraint step that applies to the whole plan.
- A* edges: 4-neighbour and wait, cost 1. Reservation table: `Map<tickIndex, Set<cellKey>>` for vertices plus edge reservations for swaps. Robots are planned in id order for determinism; max horizon 60 ticks, then `resolve` failure.
- Rules never import planner code or `geometry.bfsDistance` is shared with S6/S7 implementations, but oracles in prop tests re-implement distance naively (independent).
- Rule messages are built from `describeCell` helpers: "Robot 2 would enter the loading dock (no-go zone) at tick 7."
- S6's "exit" requirement: distance-to-outside computed by BFS over shelf-free cells; a move is legal if the new distance is smaller.
- S7 uses shortest path ignoring other robots (optimistic for the robot, so the check is conservative enough only if the reserve covers detours; reserve 2 plus oracle uses the same definition, documented). If uncertain, reject.
- Property-test generators (test-only): `arbWorld` (random robots, batteries, positions on free cells), `arbTicks` (random walks with long jumps), plus targeted generators that bias toward zones for non-vacuity.
- Property test per rule: `assertRuleHolds(S1, {oracle: naive nested loops})`, etc. Planner property tests: random start/goal sets produce Ticks with no S2/S3/S4 violations and deterministic output.
