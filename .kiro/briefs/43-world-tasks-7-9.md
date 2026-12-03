# Brief 43: igor-world tasks 7, 8 and Checkpoint A (task 9)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/*.md` (especially `safety-rules.md`) and `.kiro/specs/igor-world/{requirements,design,tasks}.md`. Tasks 3-6 are done: the pure world, the `fulfilment` map, the domain projection `toWarehouseState` and the fast planner.

Implement **tasks 7, 8 and 9**, exactly as written, and tick each one when its "Done when" check passes.
- **Task 7** is the proof that the rules hold on the real warehouse. Use equal strength, keep the classic blocks byte-identical, and use the same oracles. Every mutant must be killed by both suites. Never weaken a rule, an oracle or a `minViolatingRatio`.
- **Task 8:** the scripted phrases must work on `fulfilment` with the six phrase kinds of requirement 4.8. The S1 example must be rejected with a dock-edge message.
- **Task 9 (Checkpoint A):** the browser still uses the old scene, now fed by the generated world through the store. Take the screenshots with `node scripts/shoot-igor.mjs tmp-shots` **alone** (nothing else heavy running), look at them, describe what you see in `LOG.md`, then delete `tmp-shots`.

Follow-ups from run 41 (do these too):
- Add the root npm script `"bench:planner": "vitest run --config apps/igor/vitest.bench.config.ts --silent=false"` and check it runs.
- Run 41 found that on `fulfilment` a 3-robot clear of aisles A, B or C now fails in the planner ("no route within 120 ticks") instead of at S8. The task 8 scripted phrases for the approved path must be plans that actually fit 120 ticks (pick aisles and robots near each other); add a test that every "should approve" phrase is approved on `night-pick` and `blocked-aisle`.
- `web/store.ts`, `web/adapters.ts` and `mcp-factory.ts` still import `classicState` from the test fixture; tasks 8-9 must switch them to `fulfilment` so no `src/` file imports from `test/`.

Rules:
- Do not edit `ros/`, `scripts/export-world.mjs` or `packages/leash/src`.
- RAM is short: run the targeted tests, `npm run test:prop`, `npm run mutate`, typecheck and lint. The orchestrator runs the full suite.
- Do not commit. Add a dated `LOG.md` section "Kiro run 43 (Opus 5.5): property tests on generated maps, fulfilment scripts and MCP, Checkpoint A (igor-world 7-9)" with the property test list, the mutate result and the Checkpoint A observations.
- Finish with a short report.

Parallel run note (orchestrator, 2026-12-03): run 40d (ros body, exporter) may still be running. It owns `ros/`, `scripts/export-world.mjs`, `scripts/ros.mjs`, the Makefile and `apps/igor/src/world/safetyFields.ts`. Before the Checkpoint A screenshots, check free RAM (`(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory`) is at least 2 GB; if not, skip the screenshots, say so in the report, and the orchestrator will take them.
