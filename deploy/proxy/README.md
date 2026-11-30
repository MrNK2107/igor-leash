# deploy/proxy: Live AI proxy and site deploy runbook

A Cloudflare Worker with one Durable Object. It sits between the browser and one cheap LLM and keeps the demo free and safe:

- `POST /plan` takes `{system, user, maxOutputTokens}` and answers `{text, costUsd, mode}`.
- `GET /health` answers `{live, remainingToday}`. The apps show `DEMO · scripted` when `live` is false.
- Limits: 6 requests/minute and 40/day per client, `DAILY_CAP_USD` (default 2), `TOTAL_CAP_USD` (default 40).
- Errors: 429 `rate_limited` (with `Retry-After`), 402 `budget_exhausted`, 503 `unavailable`, 502 `bad_output`, 400/413 for bad or oversize input.
- Privacy: no logs (`[observability]` is off). Prompts, addresses and keys are never written. The client id is `SHA-256(ip | UTC day | SALT_SECRET)`, only used as a counter key.
- CORS: only origins in `ALLOWED_ORIGINS`.

All budget logic is the skeleton's `createBudgetGuard`. `src/worker.ts` is routing, validation and glue. `src/budgetDO.ts` stores the counters atomically.

## Threat model: what the proxy refuses

The proxy must not become a free general-purpose LLM that burns `DAILY_CAP_USD` and switches live mode off for real visitors.

- **Input.** `system` must start with the exact preamble `buildSystemPrompt` emits (read from the skeleton at load time, so it cannot drift). Every later line must match the catalog grammar: argument lines only in the three shapes the skeleton writes, verb descriptions and name summaries only letters, digits, spaces and `. , : ( ) $ % / -`, no instruction words (ignore, answer, write, ...). Printable ASCII only (worst-case cost is counted in characters), at most 200 characters per line. Anything else is 400 `bad_input` before budget is reserved or the provider is called.
- **Repair retries.** A `user` text containing the repair marker must be exactly `<typed>` + marker + the `buildRepairPrompt` suffix: `typed` non-empty and at most `MAX_INPUT_CHARS`, `problem` at most 600 characters. Other shapes are 400 `bad_input`; a long `typed` part is 413.
- **Output.** The provider text must be one JSON object with a `summary` of at most 200 characters and at most 50 `steps`, each an object whose `verb` is declared in the request's system prompt. Otherwise 502 `bad_output` (the client repairs or falls back to scripted). The real cost is still settled.
- **Clients.** IPv4 clients are limited by full address, IPv6 clients by their /64 prefix (after normalising `::` and IPv4-mapped forms), so rotating inside one allocation does not multiply the limits.
- **Body and health.** A `content-length` over 32768 is 413 before the body is read (chunked bodies are checked after). `/health` is cached in the isolate for 15 s, so a flood does not reach the Durable Object, and its worst case includes the repair allowance: `live:true` means a full-size request fits the remaining budget.
- **Durable Object.** The expiry sweep runs one queue job per page of 128 keys and re-reads a key before deleting it, so `add` calls are never blocked behind a full scan. A counter rolled back to 0 is deleted, and a read (`by: 0`) never writes.
- **Not covered.** The catalog check is a grammar, not a proof of intent: a name or description can still carry a short harmless-looking phrase. The reply limits, size caps, per-client limits and the daily/total caps bound what that is worth. The browser client does not abort its fetch at the 6 s fallback timeout (skeleton, see LOG.md).
## Local checks

```sh
npm run typecheck -w deploy/proxy
npx vitest run deploy/proxy
```

Run it locally (needs the two secrets in `deploy/proxy/.dev.vars`, which is gitignored):

```sh
cd deploy/proxy
npx wrangler dev
```

## Deploy runbook (human steps)

1. **Provider account and spend cap (do this first).** See the checklist below.
2. **Log in:** `cd deploy/proxy && npx wrangler login`.
3. **Secrets** (prompted, never in a file or in the repo):
   ```sh
   npx wrangler secret put LLM_API_KEY
   npx wrangler secret put SALT_SECRET      # e.g. the output of: openssl rand -hex 32
   ```
4. **Variables:** edit `[vars]` in `wrangler.toml` if needed. Set `ALLOWED_ORIGINS` to your Pages URL (the first entry is a placeholder) and keep `LLM_MODEL` and the two `PRICE_*` values in step with the model.
5. **Deploy:** `npx wrangler deploy`. Note the `https://leash-proxy.<account>.workers.dev` URL.
6. **Check:** `curl https://leash-proxy.<account>.workers.dev/health` should return `{"live":true,...}`.
7. **Pages project** (Cloudflare dashboard > Workers & Pages > Create > Pages > connect the repo):
   - Build command: `npm run build:site`
   - Build output directory: `dist/site`
   - Node version: set `NODE_VERSION` = `22`
   - Environment variables (production and preview): `VITE_PROXY_URL` = the Worker URL (no trailing slash), `REPO_URL` = the public repo URL.
   - `VITE_PROXY_URL` is baked into the apps at build time and added to the site's CSP `connect-src` automatically.
8. **CORS:** add the final Pages origin (and any custom domain) to `ALLOWED_ORIGINS`, then `npx wrangler deploy` again. `https://*.pages.dev`-style wildcards are supported per project, e.g. `https://*.leash-demo.pages.dev`.
9. **Smoke test:** `npm run smoke:deploy -- https://<site> https://<proxy>`. Exit code 0 means all checks passed.
10. **Weekly check:** in the GitHub repo set the variables `SITE_URL` and `PROXY_URL`; `.github/workflows/smoke.yml` then runs every Monday. Add a calendar reminder for Jan 29 2027.

### Provider-side spend cap checklist

The Worker caps are the first ceiling. The provider's own limit is the second, in case the Worker is bypassed or misconfigured.

- [ ] A separate API key used only for this proxy (revocable on its own).
- [ ] Hard monthly spend limit on the provider account, at or below `TOTAL_CAP_USD` (not just an email alert).
- [ ] Prepaid balance or a card limit no higher than that cap.
- [ ] Usage alert at 50% of the cap.
- [ ] Model restricted to the cheap one in `LLM_MODEL`, if the provider supports per-key model limits.
- [ ] Key stored only as the Worker secret `LLM_API_KEY`: a `git grep` for the key prefix finds nothing.

### Kill switch and rotation

- Turn Live AI off at once: set `LIVE_ENABLED = "false"` in `wrangler.toml` and `npx wrangler deploy`. `/health` reports `live:false`, `/plan` answers 503, the site keeps working in scripted mode.
- Rotate the key: create a new one at the provider, `npx wrangler secret put LLM_API_KEY`, revoke the old one.
- Raise a cap: change `DAILY_CAP_USD` or `TOTAL_CAP_USD` and redeploy. The daily counter is keyed by UTC day; the total counter never resets by itself.

## Variables

See `.env.example` at the repo root for every variable, where it goes, and a dummy value.

| Name                                      | Kind     | Default                   | Meaning                                     |
| ----------------------------------------- | -------- | ------------------------- | ------------------------------------------- |
| `LLM_API_KEY`                             | secret   | none                      | Provider key                                |
| `SALT_SECRET`                             | secret   | none                      | Salt for the daily client hash              |
| `LLM_MODEL`, `LLM_BASE_URL`               | var      | `gpt-4o-mini`, OpenAI API | Model id, OpenAI-compatible base URL        |
| `PRICE_INPUT_USD_PER_MTOK`, `..._OUTPUT_` | var      | 0.15, 0.60                | Prices used to estimate cost                |
| `DAILY_CAP_USD`, `TOTAL_CAP_USD`          | var      | 2, 40                     | Spend caps                                  |
| `LIVE_ENABLED`                            | var      | `true`                    | Kill switch                                 |
| `PER_IP_PER_MINUTE`, `PER_IP_PER_DAY`     | var      | 6, 40                     | Per-client limits                           |
| `MAX_INPUT_CHARS`, `MAX_SYSTEM_CHARS`     | var      | 280, 8000                 | Input limits                                |
| `MAX_OUTPUT_TOKENS`                       | var      | 512                       | Reply token limit (requests are clamped)    |
| `ALLOWED_ORIGINS`                         | var      | see `wrangler.toml`       | CORS allow-list                             |
| `VITE_PROXY_URL`                          | build    | empty                     | Proxy base URL for the site build           |

