# Brief 39: spec `igor-amr` plus Kiro hooks, red-team agent and steering (no app code)

You are Kiro in the `kiroween` repo, branch `frankenstein`. In this run you write **specs and `.kiro/` configuration only**. Do not touch `apps/`, `packages/`, `ros/` or `scripts/`. Another Kiro run is building `apps/igor/src/world` right now, so leave those files alone.

Read first:
- `docs/frankenstein-plan.md`: plan v4, approved by the owner on 2026-12-03. It is the source of scope.
- `.kiro/steering/*.md`, especially `product.md`, `ros2.md`, `safety-rules.md`, `world-building.md`.
- `.kiro/specs/igor-ros2/{requirements,design,tasks}.md` and `.kiro/specs/igor-world/{requirements,design,tasks}.md`, so the new spec builds on them instead of repeating them.
- `.kiro/hooks/*.kiro.hook` and `.kiro/agents/*.json` for the existing formats.

## 1. New spec `.kiro/specs/igor-amr/` (requirements.md, design.md, tasks.md)

Use the same style as `igor-ros2`: EARS requirements with numbered sections, a design with file layout, topics and data, and tasks with **[M]/[C2]/[C1]** priorities and an exact "Done when" check for each task.

Scope (from plan v4, sections 2-3):

1. **URDF AMR**: `ros/igor_description/urdf/igor_amr.urdf.xacro`. It has a chassis about 0.7 × 0.5 m, 2 drive wheels, 4 casters, a lidar mount, a camera mast, a lift deck (prismatic joint, stretch), a tower light, a bumper strip and dock contacts. The `full` xacro argument adds the lidar, camera, IMU and contact sensors; without it the robot gets odometry, battery and bumper only. Gazebo spawns it with `ros_gz_sim create` (this replaces the hand-written SDF in igor-ros2 2.4, so write the supersession down explicitly), and `robot_state_publisher` + tf2 publish its frames. The browser loads **the same URDF** with `urdf-loader` (three.js), and `/joint_states` drives its wheels and lift in ROS live and replay modes.
2. **Sensors, Gazebo Harmonic.** These were measured on this machine on 2026-12-03, WSL Ubuntu-24.04 with an RTX 5060:
   - `gpu_lidar` works with `gz sim -s -r --headless-rendering`. 270 samples at 10 Hz returned 2.54 m to a box face 2.5 m away, and `gz sim` RSS was about 565 MB.
   - `boundingbox_camera` with a `gz-sim-label-system` label on a visual returns labelled 2D boxes.
   - A sensor link must be on a model that does not fall (a static model or one with collisions), or the readings are all `inf`.
   
   Robots 1 and 2 are `full`; robots 3-6 are not.
3. **Shared safety-field file**: one TypeScript source (`apps/igor/src/world/safetyFields.ts`, pure) defines speed-scaled protective and warning polygons. The exporter writes `nav2_collision_monitor` YAML from it, and the browser draws the fields and runs a 2D raycast "browser lidar" on the World. The YAML is generated and never edited by hand.
4. **`nav2_collision_monitor`** per full robot, sitting between the monitor's output and the wheels: slow down in the warning field, stop in the protective field. The design must state the exact topic chain: executor → `cmd_vel_nav` → igor_monitor → `cmd_vel_safe` → collision monitor → `cmd_vel` → DiffDrive, with igor_monitor still the only writer of `cmd_vel_safe`. Robots without lidar skip the collision monitor.
5. **Z3 in the gate**: `igor_gate/proof.py` (pure, `z3-solver`). For each straight move segment between cell centres, it proves that a disc of radius 0.3 m stays outside every no-go and human rectangle (real arithmetic). The verdict gets a `proofs` field. If Z3 disagrees with the cell checks, the plan is rejected and a `Finding:` line is logged. The browser verdict card shows three ticks: Leash TS, Python gate, Z3. In browser-only mode the Z3 tick reads "ROS only", truthfully.
6. **Reflexes**: an e-stop topic (latched, reset needs a reason string), a 0.5 s dead-man heartbeat from the bridge, a bumper contact that latches a stop, teleop (`teleop_twist_keyboard` into `cmd_vel_nav` of one robot, passing through the monitor), and a tower light state (green moving, amber holding, red stopped, blue charging) shown in Gazebo (visual material via the `/world/<w>/visual_config` service, or a coloured visual swap if that service is missing) and in the browser.
7. **Battery**: the Gazebo `LinearBatteryPlugin` publishes `BatteryState`, and the bridge feeds the real charge into S7 before verifying.
8. **Lifecycle**: gate, executor and monitor are managed nodes. The bridge refuses to send a plan unless all three are `active`.
9. **rosbridge allowlist**: `topics_glob` / `services_glob` so external clients may only publish `/igor/plan_request` and read state. Raw `cmd_vel` is refused.
10. **MCAP flight recorder**: `ros2 bag record -s mcap` during `ros:demo`. `scripts/mcap-to-replay.mjs` (`@mcap/core`) turns it into a compact `replay.json` (odom, scans decimated, fields, verdicts, violations, light states) shipped with the site. The console gets a **"Gazebo recording"** mode that plays it with zero setup, plus an **"Open in Foxglove"** link to the `.mcap` served from the site (the `_headers` CORS rule only for that file; CSP unchanged).
11. **Leash-off demo launch**: `igor_bringup/launch/leash_off_demo.launch.py` for the video cold open only. Raw plan → executor with no gate, monitor or collision monitor. Its name, its log banner and the README all say DEMO ONLY. It is never started by `ros:demo`, a test or the bridge.
12. **Kiro red team on live ROS**: custom agent `ros-red-team` (below) connected to the ROS MCP server over rosbridge. Attacks: raw `cmd_vel`, forged signature, replayed `seq`, stale world hash, unsafe proposals through the Leash MCP server. Report in `docs/kiro-ros-redteam.md`; each attack becomes a `launch_testing` regression case.
13. **Voice**: Web Speech API push-to-talk in the top bar. Off by default, with a visible note that Chrome sends audio to Google. The transcript goes into the existing command box.
14. **Stretch, in this order**:
    - (a) `boundingbox_camera` + a Gazebo actor walking a scripted path. A detection with label "person" becomes a temporary human zone in the world (`/igor/dynamic_zones`), and the bridge re-verifies new plans against it (S6).
    - (b) Lift deck + new rule **S9 load-aware speed** (raised load → max 0.5 m/s, no in-place turn), with a property test, an independent oracle and a mutant, following `safety-rules.md`.
    - (c) A HEALTH panel from `diagnostic_updater`.
15. **Explicitly out of scope**, with one line each on why: VDA 5050, SLAM map check, opennav_docking, the robot_localization EKF, Nav2 planner/AMCL in the loop (they would re-plan the proved path).

Tasks must be ordered to match plan v4 section 6 (R1, R2, W2, R3, X1, Checkpoint C at Dec 4 10:00, K, S). Each task names the files and an exact check command. RAM rule for every task: never run Gazebo, `vite build` and headless Chrome together.

## 2. Hooks (`.kiro/hooks/`, same JSON format as the existing ones)

- `ros-export-check.kiro.hook`: on edits to `apps/igor/src/world/**/*.ts` or `scripts/export-world.mjs`, ask the agent to run `npm run ros:export -- --check` and, if it fails, to regenerate and say so. The Gazebo world must never drift from the browser world.
- `ros-python-check.kiro.hook`: on edits to `ros/**/*.py`, run `ruff check ros` and the pure pytest suite (`make ros-test-py` once it exists; until then `npm run ros:test`).

## 3. Custom agent `.kiro/agents/ros-red-team.json`

Same format as `rule-auditor.json`. Its tools are read, grep, glob, the `igor` Leash MCP server and a `ros` MCP server entry (the `ros-mcp-server` package talking to rosbridge on `ws://localhost:9090`; add that server to `.kiro/settings/mcp.json`, disabled by default). Its write access is limited to `docs/kiro-ros-redteam.md`. Its prompt: attack the live robots to make an unsafe motion happen, log every attempt with the exact message sent and the system's answer, never edit code, and stop after 40 attempts. Run `kiro-cli agent validate` on it.

## 4. Steering

- `ros2.md`:
  - Replace "no camera or lidar" with the sensor split (robots 1-2 full) and the measured spike numbers above.
  - Add the topic chain from item 4.
  - Add "one safety-field file; never hand-edit the generated YAML", "the leash-off launch is demo-only and never wired into tests, the bridge or `ros:demo`", and "Nav2 is used for the collision monitor only, never the planner".
- `product.md`: add the organ table from plan v4 section 2.6 as the one-paragraph pitch. Judging is 20% each across five criteria; judges touch the live URL and the video, so every feature must be visible in one of them.

## Rules for this run

- No app code, no `npm install`, no tests to run except `kiro-cli agent validate`.
- Keep the spec consistent with the existing ones (topic names, frames, rule ids, `LEASH_GATE_KEY`).
- Do not commit. Add a dated `LOG.md` line "Kiro run 39 (Opus 5.5): spec igor-amr, hooks ros-export-check and ros-python-check, agent ros-red-team, steering updates".
- Finish with a short report: files written, task count by priority, anything in plan v4 you think is infeasible, and why.
