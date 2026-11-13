# deploy-and-demo-mode: design

Signatures and numbers: `DESIGN.md` sections 5 and 7.

## Files
```
deploy/proxy/
  src/worker.ts      fetch handler: routes, CORS, zod validation
  src/budgetDO.ts    Durable Object implementing BudgetStore.add atomically (SQLite or storage API)
  wrangler.toml      DO binding, vars (non-secret), no secrets
  package.json
scripts/build-site.mjs      builds both apps, writes landing page, copies into dist/site
scripts/smoke-deploy.mjs
scripts/check-leash-frozen.mjs
.env.example
.github/workflows/ci.yml    typecheck, test, test:prop, docs diff, frozen check
.github/workflows/pages.yml GitHub Pages mirror (scripted-only)
docs/video-script.md
```

## Decisions
- Cloudflare chosen for free Workers + Durable Objects + Pages with no expiring free tier; GitHub Pages is the fallback mirror.
- Request flow: browser `httpProxyAdapter` -> `POST /plan` -> `guard.admit(hashedIp, worstCase)` -> `providerAdapter` -> `guard.settle(ticket, actual)`. All budget logic is the skeleton's `createBudgetGuard`; the Worker is glue only.
- `BudgetDO` has one global instance for caps and counters (`idFromName('global')`); throughput is fine for a demo and gives atomicity.
- IP source: `CF-Connecting-IP`, hashed with SHA-256 over `ip + yyyy-mm-dd + SALT_SECRET`; only the hash is used as a key; keys expire via TTL.
- Provider-side hard monthly limit set manually (checklist item in the deploy task) as a second ceiling.
- Frontends read `VITE_PROXY_URL` at build time; if absent or `/health` fails or says `live:false`, the Live toggle is disabled with a text reason.
- `check-leash-frozen`: `git diff --quiet leash-v1 -- packages/leash/src` else require a `Finding:` line in `LOG.md` newer than the tag.
- CI on GitHub Actions: Node LTS, `npm ci`, run typecheck, lint, test, test:prop, docs:mcp diff, frozen check.
- Video: record with OBS from the deployed site; captions on; scripted phrases only (no live-LLM dependency).
