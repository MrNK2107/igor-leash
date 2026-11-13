# leash-pbt-harness: design

Signatures: `DESIGN.md` section 3 (pbt block).

## Files
```
src/pbt/assertRuleHolds.ts
src/pbt/assertVerifyInvariants.ts
src/pbt/arbitraries.ts      arbRng, arbSubset, arbGridCell
src/pbt/index.ts
src/pbt/selftest.prop.test.ts
```

## Decisions
- Oracle independence is a convention the harness cannot prove; the harness makes it cheap: the oracle is a plain `(trace) => boolean` that tests write naively (nested loops over positions, no shared helper with the rule). Review checklist in each rules spec.
- Run shape: `fc.assert(fc.property(states.chain(s => actions(s).map(a => [s, a])), ...))`. Trace built with `domain.apply`; if `apply` throws, the case is skipped and counted, with a cap on skipped cases.
- Non-vacuity uses `fc.statistics`-style counting inside the property, asserted after the run.
- Failures throw an `Error` whose message includes rule id, seed, and a pretty-printed minimal trace via `domain.describeAction`.
- Default `numRuns` 200 locally, `PBT_RUNS` env override for CI/nightly (1000).
- Self-test uses a toy counter domain with rule "never exceed 3" and a mutant "never exceed 4".
