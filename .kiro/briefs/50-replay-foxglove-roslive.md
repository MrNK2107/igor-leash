# Brief 50: real ROS in the judges' browser — "Gazebo recording" replay mode, Foxglove link, ROS live mode (igor-amr 23 + igor-ros2 15)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/*.md`, `.kiro/specs/igor-amr/{requirements,design,tasks}.md` (design §10) and `.kiro/specs/igor-ros2/{design,tasks}.md`. Runs 44, 46 and 49 built the PACT console (commit 914dc79). Judges never run ROS: this mode is how they *see* the real Gazebo run with zero setup, so it must look and feel first-class.

Implement, ticking each when its "Done when" check passes:
1. **igor-amr 23** Gazebo recording mode and the "Open in Foxglove" link.
   - Build `scripts/mcap-to-replay.mjs`, the CDR decoder, the replay schema, player and mode switch now, tested on `scripts/fixtures/tiny.mcap` (already recorded by Kiro run 48, which is still running on the ROS side and owns `scripts/fixtures/` — read it, never modify it).
   - The full `apps/igor/public/replay/fulfilment-night-pick.{mcap,replay.json}` comes from run 48's `ros:demo` bag. If the latest bag under `~/.cache/igor/bags/` in WSL (`wsl -d Ubuntu-24.04 -- ls -t ~/.cache/igor/bags`) is from a complete `ros:demo` run, convert it; otherwise generate the replay from `tiny.mcap` for now, add an npm script `replay:build` that regenerates it from the latest bag, and say so in your report. Do not tick task 23 on `tiny.mcap` alone: tick it only if the full demo replay is in place; otherwise leave it unticked with everything else done.
   - Mode badge, world-hash refusal, scan points, fields, URDF robots and the three verdict ticks (Python gate and Z3 rows filled from the recorded `Verdict.proofs`).
   - A clear entry point: a top-bar mode switch "Scripted | Gazebo recording" (and `?mode=recording`), so a judge finds it in one click. The recording plays with the normal playback controls (play, pause, step, speed, scrub).
2. **igor-ros2 15** browser ROS live mode (`rosbridge.ts` with zod and dropped count, `bridgeApi.ts`, `rosSlice.ts`, robots from odometry, hash-mismatch pill). Reuse `apps/igor/src/web/ros/bridge.ts` from run 46. All tests run against fakes. The `docs/igor-ros-live.png` screenshot needs a live `ros:demo`: do not start Gazebo yourself; leave that check for the orchestrator and leave the task unticked if only that remains.

Rules:
- Do not edit `ros/`, `deploy/`, `scripts/ros*.mjs`, `scripts/fixtures/`, the Makefile, `apps/igor/src/world/safetyFields.ts` or `packages/leash/src`. Do not start Gazebo or `ros:demo`.
- The CSP must stay byte-identical; the only `_headers` change is the single Foxglove CORS rule on the `.mcap` path.
- Screenshots only with free RAM ≥ 2.5 GB; if lower, wait and re-check (run 48 may be running Gazebo). Final shot `docs/img/igor-recording.png` (1600 × 900, mid-run) — look at it and compare with `docs/img/igor-console.png`.
- Memory: `NODE_OPTIONS=--max-old-space-size=2048`; vitest `--maxWorkers=1` beyond single files.
- Checks: `npm run typecheck`, `npm run lint`, `npx vitest run apps/igor scripts --maxWorkers=1`, `npm run build:site && npm run check:csp`, axe-core no serious violations.
- Do not commit. Append (at the end only) a dated `LOG.md` section "Kiro run 50 (Opus 5.5): Gazebo recording mode, Foxglove link, ROS live mode (igor-amr 23, igor-ros2 15)" with replay size, frame counts and test counts.
- Finish with a short report.
