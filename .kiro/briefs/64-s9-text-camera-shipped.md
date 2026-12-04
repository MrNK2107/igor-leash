# Run 64: docs say what shipped: the gate re-checks S9, and the camera and worker are in

Budget: text-only task. Edit only the lines listed here. No ROS, no Gazebo, no app code except the one demo.ts string.
Memory: `NODE_OPTIONS=--max-old-space-size=2048`; vitest `--maxWorkers=1`.

## Facts (verified by the orchestrator)
- Since run 56 the Python gate re-checks **S1, S2, S4, S6 and S9** (`ros/igor_gate`; `ros/README.md` lines 10 and 33 are already correct; use them as the reference wording).
- Since runs 59/59b/62 (commit 306475a) the camera, walking worker and dynamic person zones have shipped:
  `igor_perception` -> `/igor/dynamic_zones` -> relay -> bridge adds `human` zones -> Leash S6. Headless
  ros:demo beat 7 passes (48/48 overall), and beat 2 got a real S6 rejection while the worker was in view.

## Edit
1. `.kiro/steering/safety-rules.md:20`, `.kiro/steering/ros2.md:14`, `README.md:37` and `:96`,
   `ABOUT.md:22`, `DESIGN.md:163` and `:210` (the S1/S2/S4/S6 list in the gate check order): add S9.
   In DESIGN.md:163, drop "checked by Leash only so far".
2. `.kiro/steering/product.md:27`: S9 is now re-checked by the Python gate. The camera has shipped (spec igor-amr §14, task 27),
   so it may be in the pitch: one short clause, no new claims.
3. `deploy/leash-bridge/src/demo.ts` around line 1367 (the generated "How the run is made honest" text):
   `Python S1/S2/S4/S6 and Z3` -> `Python S1/S2/S4/S6/S9 and Z3`. Do not edit `docs/ros-demo-run.md` by hand
   (it is generated; the orchestrator regenerates it on the next demo). If a test pins that string, update the test.
4. `.kiro/specs/igor-amr/tasks.md:108`: tick task 27 (`- [x]`). The cold-open take is filmed by the orchestrator,
   so add "(cold-open take: orchestrator, film)" rather than leaving it unticked.
5. `grep -rn "S1, S2, S4 and S6\|S1, S2, S4, S6)\|S1/S2/S4/S6" --include=*.md --include=*.ts --include=*.tsx . | grep -v node_modules | grep -v ros-demo-run.md`
   and fix any remaining hit that describes the gate's re-checks (not historical LOG.md entries).

## Verify
`npm run lint`, `npm run typecheck`, `npm run format:check`, `npx vitest run deploy/leash-bridge --maxWorkers=1`,
`npm run docs:numbers:check`. Then stop. Do not edit LOG.md.
