# leash-llm-and-budget: design

Signatures: `DESIGN.md` sections 3 and 5.

## Files
```
src/llm/types.ts       LlmAdapter, LlmRequest, LlmReply, LlmError, Clock
src/llm/prompt.ts      buildPrompt(catalog, text): system+user; JSON-only instruction
src/llm/planFromText.ts
src/llm/budget.ts      createBudgetGuard, memoryStore, withBudget, Pricing
src/llm/scripted.ts    createScriptedAdapter, normalize()
src/llm/fallback.ts    withFallback
src/llm/http.ts        httpProxyAdapter (zod-validated response)
src/llm/provider.ts    providerAdapter(fetch, key, model): used only by deploy/proxy
```

## Decisions
- Budget keys: `day:<yyyy-mm-dd>:usd`, `total:usd`, `ip:<id>:min:<yyyy-mm-ddThh:mm>`, `ip:<id>:day:<yyyy-mm-dd>`. Money stored as integer micro-dollars so the atomic `add` is exact.
- `admit` adds the worst-case reservation, checks the returned totals, and rolls back with a negative `add` if over cap. Atomicity comes from the store (single Durable Object, or the in-memory store).
- Worst case = `maxInputChars/3` input tokens + `maxOutputTokens` output tokens at configured `Pricing`.
- Prompt: system part lists verbs with arg specs and entity names with summaries; says "output one JSON object matching the schema; use only listed names; never coordinates or ids". The model is also told that unknown requests must produce an empty `steps` array with a `summary` explaining why. The verifier does not trust any of this.
- Scripted matching: normalized token-set containment with a score threshold; ties broken by script order. Scripts are data (`{phrases: string[], plan: Plan}`) supplied by each app.
- `withFallback` wraps `primary.complete` with a timeout (default 6 s, via injected timer) and appends `reason` to the reply.
- Provider adapter is isolated in `provider.ts` and not exported from the browser entry, so keys never reach the web bundle.
