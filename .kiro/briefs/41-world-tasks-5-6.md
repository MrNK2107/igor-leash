# Brief 41: igor-world tasks 5 and 6 (domain on generated worlds, planner performance)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/*.md` (especially `safety-rules.md`, `world-building.md`) and `.kiro/specs/igor-world/{requirements,design,tasks}.md`. Tasks 3 and 4 are done: `apps/igor/src/world` holds the pure world model and the `fulfilment` map (golden hash `fc9ef371e303d818`).

Implement **tasks 5 and 6 only**, exactly as written, and tick them in `tasks.md` when their "Done when" checks pass.
- Task 5 is behaviour-preserving. **Never weaken a rule or a test to make something pass.** If a pre-existing test needs more than an import-path change, stop and report it.
- Run 38 renamed the old classic-grid `world.test.ts` to `classic-world.test.ts`; point it at the new classic fixture.
- Task 6: the planner must stay correct first and fast second. The A* property tests and the goldens pass unchanged.

Rules for this run:
- Another Kiro run is working in parallel on `ros/`, `scripts/export-world.mjs`, `apps/igor/src/world/safetyFields.ts` and the `package.json` files. Do not edit those. Do not edit `packages/leash/src`.
- RAM is short: run the targeted tests, `npm run test:prop`, `npm run mutate`, `npm run bench:planner`, `npm run typecheck` and `npm run lint` with `--maxWorkers=1` where vitest allows it. The orchestrator runs the full suite.
- Do not commit. Add a dated `LOG.md` section "Kiro run 41 (Opus 5.5): domain on generated worlds and planner performance (igor-world 5-6)" with the bench numbers (p50, p95, max) and the mutate result.
- Finish with a short report: files, checks with results, bench numbers, any deviation.
