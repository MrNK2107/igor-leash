---
inclusion: fileMatch
fileMatchPattern: "ros/**"
---

# ROS 2 conventions (IGOR)

Target: ROS 2 **Jazzy** and **Gazebo Harmonic** (`ros-jazzy-ros-gz`) on Ubuntu 24.04. On this machine they run in WSL2 distro `Ubuntu-24.04` (`wsl -d Ubuntu-24.04`). Never copy code from PACT's AeroPACT; it is a reference for layout and quality only. Specs: `igor-ros2` (core) and `igor-amr` (body, senses, Z3, reflexes, recorder; it supersedes igor-ros2 where its design §2 says so).

## Workspace `ros/` (colcon)
- `igor_interfaces`: msgs `Plan`, `PlanStep`, `RobotMove`, `Verdict` (with `ProofSummary proofs`), `Violation`, `RobotState`, `EStop`, `Heartbeat`, `ResetRequest`, `LightState`; srv `SubmitPlan`.
- `igor_description`: the AMR as one URDF xacro (`igor_amr.urdf.xacro`, argument `full`). The expanded URDFs in `urdf/generated/` are produced by `make ros-urdf` and read by both Gazebo (`ros_gz_sim create` from `robot_state_publisher`) and the browser (`urdf-loader`). Never edit the generated URDFs by hand.
- `igor_gazebo`: world SDF generated from the shared world (`npm run ros:export` writes `ros/igor_gazebo/worlds/<map>.sdf` and `<map>.world.json`; never edit them by hand). The world SDF contains no robots; they are spawned from the URDF.
- `igor_gate` (`leash_gate` node): accepts a plan only with a valid Leash approval (HMAC over the canonical plan JSON + world hash, key from env `LEASH_GATE_KEY`), re-checks the geometric rules (S1, S2, S4, S6) independently in Python, then proves with Z3 (`proof.py`) that the 0.3 m disc on every straight segment stays outside every no-go and human rectangle. Rejected plans never reach the executor.
- `deploy/leash-bridge` (TypeScript, Node, outside colcon): the only holder of `LEASH_GATE_KEY`. Runs the real Leash verifier (with the Gazebo battery fed into S7), signs approved plans, sends the dead-man heartbeat, and publishes through rosbridge. The browser never holds the key.
- `igor_executor`: follows approved per-tick waypoints; publishes `cmd_vel_nav` and `RobotState`.
- `igor_monitor`: runtime monitor (S1, S6, corridor, watchdog, heartbeat, bumper, e-stop, teleop envelope); the only writer of `cmd_vel_safe`.
- `igor_bringup`: launch files (`sim.launch.py` = Gazebo + robots + bridge + gate + executor + monitor + collision monitors + lifecycle manager + UI relay + rosbridge).

## Sensors
- Robots 1 and 2 are `full` (gpu_lidar, boundingbox_camera, IMU, dock contacts); robots 3-6 have odometry, battery and bumper only.
- Measured on this machine 2026-12-03 (WSL Ubuntu-24.04, RTX 5060): `gpu_lidar` works with `gz sim -s -r --headless-rendering`; 270 samples at 10 Hz returned 2.54 m to a box face 2.5 m away; `gz sim` RSS about 565 MB. `boundingbox_camera` with a `gz-sim-label-system` label on a visual returns labelled 2D boxes.
- A sensor link must sit on a model that does not fall (static, or with collisions), or every reading is `inf`.

## Velocity chain
- Full robots: executor (or teleop) → `/igor/robot_<n>/cmd_vel_nav` → `igor_monitor` → `/igor/robot_<n>/cmd_vel_safe` → `nav2_collision_monitor` → `/igor/robot_<n>/cmd_vel` → `ros_gz_bridge` → Gazebo DiffDrive.
- Basic robots (no lidar) skip the collision monitor: `cmd_vel_safe` is bridged straight to Gazebo.
- `igor_monitor` is the only publisher on `cmd_vel_safe`; the collision monitor is the only publisher on a full robot's `cmd_vel`. Nothing else may publish on either.
- Nav2 is used for the collision monitor (and its lifecycle manager) only, never the planner, controller or AMCL: they would replan the path Leash, the gate and Z3 proved.

## Generated files and demo-only code
- One safety-field file: `apps/igor/src/world/safetyFields.ts`. `collision_monitor.yaml` and `sensors.yaml` are generated from it by `npm run ros:export`; never hand-edit the generated YAML.
- The leash-off launch (`leash_off_demo.launch.py`) is for the video cold open only. It is never wired into tests, the bridge, `ros:demo` or any other launch file.

## Names
- Namespace per robot `/igor/robot_<n>`; topics `cmd_vel_nav`, `cmd_vel_safe`, `cmd_vel` (full robots only), `odom`, `state`, `scan`, `battery`, `bumper`, `joint_states`, `light`. Fleet topics `/igor/plan_request` (gate input), `/igor/plan_gated`, `/igor/verdict`, `/igor/violations`, `/igor/estop`. Read-only mirrors for external clients under `/igor/ui/**`.
- rosbridge allowlist: external clients may publish only `/igor/plan_request`, `/igor/heartbeat`, `/igor/estop_request`, `/igor/reset_request`, and read `/igor/ui/**`. Raw `cmd_vel*` is refused.
- Frames: `map` world frame (REP-103: x east, y north, z up); `robot_<n>/base_link` and the URDF links with the `robot_<n>/` prefix. World (x, z) with +Z south maps to ROS (x, -z), so cell (x, y) -> ROS metric (x + 0.5, -(y + 0.5)). Keep the conversion in one tested function per language, tested against each other.

## Quality
- Python nodes: rclpy, typed, `ruff` clean, `pytest` unit tests for pure logic (gate, proof, monitor, lights) separate from node plumbing, `launch_testing` integration tests without Gazebo.
- `make ros-build`, `make ros-test`, `make ros-demo` from the repo root (they call into WSL on Windows; from PowerShell use `npm run ros:*`).
- Machine RAM is tight: run Gazebo headless (`gz sim -s -r --headless-rendering`) in tests; only the demo opens the GUI. Never run Gazebo, `vite build` and headless Chrome together.
