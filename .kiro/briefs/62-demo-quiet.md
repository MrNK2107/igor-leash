# Run 62: ros:demo must not wait for "no person zone anywhere" before a beat

Budget: small task (Sonnet). Read only the files named here plus what they import. Run each check once.
Memory: one heavy process at a time; `NODE_OPTIONS=--max-old-space-size=2048`.
Do NOT start Gazebo or run `ros:demo` (the orchestrator runs it afterwards). No GUI, no GPU.

## Evidence (headless software demo, log .kiro/runs/demo-61-sw.log)
- Beat 2 passed. Beat 3 then printed
  `a person zone is live (the worker is in view): waiting for it to expire before planning`
  and failed: `timed out after 1200 s waiting for the person zone to expire`. Parts b and c passed.
- The worker (`ros/igor_gazebo/config/fulfilment.worker.json`) paces between (44.5,-20.5) and
  (52.5,-20.5) for ever, with stands at both ends. If a parked robot's camera covers that stretch,
  some part of the walk is always in view, so the zone is refreshed before its 5 s expiry and
  `ctx.w.zones().length === 0` never becomes true. Perception is behaving correctly.
- The part-a bag is in WSL: `~/.cache/igor/bags/20261204-113105-a` (read-only; `/igor/ui/frame`
  carries robot poses and, if present, dynamic zones). Use it only if a quick read confirms which robot
  saw the worker after beat 2; do not spend long on it.

## Do (deploy/leash-bridge/src/demo.ts)
1. Replace the blanket `quiet()` pre-wait in beats 2-5 with a helper, e.g. `submitAvoidingWorker(ctx, b, body, label)`:
   submit; if the reply is a Leash rejection whose rules include S6 **and** whose message names a
   person zone (dynamic zone, `dyn-person-*` / "person zone"), note it, wait in **sim time** for
   `zones()` to be empty or for the worker to be at least 3 m from every cell on the plan's route if
   the reply exposes the route (use `workerAtMs` with the loop from `io.workerLoop`), bounded by
   2 x `periodS` of sim time, then resubmit once. A rejection for any other reason stays a failure as now.
   If the bound passes, fail with a diagnostic: zone ids and centres, which camera frame published them,
   and the worker's position from `workerAtMs`.
2. Keep beat 7 as is (it wants the worker in view).
3. Keep every assertion and tolerance unchanged, including the 0.15 m goal check.
4. Unit-test the helper's decision logic in `deploy/leash-bridge/test/` with a fake `DemoIo`/world
   (S6 person-zone rejection then approval -> resubmits once; S1 rejection -> no retry; bound exceeded ->
   diagnostic failure).
5. Update the matching line in `docs/ros-demo-run.md` or `ros/README.md` if one describes the pre-wait.

## Verify
- `npm run lint`, `npm run typecheck`, `npm run format:check`
- `npx vitest run deploy/leash-bridge --maxWorkers=1`
Then stop. Do not edit LOG.md.
