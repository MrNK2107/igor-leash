# Brief 38: igor-world tasks 3 and 4 (world model + fulfilment map)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/*.md` (especially `world-building.md`) and `.kiro/specs/igor-world/{requirements,design,tasks}.md`. Implement **tasks 3 and 4 only**, exactly as written, and tick them in `tasks.md` when their "Done when" checks pass.

This is the heart of the pivot. The owner rejected the old world as "a grid of boxes"; the bar is PACT's world generator (read-only reference: `C:\Users\nanda\Desktop\projects\PACT\sim3d\src\world\`). The `fulfilment` map must be rich, believable data: a real warehouse layout with racking aisles and pallet levels, dock doors with trailers, staging lanes, a packing area with conveyors and workstations, chargers, an office and break room, floor markings, people and a forklift, and safety zones derived from the layout. Write fresh code; do not copy PACT.

Rules for this run:
- RAM is short: run only the targeted tests named in the tasks plus `npm run typecheck` and `npm run lint`. The orchestrator runs the full suite.
- `src/world` stays pure (no zod, no DOM, no Node APIs, no Math.random / Date.now).
- Do not touch `packages/leash/src` or the existing domain yet (that is task 5).
- Do not commit. Finish with a short report: files, checks run with results, the `buildWorld` timing, and the content counts for `fulfilment`.
- Add a dated `LOG.md` line: "Kiro run 38 (Opus 5.5): world model and fulfilment map (igor-world tasks 3-4)".
