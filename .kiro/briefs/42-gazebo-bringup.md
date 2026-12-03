# Brief 42: Gazebo bring-up with URDF robots (igor-ros2 task 3 as amended by igor-amr task 5)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/ros2.md`, `.kiro/specs/igor-amr/{requirements,design,tasks}.md` and `.kiro/specs/igor-ros2/{design,tasks}.md`. Run 40 built `ros/igor_description` (URDF) and the exporter (`npm run ros:export`), and generated the `fulfilment` SDF, bridge YAML, robots YAML, `collision_monitor.yaml` and `sensors.yaml`.

Implement **igor-ros2 task 3** in the form igor-amr task 5 gives it (URDF robots spawned with `ros_gz_sim create`, not SDF includes), then **igor-amr task 5** itself. Tick both when the "Done when" checks pass. igor-amr task 6 ([C1]: IMU, dock contacts, camera) is included **only if** peak memory in task 5 stays under 2.0 GB.

Run it like this:
- One Gazebo at a time, headless: `gz sim -s -r --headless-rendering`. Stop it at the end; `wsl -d Ubuntu-24.04 -- pgrep -f "gz sim"` must print nothing.
- Nothing else heavy while Gazebo runs: no vite build, no Chrome, no full vitest.
- Measured on this machine: `gpu_lidar` works headless on the RTX 5060; a sensor link without collision on a non-static model falls through the floor and reads `inf`; 1 sensor robot ≈ 565 MB.
- Also check the direct `cmd_vel` drive from igor-ros2 task 3: robot 3 (basic, `cmd_vel_safe` → `cmd_vel` mapping per the bridge YAML) moves 0.8-1.2 m in 2 s at 0.5 m/s. Log the commands and numbers.

Rules:
- Edit only `ros/`, `scripts/ros.mjs`, the Makefile, `ros/README.md` and the spec tick boxes. Another Kiro run may be working in `apps/igor`.
- Do not commit. Add a dated `LOG.md` section "Kiro run 42 (Opus 5.5): Gazebo bring-up with URDF robots (igor-ros2 3, igor-amr 5[-6])" with: start-pose errors per robot, scan sample values, battery percentages, the drive test result and **peak memory**.
- Finish with a short report: files, checks with results, peak RAM, and whether task 6 was done or skipped and why.

Parallel run note (orchestrator, 2026-12-03 18:20): Kiro run 43b runs at the same time in `apps/igor` (vitest, one worker). Free RAM was 5.4 GB at launch. Before starting Gazebo, check free RAM is at least 2.5 GB; while Gazebo runs, keep it to one instance. Both runs append to `LOG.md`: append only your own section at the end, never rewrite other sections. WSL was shut down at 18:10 to free memory; it starts again on first use.
