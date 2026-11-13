# leash-llm-and-budget: requirements

Package: `packages/leash/src/llm` (export `leash/llm`). Imports `core`. No Node-only APIs; `fetch` and `Clock` are injected.

1. WHEN `planFromText` is called, THE system SHALL send the catalog (names and summaries) and the user text to the adapter, and SHALL NOT include state values other than catalog entries.
2. WHEN the adapter returns text, THE system SHALL extract one JSON object, parse it with `planSchemaFor(catalog)`, and return `ok` only on success.
3. IF parsing fails, THEN THE system SHALL retry once with the validation error appended (when `maxRepairs` is 1) and then return `error` of kind `bad_output`.
4. WHEN user text exceeds `maxInputChars`, THE system SHALL reject it before any adapter call.
5. THE budget guard SHALL, for any sequence of `admit`/`settle` calls, never allow cumulative reserved-plus-settled spend per UTC day to exceed `dailyCapUsd` or overall to exceed `totalCapUsd`.
6. WHEN a client exceeds `perIp.perMinute` or `perIp.perDay`, THE guard SHALL return `rate_limited` with `retryAfterSec`.
7. WHEN a daily or total cap would be exceeded by the worst-case cost, THE guard SHALL return `budget_exhausted`.
8. WHEN `settle` is called with the actual cost, THE guard SHALL release the unused part of the reservation.
9. THE guard SHALL use only the injected `Clock` and `BudgetStore`; it SHALL provide an in-memory store for tests.
10. THE system SHALL provide `createScriptedAdapter(scripts)` that, with no network and no key, maps normalized input (lowercase, punctuation stripped, token-set match) to a canned Plan JSON, with `mode: 'scripted'`, deterministically.
11. WHEN no script matches, THE scripted adapter SHALL return `bad_output` with a message listing the supported example phrases.
12. WHEN the primary adapter returns `rate_limited`, `budget_exhausted`, `unavailable` or times out, THE `withFallback` adapter SHALL answer with the scripted adapter and set `mode: 'scripted'` plus the degradation reason.
13. THE `httpProxyAdapter` SHALL validate the proxy response with zod and map HTTP 429/402/5xx and network errors to the matching `LlmError` kinds.
14. THE system SHALL never log or return client IPs or provider keys; client ids passed to the guard are already hashed.
