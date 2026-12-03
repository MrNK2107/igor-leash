# Brief 53: top-bar regression fix, then rule S9 (load-aware speed) on the Leash side (igor-amr 28, TypeScript half)

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `.kiro/steering/*.md` (especially `safety-rules.md` and `ui-theme.md`), `.kiro/specs/igor-amr/requirements.md` 14.2 and `design.md` §14 [S-b] and §17 Q1 (S9 semantics, accepted: while carrying, at most 1 cell per tick and no 180° reversal between consecutive moves; 90° corners allowed).

Do, in this order:
1. **Top-bar regression.** At 1600 × 900 in scripted mode the top bar wraps to two rows (DEMO badge, "Live AI not configured" and the Live AI toggle drop to a second row) since run 50 added the "Scripted | Gazebo recording" switch. See `docs/igor-vs-pact-fulfilment.png` (left half). Make it one row at 1600 × 900 in scripted, recording and ROS-live modes (shorter labels, the "not configured" note as a tooltip or into SCOPE, compact selects), still usable at 1280 and on mobile. Re-shoot `docs/img/igor-console.png` and check.
2. **S9 on the Leash side (igor-amr 28, TypeScript half only):**
   - `apps/igor/src/domain/rules/s9.ts` with the accepted semantics, registered with the other rules, messages in the same plain-English style ("Robot 2 is carrying a pallet and would move 2 cells in one tick at tick 14; loaded robots move at most 1 cell per tick.").
   - `safety-rules.md`: the S9 line, in the same commit-sized change as the rule and its test.
   - Property test with an **independent oracle** (a separate per-robot replay of headings and step lengths over the trace), on classic and generated maps, equal strength to S1-S8 (same run counts and `minViolatingRatio` discipline).
   - A mutant in `scripts/mutate-rules.mjs` (raise the loaded cap to 2) killed by both suites; `npm run mutate` reports all mutants killed.
   - Every scripted phrase keeps its pinned verdict (`npx vitest run apps/igor/test/scripts.test.ts`); if a currently approved phrase now violates S9, change the phrase's plan, never the rule.
   - The browser shows S9 like S1-S8: the rule chips (S1-S9), legend, SCOPE text and any "8 safety rules" copy in the app become 9. Recorded Gazebo verdicts from before S9 show S9 as "not checked (recorded before S9)", never a fake tick.
   - The MCP server and `docs/mcp-tools.md` (`npm run docs:mcp`) list S9.
   - Do **not** touch the Python gate, differential fixtures or the executor (`ros/`): a later run adds S9 there. Note in your LOG section exactly what the Python side must mirror.

Rules:
- Never weaken an existing rule, oracle or ratio. Run 52 is working in `ros/`, `deploy/leash-bridge/` and `scripts/ros*.mjs` at the same time: do not touch them.
- README/ABOUT mention "eight safety rules" and test counts: update the rule count wording in README.md, ABOUT.md and the landing (`scripts/lib/site-parts.mjs`, CSP unchanged), then make `npm test -- --reporter=json --outputFile=tmp-vitest.json && npm run docs:numbers:check -- tmp-vitest.json` pass (delete the temp file).
- Screenshots only with free RAM ≥ 2.5 GB (run 52 may run Gazebo; wait and re-check).
- Memory: `NODE_OPTIONS=--max-old-space-size=2048`; vitest `--maxWorkers=1` beyond single files.
- Checks: `npm run typecheck`, `npm run lint`, `npm test` (one worker), `npm run test:prop`, `npm run mutate`, `npm run build:site && npm run check:csp`.
- Do not commit. Append (at the end only) a dated `LOG.md` section "Kiro run 53 (Opus 5.5): top bar, rule S9 on the Leash side (igor-amr 28 TS half)".
- Finish with a short report.
