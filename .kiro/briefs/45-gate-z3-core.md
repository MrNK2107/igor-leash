# Brief 45: the ROS conscience — gate pure logic, differential fixtures, Z3 proof, gate node, executor, monitor reflexes (igor-ros2 4-7 + igor-amr 7-9)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/ros2.md` and `safety-rules.md`, `.kiro/specs/igor-ros2/{requirements,design,tasks}.md` and `.kiro/specs/igor-amr/{requirements,design,tasks}.md`. Runs 40/40d/42 built the URDF, the exporter and the Gazebo bring-up.

Implement, in this order, ticking each task when its "Done when" check passes:
1. **igor-ros2 4** gate pure logic (Python re-implementation of the leash rules over the exported world; canonical JSON, fnv1a64, hash check).
2. **igor-ros2 5** differential fixtures (`npm run ros:fixtures`): TypeScript and Python must agree on every fixture. A disagreement is a bug to fix in Python, never by editing the fixture or weakening the TypeScript.
3. **igor-amr 7** the Z3 proof, pure (`z3-solver` is approved for the ROS venv; pin it).
4. **igor-amr 8** gate wiring of the proof (`Verdict.msg` gains the proof summary).
5. **igor-ros2 6** gate node, executor and fake robots.
6. **igor-ros2 7** runtime monitor, then **igor-amr 9** monitor reflexes (e-stop, heartbeat, bumper, battery).

Rules:
- Edit only `ros/`, `scripts/ros.mjs`, `scripts/ros-fixtures.mjs`, the Makefile, `ros/README.md`, root `package.json` scripts and the spec tick boxes. Another Kiro run is working in `apps/igor/src/web`.
- Pure tests first (pytest without ROS where the spec says pure), then `npm run ros:build` and `npm run ros:test`. At most one Gazebo instance, headless, and only if a task's check needs it; stop it afterwards (`wsl -d Ubuntu-24.04 -- pgrep -f "gz sim"` prints nothing). Check free RAM ≥ 2.5 GB before Gazebo.
- Never weaken a rule, an oracle or a tolerance to make Python agree.
- Do not commit. Append (at the end only) a dated `LOG.md` section "Kiro run 45 (Opus 5.5): gate, differential fixtures, Z3 proof, executor, monitor (igor-ros2 4-7, igor-amr 7-9)" with fixture counts, agreement result, Z3 proof times and test counts.
- Finish with a short report.

Orchestrator decisions and follow-ups from run 42 (2026-12-03 19:05):
- **igor-amr task 6:** sensor rates are judged on simulation time (Gazebo runs at ~0.5x real time on this machine; the IMU publishes 100 Hz sim time). Amend the task 6 "Done when" to say "on simulation time (`ros2 topic hz --use-sim-time` or stamps)", re-check it that way, and tick it if it passes.
- **Battery precision:** `/igor/robot_<n>/battery` arrives as float32 (0.6399999857). Anything in your tasks that converts it to a whole percentage must round to the nearest integer after `× 100` (with a test for 0.6399999857 → 64), never floor.
- Camera detections carry frame id `robot_1/base_link/camera`; leave that for task 27 but note it in your LOG section if you touch the camera.
- A launch started in the background from a script ignores Ctrl+C: stop Gazebo with SIGTERM and confirm with `pgrep`.
- Run 43b is running in `apps/igor` at the same time. Free RAM at launch: ~4.7 GB.
