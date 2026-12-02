---
inclusion: fileMatch
fileMatchPattern: "ros/**"
---

# ROS 2 conventions (IGOR)

Target: ROS 2 **Jazzy** and **Gazebo Harmonic** (`ros-jazzy-ros-gz`) on Ubuntu 24.04. On this machine they run in WSL2 distro `Ubuntu-24.04` (`wsl -d Ubuntu-24.04`). Never copy code from PACT's AeroPACT; it is a reference for layout and quality only.

## Workspace `ros/` (colcon)
- `igor_interfaces`: msgs `Plan`, `PlanStep`, `Verdict`, `Violation`, `RobotState`; srv `SubmitPlan`.
- `igor_gazebo`: world SDF + robot model generated from the shared world JSON (`npm run ros:export` writes `ros/igor_gazebo/worlds/<map>.sdf` and `<map>.world.json`; never edit them by hand). Diff-drive AMRs via the Gazebo DiffDrive plugin; `ros_gz_bridge` for `cmd_vel`, `odom`, `/clock`.
- `igor_gate` (`leash_gate` node): accepts a plan only with a valid Leash approval (HMAC over the canonical plan JSON + world hash, key from env `LEASH_GATE_KEY`), re-checks the geometric rules (S1, S2, S4, S6) independently in Python as defence in depth, and publishes `Verdict` with plain-English violations. Rejected plans never reach the executor.
- `deploy/leash-bridge` (TypeScript, Node, outside colcon): the only holder of `LEASH_GATE_KEY`. Receives a command or plan (from the browser or the MCP server), runs the real Leash verifier on the shared world, signs approved plans and publishes them to `/igor/plan_approved` through rosbridge. The browser never holds the key.
- `igor_executor`: follows approved per-tick waypoints for each robot with a simple controller; publishes `RobotState`.
- `igor_monitor`: runtime monitor; if a robot in Gazebo leaves its approved corridor or enters a no-go / human zone, it stops that robot (zero `cmd_vel`) and publishes a violation.
- `igor_bringup`: launch files (`sim.launch.py` = Gazebo + bridge + gate + executor + monitor + rosbridge).

## Names
- Namespace per robot `/igor/robot_<n>`; topics `cmd_vel`, `odom`, `state`. Fleet topics `/igor/plan_approved`, `/igor/verdict`, `/igor/violations`.
- Frames: `map` world frame (REP-103: x east, y north, z up); `robot_<n>/base_link`. World (x, z) with +Z south maps to ROS (x, -z), so cell (x, y) -> ROS metric (x + 0.5, -(y + 0.5)). Keep the conversion in one tested function per language, tested against each other.
- Browser link: `rosbridge_server` websocket on 9090; the web app's "ROS live" mode publishes approved plans and shows robot poses from `/igor/robot_<n>/odom`.

## Quality
- Python nodes: rclpy, typed, `ruff` clean, `pytest` unit tests for gate and monitor logic (pure functions separate from node plumbing), `launch_testing` integration test for gate + executor without Gazebo.
- `make ros-build`, `make ros-test`, `make ros-demo` from the repo root (they call into WSL on Windows).
- Machine RAM is tight: run Gazebo headless (`-s`) in tests; only the demo opens the GUI.
