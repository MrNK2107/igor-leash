# leash

The Leash skeleton: a deterministic safety verifier between an untrusted LLM and anything that can act. Subpath exports: `leash` (core), `leash/llm`, `leash/pbt`, `leash/mcp`. See `DESIGN.md` at the repo root.

## How to write a rule test (`leash/pbt`)

Every safety rule gets a property test with an oracle that does not share code with the rule. The harness builds traces with `domain.apply`, compares `rule.check` with your oracle, shrinks any disagreement, and fails if your generators rarely produce a violation (a test that never sees a violation proves nothing). Import `leash/pbt` from `*.test.ts` files only.

```ts
assertRuleHolds(capRule, {
  domain: makeCounterDomain(),
  // 1. States and action lists that often break the rule (non-vacuity is enforced).
  states: fc.record({ n: fc.integer({ min: 30, max: 60 }) }),
  actions: () => fc.array(fc.record({ by: fc.integer({ min: -10, max: 20 }) }), { maxLength: 6 }),
  // 2. A naive oracle, written WITHOUT reusing the rule's code.
  violates: (trace) => {
    for (let i = 0; i < trace.steps.length; i++) {
      if (trace.steps[i]!.state.n > CAP) return true;
    }
    return false;
  },
  // 3. Optional: numRuns, seed (reproducible), minViolatingRatio (default 0.05), grants.
});
```

Failures name the rule, the seed and a shrunk trace, for example `rule L1 missed a violation`. `PBT_RUNS=1000` raises the run count for CI. Use `assertVerifyInvariants({ domain, states })` to check that `verify` never throws, is deterministic, and that an approved plan is clean on replay. Helpers: `arbRng`, `arbSubset(items)`, `arbGridCell(w, h)`.
