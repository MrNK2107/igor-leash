# Brief 48: the ROS film run — Gazebo smoke, `ros:demo` with the body, MCAP flight recorder, leash-off cold open (igor-ros2 9, 10 + igor-amr 16 finish, 19, 20, 21)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/ros2.md` and `safety-rules.md`, `.kiro/specs/igor-ros2/{requirements,design,tasks}.md` and `.kiro/specs/igor-amr/{requirements,design,tasks}.md`. Runs 40-47 built the full ROS chain: URDF robots in Gazebo, Python gate with Z3, executor, monitor, collision monitor, tower light, rosbridge allowlist and `deploy/leash-bridge` (commit 8065e67; `ros:test` 243/243, bridge 30/30).

This run produces what the video films, so every beat must actually happen in Gazebo, not just pass a fake.

Implement, in this order, ticking each when its "Done when" check passes:
1. **igor-ros2 9** headless Gazebo smoke (`make ros-smoke`, `npm run ros:smoke`).
2. **igor-ros2 10** demo driver and `npm run ros:demo` (three beats).
3. **igor-amr 19** smoke and demo with the body (pallet drop → field slow then stop, light amber then red; e-stop and reset; teleop to the dock-edge line). Then tick **igor-amr 16** (tower light) once the light colours are visible in the `ros:demo` GUI run.
4. **igor-amr 20** MCAP recorder (`record:=true`, set by `ros:demo`; `scripts/fixtures/tiny.mcap` ≤ 50 KB).
5. **igor-amr 21** leash-off demo launch: demo-only, isolated, refuses without its env var, banner in the log. It must never be reachable from the product launch files.

Notes from run 47 (orchestrator, 2026-12-03 22:45):
- An e-stop stops robots between cells; afterwards the bridge refuses new plans until every robot is within 0.25 m of a cell centre. The e-stop beat needs an explicit, leashed way back to cell centres (for example a "settle" step the gate approves, or the demo resets the sim poses between beats). Pick the simplest honest one, document it in `docs/ros-demo-run.md`, and never bypass the gate for robot motion.
- rosbridge refusals are server-side warnings only; the client gets no error status.
- `/igor/ui/**` is read-only for clients; plan requests go to `/igor/plan_request`.

Rules:
- Edit only `ros/`, `deploy/leash-bridge/`, `scripts/ros.mjs`, `scripts/ros-fixtures.mjs`, `scripts/fixtures/`, the Makefile, `ros/README.md`, `docs/ros-demo-run.md`, root `package.json` scripts and the spec tick boxes. Run 44 is working in `apps/igor` at the same time: do not touch `apps/`.
- One Gazebo at a time. The GUI run (`ros:demo`) is the heaviest thing on this machine: check free RAM ≥ 3 GB before it, run it alone, stop everything afterwards (`wsl -d Ubuntu-24.04 -- pgrep -f "gz sim"` prints nothing). Log peak memory.
- `LEASH_GATE_KEY` is never printed, logged or committed; `ros:demo` uses a random per-run key.
- Checks: `npm run ros:build`, `npm run ros:test`, `npx vitest run deploy/leash-bridge scripts`, `npm run typecheck` (ignore errors only in files under `apps/igor/src/web/scene` that run 44 owns, and say so), ESLint and Prettier on your files.
- Do not commit. Append (at the end only) a dated `LOG.md` section "Kiro run 48 (Opus 5.5): Gazebo smoke, ros:demo with the body, MCAP, leash-off (igor-ros2 9-10, igor-amr 16, 19-21)" with each beat's measured numbers, bag size, peak memory and test counts.
- Finish with a short report.
