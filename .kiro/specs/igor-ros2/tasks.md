# igor-ros2: tasks

Priority: **[M]** must-have for the video and submission; **[C2]** cut second; **[C1]** cut first. Cut decisions are made at Checkpoint C (task 11).
Every task ends green on the Node side (`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`) and, from task 1 on, on the ROS side (`npm run ros:build` and, from task 4 on, `npm run ros:test`). Heavy processes one at a time: never run Gazebo, `vite build` and headless Chrome together.
Starts after igor-world tasks 3-8 (World, hash, projection, `fulfilment`, scripts). Time plan (IST): tasks 1-6 Dec 3 07:00-13:00, tasks 7-11 Dec 3 13:00-21:00, task 12-13 Dec 3 21:00-Dec 4 03:00 (film), Dec 4 03:00-11:00 buffer, docs, submission.

- [x] 1. **[M]** Workspace skeleton and entry points: `ros/igor_interfaces` (all msgs and `SubmitPlan.srv` from design §3), empty `ament_python` packages `igor_gate`, `igor_executor`, `igor_monitor`, `igor_bringup` and data package `igor_gazebo` (package.xml, setup.py/setup.cfg, resource marker), root `Makefile` (design §10, with the `Windows_NT` forwarding branch), `scripts/ros.mjs`, npm scripts `ros:build`, `ros:test`, `ros:smoke`, `ros:demo`; `make ros-setup` venv with pinned `ruff`; `ros/README.md`; `.gitignore` for nothing under `ros/` except Python caches (build output lives in `~/.cache/igor`).
  Done when: `npm run ros:build` exits 0 and `wsl -d Ubuntu-24.04 -- bash -lc "source /opt/ros/jazzy/setup.bash && source ~/.cache/igor/install/setup.bash && ros2 interface show igor_interfaces/msg/Plan"` prints the Plan fields.

- [x] 2. **[M]** World exporter (the hand-written `models/igor_amr/` and robot `<include>`s are superseded by igor-amr tasks 3-4, so they were not written): `scripts/export-world.mjs` (design §6) writing `world.json`, SDF, bridge YAML and robots YAML for `fulfilment/night-pick` (other maps in task 14), `--check` mode, npm script `ros:export`; hand-written `ros/igor_gazebo/models/igor_amr/` (chassis, wheels, casters, lidar puck and status light visuals, DiffDrive and OdometryPublisher systems); Vitest `scripts/export-world.test.ts`.
  Done when: `npx vitest run scripts/export-world.test.ts` passes (XML parse, first-line hash equals `worldHash`, collision raster equals `nav.blocked`, robot poses through the ENU conversion, bridge YAML lists every robot), `npm run ros:export -- --check` exits 0 on the committed files, and `wsl -d Ubuntu-24.04 --cd C:\Users\nanda\Desktop\projects\kiroween -- bash -lc "source /opt/ros/jazzy/setup.bash && gz sdf -k ros/igor_gazebo/worlds/fulfilment.sdf"` prints "Valid".

- [x] 3. **[M]** Gazebo bring-up without safety nodes: `igor_bringup/launch/sim.launch.py` (gz sim headless by default, `ros_gz_bridge` with the generated YAML, `/clock`), `igor_gazebo` installs worlds, models and config.
  Done when: with `sim.launch.py gui:=false` running alone, `ros2 topic echo /igor/robot_1/odom --once` prints a pose within 0.05 m of robot 1's start-cell centre, and a 2 s `ros2 topic pub /igor/robot_1/cmd_vel` at 0.5 m/s moves it forward 0.8-1.2 m (commands and numbers logged in `LOG.md`; Gazebo stopped afterwards). This direct `cmd_vel` path is removed by task 7.

- [x] 4. **[M]** Gate pure logic: `igor_gate/world.py` (load, canonical JSON, fnv1a64, hash check against `hashPayload`, `cell_center`), `signing.py` (canonical-form check, HMAC verify with `compare_digest`, `plan_id`), `checks.py` (S1, S2, S4, S6 from the rule text, swept cells x then y), `gate.py::decide` (check order of requirement 4.2); shared golden vectors with Vitest (`deploy/leash-bridge/test/golden.json` mirrored to `ros/igor_gate/test/golden.json` by `ros:fixtures`); pytest files.
  Done when: `npm run ros:test` passes with `test_world.py` (exported `fulfilment` hash recomputed equal; one edited blocked cell fails), `test_signing.py` (golden signature, tampered body, non-canonical body), `test_checks.py` (at least 4 hand-made cases per rule incl. a swept no-go cell, a swept rack cell, S6 wait-inside and S6 wander-inside), `test_gate.py` (each failure stops at the right check), and `ruff check ros` is clean.

- [x] 5. **[M]** Differential fixtures: `scripts/ros-fixtures.mjs` (npm `ros:fixtures`) generates ≥ 20 violating and ≥ 20 clean plans per rule S1, S2, S4, S6 on `fulfilment` and the classic fixture with Leash's per-rule verdicts; `test_differential.py` requires agreement on every fixture.
  Done when: `npm run ros:fixtures && npm run ros:test` passes, and the test fails when one line of `checks.py`'s S1 sweep is changed to skip swept cells (checked once, then reverted; noted in `LOG.md`).

- [x] 6. **[M]** Gate node, executor and fake robots: `igor_gate/node.py` (`leash_gate`: world hash on `/igor/world_hash`, `/igor/plan_approved` → `decide` → `/igor/plan_gated` + `/igor/verdict`, `Finding:` log on re-check disagreement), `igor_executor/controller.py` + `node.py` (tick barrier, `cmd_vel_nav`, `RobotState`, `/igor/executor_status`, hold on violation), `igor_executor/fake_robots.py`, `igor_bringup/launch/core.launch.py`, `test_core_launch.py` part 1.
  Done when: `npm run ros:test` passes with `test_controller.py` (convergence < 60 steps, overshoot < 0.1 m, barrier) and launch_testing cases: a signed plan drives the fake robots to their goal cells; bad signature, replayed `seq`, wrong world hash and stale start are each rejected with the right rule and no non-zero `cmd_vel_nav` is ever observed.

- [x] 7. **[M]** Runtime monitor: `igor_monitor/logic.py` (corridor, 0.3 m footprint vs no-go / human cells, 0.35 m corridor tolerance, 0.5 s watchdog, latch) and `node.py` (only writer of `cmd_vel`, forwards `cmd_vel_nav` while safe, zero at 20 Hz when stopped, `/igor/violations`); wire it into `core.launch.py` and `sim.launch.py`; `test_core_launch.py` part 2.
  Done when: `npm run ros:test` passes with `test_logic.py` (inside corridor ok, 0.4 m off → `monitor.corridor`, footprint touching a no-go cell → `S1`, human cell outside corridor → `S6`, stale odom → watchdog, no plan → corridor is the current cell) and a launch_testing case where a fake robot teleported 1.2 m sideways is stopped within 100 ms, a `monitor.corridor` violation is published and the executor reports `holding`.

- [x] 8. **[M]** Leash bridge: `deploy/leash-bridge` workspace (design §5, §8): zod config, canonical body, HMAC, rosbridge client (`roslib` pinned; 30-minute fallback rule), fleet state, 127.0.0.1 HTTP API with zod bodies, 32 KB limit and CORS allowlist; `.env.example` entry for `LEASH_GATE_KEY`; ESLint dependency rule for the bridge.
  Done when: `npx vitest run deploy/leash-bridge` passes with a fake rosbridge: canonical and HMAC goldens, rejected plan publishes only a Leash Verdict, approved plan publishes exactly one Plan, world-hash mismatch refuses with both hashes in the message, busy executor refuses, missing key refuses to start, and the key never appears in any captured log line or HTTP response.

- [x] 9. **[M]** Headless Gazebo smoke: `igor_bringup/test/test_gazebo_smoke.py` (marked `gazebo`) and `make ros-smoke`: launches `sim.launch.py gui:=false`, starts a test signer with a fixed test key, sends one signed `night-pick` route plan, and asserts every robot's odometry reaches its goal cell within ticks × 2 s; then one robot drives one cell north and lands in the expected World cell (frame check).
  Done when: `npm run ros:smoke` passes alone on this machine (peak WSL memory from `free -m` during the run logged in `LOG.md`) and leaves no `gz` process running (`wsl -d Ubuntu-24.04 -- pgrep -f "gz sim"` prints nothing).

- [x] 10. **[M]** Demo driver and `ros:demo`: `deploy/leash-bridge/src/demo.ts` (three beats of design §11, assertions, `docs/ros-demo-run.md`), `scripts/ros.mjs demo` (random per-run key via `WSLENV`, starts the ROS side with GUI, waits for port 9090 and `/igor/world_hash`, runs bridge + driver, cleans up its own processes).
  Done when: `npm run ros:demo` exits 0 and `docs/ros-demo-run.md` shows beat 1 rejected (S1, then `gate.signature` for the forged plan) with max displacement < 0.05 m, beat 2 approved with every robot at its goal, beat 3 `monitor.corridor` with speed < 0.05 m/s within 0.5 s and executor `holding`.

- [ ] 11. **[M] Checkpoint C (target Dec 3 21:00 IST).** Full chain rehearsed once more from a fresh `npm run ros:build`; decide cuts for tasks 14-18.
  Done when: `npm run ros:test`, `npm run ros:smoke` and `npm run ros:demo` pass in sequence (each alone) and a dated `LOG.md` entry records the run, timings and cut decisions.

- [x] 12. **[M]** ROS status in the console (minimum): `RosPill.tsx` in the top bar reading `ROS · local only` in the deployed build; SCOPE panel line explaining ROS mode and pointing to `ros/README.md`.
  Done when: a component test checks the pill text and its non-colour label, `npm run build:site && npm run check:csp` pass, and the CSP in `_headers` is byte-identical to before (`git diff` on `scripts/lib/site-parts.mjs` shows no CSP change).

- [ ] 13. **[M]** Film the ROS segment: run `npm run ros:demo` with the Gazebo GUI (camera preset over the racking and dock), record the three beats; record the browser separately if RAM is short.
  Done when: the clip files exist in `Desktop/projects/kiroween-video/` (outside the repo), `docs/ros-demo-run.md` is from the filmed run, and `docs/ros-gazebo.png` (a 1600 × 900 still of Gazebo during beat 2) is committed and linked from README.

- [ ] 14. **[C2]** Export and smoke the other maps: `cross-dock` and `cold-store` worlds, configs and fixtures.
  Done when: `npm run ros:export -- --check` covers all three maps, the differential fixtures include `cross-dock`, and `npm run ros:test` passes.

- [ ] 15. **[M]** Browser "ROS live" mode: `apps/igor/src/web/ros/rosbridge.ts` (zod on every message, dropped count), `bridgeApi.ts`, `rosSlice.ts`, ROS live toggle under `VITE_ROS=1`, robots drawn from odometry, verdicts and violations from rosbridge, hash-mismatch pill.
  Done when: Vitest covers message parsing (malformed dropped and counted), pill states and odom → World pose conversion, and a screenshot `docs/igor-ros-live.png` during `npm run ros:demo` beat 2 shows the console robots in the same cells as Gazebo.
  Status (Kiro run 50): code and Vitest done (`rosbridge.ts`, `bridgeApi.ts`, `rosSlice.ts`, `frames.ts`; `ros/rosbridge.test.ts`, `recording.test.tsx` ROS live cases, all on fakes). Only the `docs/igor-ros-live.png` screenshot during a live `ros:demo` remains (left to the orchestrator: `?ros=1` on `npm run dev -w apps/igor`).

- [ ] 16. **[C2]** CI for the ROS-free Python: a `ros-py` job on `ubuntu-24.04` that installs pinned `pytest` and `ruff` and runs `make ros-test-py` and `ruff check ros` (no ROS install).
  Done when: the workflow file passes `npx prettier --check .github/workflows/ci.yml`, and `make ros-test-py` passes in WSL with only system Python (pure modules import no `rclpy`).

- [ ] 17. **[C1]** `SubmitPlan` service on the gate (same `decide`, synchronous Verdict) and a bridge option to use it.
  Done when: a launch_testing case calls `/igor/submit_plan` with a bad signature and gets `gate.signature` back, and with a valid plan gets `approved`.

- [ ] 18. **[C1]** Gazebo film preset: `igor_bringup/config/gui.config` with camera pose and minimal panels; `film:=true` launch argument.
  Done when: `ros:demo` opens Gazebo at the preset view without manual camera moves (checked by a screenshot).

- [ ] 19. **[M]** Docs: README "ROS 2 mode" section (architecture diagram, `npm run ros:*` commands, what the gate and monitor guarantee), `ros/README.md`, DESIGN.md ROS section, ABOUT.md Frankenstein "how the parts are stitched", `LOG.md` entries (challenges, `Finding:` lines from the gate if any), test counts updated.
  Done when: `npm test -- --reporter=json --outputFile=tmp-vitest.json && npm run docs:numbers:check -- tmp-vitest.json` passes (temp file deleted) and every relative link in README.md, ABOUT.md and ros/README.md resolves (`Test-Path` loop, logged).
