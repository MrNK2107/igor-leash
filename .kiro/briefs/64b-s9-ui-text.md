# Run 64b: finish the S9 re-check text (UI + the docs run 64 flagged)

Budget: text-only. Edit only the lines listed. Memory: `NODE_OPTIONS=--max-old-space-size=2048`; vitest `--maxWorkers=1`.
Fact: since run 56 the Python gate re-checks S1, S2, S4, S6 **and S9** (reference wording: `ros/README.md` lines 10 and 33).

## Edit
1. `apps/igor/src/web/verdictTicks.ts:40` and `:150`: "S1, S2, S4 and S6" -> "S1, S2, S4, S6 and S9". Update any test that
   pins these strings (`grep -rn "S4 and S6" apps/igor`).
2. `README.md:64` (diagram), `DESIGN.md:196`, `.kiro/specs/igor-amr/design.md:16` and `:239`,
   `.kiro/specs/igor-ros2/design.md:17`: where they list the gate's Python re-checks, add S9. Keep each line's style.

## Verify
`npm run lint`, `npm run typecheck`, `npm run format:check`, `npx vitest run apps/igor --maxWorkers=1`. Then stop. Do not edit LOG.md.
