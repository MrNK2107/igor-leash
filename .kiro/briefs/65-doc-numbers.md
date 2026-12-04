# Run 65: documented numbers match the fresh test run (CI blocker)

Budget: text-only. Edit only number lines. Memory: `NODE_OPTIONS=--max-old-space-size=2048`. Do not rerun the full vitest suite.

## Fresh numbers (orchestrator, fresh clone of 8f49222, 2026-12-04 ~18:50 IST)
- Vitest: **1,110 passed + 3 known-gap markers** (1,113), 106 files. Property tests: **101**.
- Mutants: 21/21. Differential plans: **255**. ROS colcon: **315 tests** (6 suites), 0 failures.
- `ros:demo` (headless software render): **7 beats, 48 assertions**, all passed. `ros:smoke` 4/4.
- Kiro runs logged: **64**.
- The fresh vitest JSON report is at
  `C:/Users/nanda/AppData/Local/Temp/claude/s/772872046461/scratchpad/vitest.json`.

## Failure
`npm run docs:numbers:check -- <that json>` -> `Report passed 1113; README says 1089 + 3 known-gap markers = 1092.`

## Edit
- `README.md:151` (and any other numbers in that table that are now out of date: colcon tests, demo beats/assertions, differential plans).
- `ABOUT.md:65` ("Where the numbers stand": 1,110 tests; 315 colcon tests; ros:demo 48 assertions in 7 beats; keep 101, 21/21, smoke 4/4).
- `docs/video-script.md:37` (1,110 tests).
- `grep -rn "1,089\|1089\|260 colcon\|38 assertions\|246 differential\|6 beats" README.md ABOUT.md DESIGN.md docs/*.md site/ apps/igor/src 2>/dev/null`
  and update the current-state claims. Leave historical LOG.md entries and generated `docs/ros-demo-run.md` alone.

## Verify
`npm run docs:numbers:check -- C:/Users/nanda/AppData/Local/Temp/claude/s/772872046461/scratchpad/vitest.json` must print ok;
`npm run format:check`; `npm run lint`. Then stop. Do not edit LOG.md.
