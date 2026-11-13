# leash-llm-and-budget: tasks

- [x] 1. `types.ts`, `prompt.ts`, `planFromText` with a fake adapter; tests for requirements 1-4.
  Done when: tests pass, including repair path and oversize-input rejection with zero adapter calls.
- [x] 2. `memoryStore` and `createBudgetGuard` (admit/settle) with injected clock.
  Done when: example tests for per-minute, per-day, daily cap, total cap pass.
- [x] 3. Property tests for the guard: for random request streams and cost sequences, spend never exceeds caps; per-IP counts never exceed limits; settle never makes spend less than actual.
  Done when: `npm run test:prop` passes (>= 300 runs).
- [x] 4. `withBudget` wrapper and `Pricing`.
  Done when: a wrapped fake adapter is blocked after the cap and cost is recorded.
- [x] 5. `createScriptedAdapter` + `normalize`; deterministic tests with several phrasings; unmatched text lists examples.
  Done when: requirements 10-11 tests pass; property test: same input same output.
- [x] 6. `withFallback` with timeout via injected timer.
  Done when: each primary error kind and a timeout yields a scripted reply with a reason; scripted-covered text never produces an error.
- [x] 7. `httpProxyAdapter` with zod response validation and status mapping.
  Done when: tests with a fake `fetch` cover 200, 429, 402, 500, network error, malformed body.
- [x] 8. `provider.ts` (one cheap-model HTTP call, configurable base URL) returning cost from usage.
  Done when: unit test with fake `fetch` passes; file is not reachable from `leash/llm` browser entry (import test).
- [x] 9. Privacy test: nothing in logs or replies contains the raw client id or key (spy on console).
  Done when: test passes.
