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
- S9 load-aware motion: a robot carrying a pallet at the start of a tick moves at most 1 cell in it, and never reverses (180°) between consecutive loaded moves (waits keep the heading; 90° corners allowed; the pickup move is unloaded, so the robot turns before it lifts)

## Retired cloud-operator rules
Retired with the app on 2026-12-02 (C1-C6 live in git history).

## ROS 2 side
- `igor_gate` re-checks S1, S2, S4, S6 and S9 independently in Python; a disagreement with Leash is a rejection plus a logged `Finding:`.
- `igor_monitor` enforces S1 and S6 at runtime on Gazebo poses (stop the robot, publish a violation).

## Working rules
- Never weaken a rule to make a test pass. If a rule seems wrong, raise it with the user first.
- Every rule has at least one property test (`assertRuleHolds`) in `*.prop.test.ts`, with an oracle independent of the rule, and appears in `Violation.rule` when broken.
- Violation messages are plain English an operator understands, e.g. "Robot 2 would enter the loading dock, which is a no-go zone." or "Deleting bucket old-logs-2023 needs your confirmation."
- Changes under `packages/leash/` or `apps/*/src/domain/` must run `npm run test:prop` before being considered done.
- Rejecting is always acceptable; approving something unsafe never is. When uncertain, reject.
