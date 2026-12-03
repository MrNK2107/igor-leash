# Brief 47: the ROS nerves — leash-bridge, collision monitor, tower light, rosbridge allowlist (igor-ros2 8 + igor-amr 15-18)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/ros2.md` and `safety-rules.md`, `.kiro/specs/igor-ros2/{requirements,design,tasks}.md` and `.kiro/specs/igor-amr/{requirements,design,tasks}.md`. Runs 40-45 built the URDF, exporter, Gazebo bring-up, the Python gate with Z3, executor and monitor (`ros:test` 213/213, commit 0f37993).

Implement, in this order, ticking each when its "Done when" check passes:
1. **igor-ros2 8** the `deploy/leash-bridge` workspace. Read the signing goldens from `ros/igor_gate/test/golden.json` (run 45 put them there); do not make a second copy.
2. **igor-amr 15** one `nav2_collision_monitor` per full robot with the generated YAML. Confirm the installed node's parameters first; apply the static-band fallback with a `Finding:` only if they differ. Run 45 noted robots 1-2 cannot move under the stack until this exists: after it, check they do.
3. **igor-amr 16** tower light in Gazebo.
4. **igor-amr 17** rosbridge allowlist and UI relay.
5. **igor-amr 18** bridge battery, heartbeat, lifecycle, reset, `POST /estop`, `POST /reset`. Battery to whole percent: `Math.round(p * 100)` (float32 0.6399999857 → 64; 0.734 → 73), with tests for both. **Skip the browser E-STOP button**: another run owns `apps/igor/src/web`; note in your LOG section exactly what the browser needs (endpoint, body, response) so the console run can add it.

Rules:
- Edit only `ros/`, `deploy/leash-bridge/`, `scripts/ros.mjs`, the Makefile, `ros/README.md`, `.env.example`, ESLint config for the bridge rule, root `package.json` (workspace entry and scripts only) and the spec tick boxes. Run 44 is working in `apps/igor/src/web` at the same time: do not touch `apps/`. If you add the workspace, run `npm install` once and keep `package-lock.json` changes limited to the new workspace and `roslib`.
- One headless Gazebo at a time, only when a check needs it; check free RAM ≥ 2.5 GB first; stop with SIGTERM and confirm `wsl -d Ubuntu-24.04 -- pgrep -f "gz sim"` prints nothing.
- The key `LEASH_GATE_KEY` must never be printed, logged or committed; tests use a fixed test key.
- Checks: `npx vitest run deploy/leash-bridge`, `npm run ros:build`, `npm run ros:test`, `npm run typecheck`, ESLint and Prettier on your files.
- Do not commit. Append (at the end only) a dated `LOG.md` section "Kiro run 47 (Opus 5.5): leash-bridge, collision monitor, tower light, rosbridge allowlist (igor-ros2 8, igor-amr 15-18)" with the collision-monitor parameter finding, measured slow/stop distances, refused-topic list, and test counts.
- Finish with a short report.
