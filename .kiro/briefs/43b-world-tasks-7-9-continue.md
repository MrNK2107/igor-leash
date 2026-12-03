# Brief 43b: continue igor-world tasks 7, 8, 9 (run 43 was killed mid-task 7)

Read `.kiro/briefs/43-world-tasks-7-9.md` first: its scope, follow-ups and rules all still apply. Run 43 was killed by a memory reaper at 14:20 IST while on task 7. Its partial work is on disk and uncommitted: `apps/igor/test/classicArbitraries.ts`, `apps/igor/test/generatedBases.ts`, edits to `apps/igor/test/arbitraries.ts` and the `s*.prop.test.ts` files. Run 41d's finished work (tasks 5-6: `domain/fromWorld.ts`, planner, bench) is also uncommitted; keep it.

Start with `git status` and `git diff --stat`, then `npm run typecheck` to see where the partial work stands, and continue from there. Do not redo tasks 5-6.

Changes from brief 43:
- **Skip the Checkpoint A screenshots.** The orchestrator takes them. Everything else in task 9 still applies (the browser store, adapters and MCP fed by `fulfilment`; no `src/` file imports from `test/`).
- A parallel Kiro run (42) is running Gazebo in WSL and owns `ros/`, `scripts/ros.mjs`, the Makefile and `ros/README.md`. Do not touch them. Both runs append to `LOG.md`: append only your own section at the end, never rewrite other sections.
- Memory: vitest with one worker (`--maxWorkers=1`) for anything bigger than a single file; `NODE_OPTIONS=--max-old-space-size=2048`. Run `npm run mutate` once, at the end.

Finish with the LOG.md section named in brief 43 (say "run 43/43b") and a short report.
