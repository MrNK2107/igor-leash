# Brief 35: write two specs (no code)

You are Kiro working in the `kiroween` repo on branch `frankenstein`. The project pivoted today (2026-12-02) from Skeleton Crew to the **Frankenstein** category. Read `.kiro/steering/*.md` first (product, world-building, ros2, tech, safety-rules, structure, ui-theme). Cloud Crypt is retired; ROS 2 is back in scope.

The owner ran the current IGOR app and rejected it: the world is a 20 × 14 grid of boxes and coloured rectangles (`apps/igor/src/domain/world.ts`, `constants.ts`, `apps/igor/src/web/scene/*`), and there is no ROS 2. The safety core is good and stays: `packages/leash` (frozen skeleton), rules S1–S8 in `apps/igor/src/domain/rules`, the time-expanded A* planner, scripted mode, the MCP server, property and mutation tests.

Quality bar for the world and console: PACT's sim3d. Study, read-only, `C:\Users\nanda\Desktop\projects\PACT\sim3d\src\world\` (types.ts, buildWorld.ts, CityLayout.ts, BlockFillers.ts, palettes.ts, worldHash.ts), `...\src\render\` (CityScene.tsx, Instances.tsx, ChunkedInstances.tsx, materials.ts, textures.ts), `...\src\ui\`, and look at the image `C:\Users\nanda\Desktop\projects\PACT\docs\img\sim3d.png`. Reference for the ROS 2 workspace layout: `C:\Users\nanda\Desktop\projects\PACT\aeropact\` (README, Makefile, src/ package list). Learn from them; do not copy code (all code in this repo must be new).

## Your task
Write two Kiro specs, each as `requirements.md` (EARS-style acceptance criteria), `design.md` (architecture, data model with TypeScript/msg type sketches, file list, test strategy, risks) and `tasks.md` (numbered checkbox tasks, each with a "Done when:" line that is checkable by a command or a screenshot, ordered so every task leaves the repo green):

1. `.kiro/specs/igor-world/`: the seeded world model (`apps/igor/src/world`), at least three warehouse maps with scenarios, how the domain (rules, planner, bind/catalog for the LLM, scripted phrases) moves from the fixed 20 × 14 world to the generated world without weakening any rule, the new instanced scene and the PACT-style console (layers, inspector, fleet, task board, legend, map/scenario selectors), world hash, and retiring Cloud Crypt from the build/site/CI/docs (delete `apps/cloud-crypt`, update `scripts/build-site.mjs`, CI, landing page, README/ABOUT counts and `docs:numbers:check`). Include an explicit task for side-by-side screenshots against PACT saved under `docs/`.
2. `.kiro/specs/igor-ros2/`: the colcon workspace `ros/` (igor_interfaces, igor_gazebo, igor_gate, igor_executor, igor_monitor, igor_bringup), `scripts/export-world.mjs` (world JSON -> Gazebo Harmonic SDF, same world hash), `deploy/leash-bridge` (Node, verify + HMAC sign + publish via rosbridge), the browser "ROS live" mode, Makefile targets that work from Windows by calling `wsl -d Ubuntu-24.04`, tests (pytest for gate/monitor pure logic, launch_testing without Gazebo, one headless Gazebo smoke), and a scripted end-to-end demo for the video: one rejected command (nothing moves in Gazebo), one approved command (robots drive in Gazebo), one runtime-monitor stop (a robot pushed off its corridor is halted).

Constraints to design around:
- Planning stays on a 1 m grid derived from the generated world; keep S1–S8 semantics exactly (see `.kiro/steering/safety-rules.md`); existing rule property tests must keep passing or be ported with equal strength. Planner performance must stay under ~200 ms per plan for 4–6 robots on a 70 × 50 grid; state how.
- The machine has ~1.5 GB free RAM: Gazebo tests headless, one heavy process at a time.
- Time budget: everything implemented, verified and filmed by Dec 4 noon IST. Mark which tasks are must-have and which are cut first.

Write only the six spec files plus a short dated entry in `LOG.md` ("Kiro wrote specs igor-world and igor-ros2"). Do not change any code. Finish by printing a summary of the task lists.
