# Brief 40: the AMR body and the world exporter (igor-amr tasks 1-4, igor-ros2 task 2)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/*.md` (especially `ros2.md`, `world-building.md`) and these specs: `.kiro/specs/igor-amr/{requirements,design,tasks}.md` (the new spec; its design §17 has the decisions) and `.kiro/specs/igor-ros2/{requirements,design,tasks}.md`.

Implement, in this order, ticking each task in its `tasks.md` when its "Done when" check passes:
1. **igor-amr task 1**: the `make ros-deps` target, README install section, npm pins `urdf-loader` and `@mcap/core` (`npm install --save-exact`, one run). The pip packages are already installed; the target just has to be idempotent.
2. **igor-amr task 2**: `apps/igor/src/world/safetyFields.ts` + its test. `src/world` is pure: no imports from outside the folder.
3. **igor-amr task 3**: `ros/igor_description` with the URDF xacro, generated URDFs and `test_urdf.py`.
4. **igor-ros2 task 2**: `scripts/export-world.mjs` and its test, *as amended by igor-amr task 4*. Do not write the hand-made `igor_amr` SDF model or the robot `<include>`s: igor-amr supersedes them. Build the SDF from `buildWorld('fulfilment', 1)` + `night-pick` (`apps/igor/src/world`, already built and tested). Racks, docks, trailers, conveyors, rooms, columns and zones must be in the SDF so Gazebo looks like the browser warehouse.
5. **igor-amr task 4**: the exporter additions (robots.yaml with `full` for robots 1-2, bridge rows, `collision_monitor.yaml`, `sensors.yaml` with the fields hash header).

Facts measured on this machine (2026-12-03), so you don't need to rediscover them:
- `gz sim -s -r --headless-rendering` renders `gpu_lidar` and `boundingbox_camera` on the RTX 5060 in WSL.
- A sensor on a model with no collision falls through the floor and reads `inf`.
- `gz sim` with one sensor robot used about 565 MB RSS.

Rules for this run:
- Another Kiro run is changing `apps/igor/src/domain` and its tests at the same time. Do not edit `apps/igor/src/domain`, `apps/igor/test` except `safety-fields.test.ts`, or `packages/leash/src`.
- Do **not** start Gazebo in this run. Gazebo bring-up is the next brief. `gz sdf -k` (validation only) is fine.
- RAM is short: run only the targeted tests named in the tasks plus `npm run typecheck`, `npm run lint`, `npm run ros:build`, `npm run ros:test`. The orchestrator runs the full suite.
- Write fresh code; PACT and AeroPACT are references only.
- Do not commit. Add a dated `LOG.md` section "Kiro run 40 (Opus 5.5): AMR body and world exporter (igor-amr 1-4, igor-ros2 2)" with the facts: URDF link count, SDF size and visual count, the fields hash, and the `gz sdf -k` output.
- Finish with a short report: files, checks run with results, and any deviation from the spec.
