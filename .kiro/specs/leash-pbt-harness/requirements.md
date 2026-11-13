# leash-pbt-harness: requirements

Package: `packages/leash/src/pbt` (export `leash/pbt`). Imports `core` and `fast-check`. Test-time only.

1. WHEN `assertRuleHolds(rule, cfg)` runs, THE system SHALL generate states and action lists from `cfg`, build the `Trace` with `domain.apply`, and compare `rule.check` against the independent `cfg.violates` oracle.
2. IF the oracle says the trace violates and the rule returns no violation, THEN THE system SHALL fail with a shrunk counterexample and the message "rule <id> missed a violation".
3. IF the oracle says the trace is clean and the rule returns a violation, THEN THE system SHALL fail with a shrunk counterexample ("rule <id> rejected a safe plan").
4. THE system SHALL fail if fewer than `minViolatingRatio` (default 0.05) of generated traces are violating, with the message "generators rarely produce violations for <id>" (non-vacuity).
5. WHEN a rule returns violations, THE system SHALL check each has `rule === rule.id`, a non-empty message, and no `undefined`/`[object` text.
6. THE system SHALL be seedable: the same `seed` reproduces the same run and counterexample.
7. `assertVerifyInvariants(cfg)` SHALL check on generated plans that `verify` never throws, is deterministic, and that `approved` implies all domain rules return no violations on the replay trace.
8. THE package SHALL include a mutation self-test: a deliberately weakened copy of a toy rule SHALL make `assertRuleHolds` fail.
9. THE harness SHALL be importable only from test files (enforced by an import lint rule on `apps/*/src/{domain,web}` and `deploy/*`).
10. THE package SHALL ship small generator helpers (`arbRng`, `arbSubset`, `arbGridCell(w,h)`) and nothing domain-specific.
