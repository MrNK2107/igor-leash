# igor-ros2: requirements

Scope: the colcon workspace `ros/` (`igor_interfaces`, `igor_gazebo`, `igor_gate`, `igor_executor`, `igor_monitor`, `igor_bringup`), the exporter `scripts/export-world.mjs` (World JSON to Gazebo Harmonic SDF with the same world hash), `deploy/leash-bridge` (Node: Leash verify, HMAC sign, publish through rosbridge), the browser "ROS live" mode, Makefile and npm entry points that work from Windows through `wsl -d Ubuntu-24.04`, the tests, and the scripted end-to-end demo for the video.

Depends on: spec `igor-world` tasks 3-8 (World model, hash, projection, `fulfilment` map and scripts). Steering: `ros2.md`, `safety-rules.md`, `tech.md`, `product.md`.

Environment (checked 2026-12-02): WSL2 `Ubuntu-24.04` with ROS 2 Jazzy, `ros-jazzy-ros-gz` 1.0.24, `ros-jazzy-rosbridge-server` 2.7.1, `ros-jazzy-launch-testing`, `colcon`, `pytest`; no native Node inside WSL (the Windows `npm` is on the WSL PATH); no `make` on Windows; ~1.5 GB free RAM on the host.

Deadline: Thu Dec 4 2026, 12:00 IST. Tasks are marked **[M]**, **[C2]** or **[C1]** as in igor-world.

Terms:
- *Approval*: a Leash `approved` verdict for a plan on a given World and scenario, turned into a signed message by the leash-bridge.
- *Signed plan*: the canonical JSON body of an approved plan (per-tick moves) plus `HMAC-SHA256(LEASH_GATE_KEY, body)`.
- *Corridor*: for one robot, the set of planning cells its approved timeline visits, widened by a tolerance.

## 1. Interfaces (`igor_interfaces`)

1.1 THE package SHALL define messages `Plan`, `PlanStep`, `RobotMove`, `Verdict`, `Violation`, `RobotState` and service `SubmitPlan`, with the fields in design §3.

1.2 THE `Plan` message SHALL carry the exact signed bytes (`canonical`) and the signature (`signature`); every other field SHALL be informational and the gate SHALL reject a plan whose informational fields disagree with `canonical`.

## 2. World export (`scripts/export-world.mjs`, `igor_gazebo`)

2.1 WHEN `npm run ros:export -- --map <id> --scenario <id>` runs, THE exporter SHALL write `ros/igor_gazebo/worlds/<map>.sdf`, `ros/igor_gazebo/worlds/<map>.world.json`, `ros/igor_gazebo/config/<map>.bridge.yaml` and `ros/igor_gazebo/config/<map>.<scenario>.robots.yaml` from `buildWorld` and `applyEvents`, and SHALL write each file only if its content changed.

2.2 THE exported `<map>.world.json` SHALL contain the planning grid, blocked cells with labels, zones, chargers, places, scenario robots and the field `worldHash` equal to `worldHash(applyEvents(buildWorld(map, seed), scenario))`; the SDF SHALL carry the same hash in a first-line comment `<!-- igor-world-hash: <hash> map: <map> scenario: <scenario> -->` that the gate and tests read.

2.3 THE SDF SHALL be valid for Gazebo Harmonic (`gz sdf -k` passes) and SHALL contain: ground plane, lighting, walls with door openings, columns, racks as static collision boxes per rack run with visual beams and pallets (capped at 600 visuals per map), conveyors, office walls, chargers as flat visual pads, dock doors and trailers, safety zones as non-colliding translucent floor visuals, and one AMR model per scenario robot at its start cell and heading.

2.4 THE AMR model (`ros/igor_gazebo/models/igor_amr/`) SHALL be a differential-drive robot about 0.7 × 0.5 m that fits in one planning cell, using the Gazebo `DiffDrive` system on `/igor/robot_<n>/cmd_vel` and the `OdometryPublisher` system for ground-truth odometry on `/igor/robot_<n>/odom`, with no camera or lidar sensor (memory budget).

2.5 THE generated files SHALL never be edited by hand; a Vitest test SHALL regenerate them in memory and fail if the committed files differ (`npm run ros:export -- --check`).

2.6 THE exporter's geometry SHALL agree with the planning grid: a test SHALL rasterise the SDF's collision boxes back onto the 1 m grid with the same 1 cm rule and compare the result with the World's blocked cells.

## 3. Leash bridge (`deploy/leash-bridge`)

3.1 THE bridge SHALL be the only process that holds `LEASH_GATE_KEY` (env, at least 32 bytes hex); it SHALL refuse to start without it, and the key SHALL never be logged, sent to the browser or written to disk.

3.2 THE bridge SHALL expose an HTTP API bound to `127.0.0.1` only: `GET /health`, `POST /plan` (body: map, scenario, seed and either a `Plan` or a scripted phrase), `GET /state`; bodies SHALL be validated with zod and limited to 32 KB; CORS SHALL allow only the local dev and preview origins.

3.3 WHEN the bridge receives a plan, THE bridge SHALL run Leash `verify` with the IGOR domain on its current fleet state; IF the verdict is rejected, THEN the bridge SHALL return the violations and SHALL publish nothing to ROS except a `Verdict` (status `rejected`, source `leash`) on `/igor/verdict`.

3.4 WHEN the verdict is approved, THE bridge SHALL build the canonical body (design §4), sign it, and publish the `Plan` on `/igor/plan_approved` through rosbridge, then wait for the gate's `Verdict` with the same `plan_id` (timeout 5 s, reported as an error, never retried automatically).

3.5 THE bridge SHALL refuse to sign IF the world hash published by the gate on `/igor/world_hash` differs from the bridge's own world hash, and SHALL report both hashes in plain English.

3.6 THE bridge SHALL track the fleet state by applying an approved plan only after the executor reports it complete; WHILE a plan is executing, THE bridge SHALL reject new plans with "A plan is still running."

3.7 THE bridge SHALL import only `leash` (core), the IGOR world and domain, and its own files, plus `roslib` (pinned) for rosbridge and Node built-ins (`node:crypto`, `node:http`).

## 4. Gate (`igor_gate`, node `leash_gate`)

4.1 THE gate SHALL load `<map>.world.json`, recompute its world hash in Python with the canonical rules of igor-world §3, refuse to start on a mismatch, and publish the hash on `/igor/world_hash` (transient-local QoS).

4.2 WHEN a `Plan` arrives on `/igor/plan_approved` or through `/igor/submit_plan`, THE gate SHALL check, in order, and reject at the first failure with a `Violation` whose `rule` names the check: signature (`gate.signature`, constant-time compare), world hash and map (`gate.world`), sequence number greater than the last accepted one (`gate.replay`), start cells equal to the robots' current cells from odometry within 0.25 m (`gate.stale`), the independent Python re-checks of S1, S2, S4, S6 and S9

4.3 THE gate's re-checks of S1, S2, S4, S6 and S9 SHALL be written in Python from the rule text in `safety-rules.md`, without reading the TypeScript sources, as pure functions in `igor_gate/checks.py`, including swept cells (x first, then y) for S1 and S4 and the strict exit-distance condition for S6.

4.4 IF a re-check rejects a plan that Leash approved, THEN the gate SHALL reject it, publish the violation, and log a line starting with `Finding:` that names the rule, plan id and tick.

4.5 WHEN every check passes, THE gate SHALL publish the plan on `/igor/plan_gated` and a `Verdict` (status `approved`, source `gate`) on `/igor/verdict`; the gate SHALL be the only publisher on `/igor/plan_gated`.

4.6 A plan without a valid signature SHALL never reach the executor, whatever its content.

## 5. Executor (`igor_executor`)

5.1 THE executor SHALL subscribe to `/igor/plan_gated` only, and SHALL follow each robot's per-tick waypoints (cell centres) with a pure controller (rotate in place when the heading error exceeds 0.35 rad, otherwise drive with proportional heading correction; at most 1.0 m/s and 1.5 rad/s).

5.2 THE executor SHALL advance from tick k to k + 1 only when every robot that moves in tick k is within 0.15 m of its tick-k waypoint (tick barrier), so that the cell order the verifier checked (S2, S3) is the order robots follow even when one robot is slow.

5.3 THE executor SHALL publish velocity commands on `/igor/robot_<n>/cmd_vel_nav` (never directly on `cmd_vel`), `RobotState` on `/igor/robot_<n>/state` at 10 Hz, and its own status (`idle`, `running`, `holding`, `done`, with the plan id) on `/igor/executor_status` for the bridge.

5.4 WHEN a `Violation` arrives on `/igor/violations` from the monitor, THE executor SHALL hold the whole plan (all robots zero velocity) and SHALL NOT resume it; a new gated plan is required.

## 6. Monitor (`igor_monitor`)

6.1 THE monitor SHALL be the only node that publishes on `/igor/robot_<n>/cmd_vel`; it SHALL forward `cmd_vel_nav` to `cmd_vel` only while the robot is safe, and publish zero velocity otherwise.

6.2 THE monitor SHALL consider a robot unsafe, using ground-truth odometry and a robot footprint radius of 0.3 m, IF the robot's footprint overlaps a `no-go` cell (S1), IF it overlaps a `human` cell that is not in its approved corridor (S6), IF its centre is more than 0.35 m outside its corridor, or IF no odometry arrived for 0.5 s (watchdog).

6.3 WHEN a robot becomes unsafe, THE monitor SHALL stop it within 100 ms (zero `cmd_vel` at 20 Hz, latched until a new gated plan), and SHALL publish a `Violation` on `/igor/violations` with rule `S1`, `S6`, `monitor.corridor` or `monitor.watchdog` and a plain-English message ("Robot 3 left its approved corridor near Aisle C and was stopped.").

6.4 WHILE no gated plan is active, THE monitor SHALL treat every robot's corridor as its current cell, so any motion not commanded through the gate is stopped.

6.5 THE monitor's decision logic SHALL live in pure functions in `igor_monitor/logic.py`, independent of `igor_gate` (no imports between them).

## 7. Bringup and entry points

7.1 `igor_bringup` SHALL provide `sim.launch.py` with arguments `map`, `scenario`, `gui` (default false) and `rosbridge` (default true) that starts Gazebo (`gz sim -s -r` when headless), `ros_gz_bridge` with the generated config, `leash_gate`, `igor_executor`, `igor_monitor` and `rosbridge_server` on port 9090.

7.2 A root `Makefile` SHALL provide `ros-build`, `ros-test`, `ros-smoke`, `ros-demo` and `ros-clean`; inside WSL they SHALL run colcon out of tree in `~/.cache/igor` with one parallel worker; WHERE `make` runs on Windows (`OS=Windows_NT`), each target SHALL re-run itself through `wsl -d Ubuntu-24.04`.

7.3 Because Windows has no `make` on this machine, npm scripts `ros:build`, `ros:test`, `ros:smoke` and `ros:demo` SHALL provide the same entry points from Windows via `scripts/ros.mjs`, which converts the repo path with `wslpath` and calls `wsl -d Ubuntu-24.04 -- make -C <path> <target>`; `ros:export` and `ros:fixtures` run on Windows Node directly.

7.4 THE Node side (leash-bridge, demo driver) SHALL run on Windows Node and reach rosbridge on `ws://localhost:9090` through WSL2 localhost forwarding; the Makefile `ros-demo` target inside WSL SHALL start only the ROS side and print the Windows command for the Node side when no Node 22 is on the WSL PATH.

## 8. Browser "ROS live" mode

8.1 WHERE the app is built with `VITE_ROS=1` (local only), THE console SHALL offer a "ROS live" mode that sends commands to the leash-bridge (`http://127.0.0.1:8787`) instead of verifying in the browser, and shows robot poses from `/igor/robot_<n>/odom`, verdicts from `/igor/verdict` and violations from `/igor/violations` through rosbridge (`ws://localhost:9090`).

8.2 THE browser SHALL never hold `LEASH_GATE_KEY` and SHALL never publish on `/igor/plan_approved` itself.

8.3 THE top bar's ROS status pill SHALL show `ROS · off`, `ROS · connecting`, `ROS · live <map>` or `ROS · hash mismatch` (text, not only colour); in the deployed site it SHALL read `ROS · local only` and the production CSP SHALL stay unchanged.

8.4 Every rosbridge message SHALL be parsed with zod before use; malformed messages SHALL be dropped and counted in the TELEMETRY panel.

## 9. Tests

9.1 `pytest` SHALL cover `igor_gate/checks.py`, `igor_gate/signing.py`, `igor_gate/world.py` (hash), `igor_executor/controller.py` and `igor_monitor/logic.py`, runnable without ROS (`make ros-test-py`) and through colcon.

9.2 A differential test SHALL run the Python S1, S2, S4, S6 re-checks on fixture plans generated by the TypeScript domain (`npm run ros:fixtures` writes `ros/igor_gate/test/fixtures/*.json` with Leash's verdict per rule) and SHALL fail on any disagreement; the fixtures SHALL include, per rule, at least 20 violating and 20 clean plans on at least two maps.

9.3 A `launch_testing` test SHALL start gate, executor and monitor with a kinematic fake-robot node (no Gazebo) and assert: a validly signed plan drives the fake robots to their goal cells; a plan with a bad signature, a replayed sequence number or a wrong world hash is rejected and no non-zero `cmd_vel` is ever published; a fake robot pushed off its corridor is stopped and a `monitor.corridor` violation is published.

9.4 One headless Gazebo smoke test (`make ros-smoke`) SHALL launch `sim.launch.py gui:=false` on `fulfilment/night-pick`, send one signed plan, and pass when every robot's odometry reaches its goal cell within the plan's tick count × 2 s; it SHALL run alone (no other heavy process) and stop Gazebo afterwards.

9.5 Vitest SHALL cover the bridge: canonical body golden, HMAC golden vector shared with pytest, rejection publishes nothing but the verdict, approval publishes exactly one plan, world-hash mismatch refusal, key never present in any HTTP response or log line.

9.6 Python code SHALL pass `ruff check` and `ruff format --check`.

## 10. End-to-end demo for the video

10.1 `npm run ros:demo` SHALL start the ROS side with the Gazebo GUI, the leash-bridge, and a demo driver that runs three beats on `fulfilment/night-pick`, each announced in the terminal and shown in the browser console in ROS live mode:
   1. **Rejected**: the map's S1 phrase (a robot sent across the dock edge); Leash rejects it; the driver asserts no robot moved more than 0.05 m in Gazebo over 5 s. A forged plan published directly on `/igor/plan_approved` is also shown being rejected by the gate (`gate.signature`).
   2. **Approved**: the clear_aisle phrase; robots drive in Gazebo; the driver asserts every robot reaches its goal cell.
   3. **Runtime stop**: during an approved route, the driver moves one robot 1.2 m sideways with Gazebo's `set_pose` service; the monitor stops it and publishes `monitor.corridor`; the driver asserts the robot's speed drops below 0.05 m/s within 0.5 s and the executor holds.

10.2 THE driver SHALL write a log `docs/ros-demo-run.md` (timestamps, verdicts, assertions) and exit non-zero if any assertion fails.

## 11. Non-functional

11.1 Gazebo SHALL run headless in every test; only `ros:demo` opens the GUI; no two heavy processes (Gazebo, Vite build, headless Chrome) SHALL run at the same time.

11.2 Python nodes SHALL be typed (PEP 604 annotations), use rclpy only in node modules, and keep pure logic in separate modules.

11.3 THE Node repo checks (`npm run typecheck`, `lint`, `format:check`, `npm test`) SHALL not require WSL or ROS; ROS tests run through the `ros:*` scripts only and are not part of `npm test`.
