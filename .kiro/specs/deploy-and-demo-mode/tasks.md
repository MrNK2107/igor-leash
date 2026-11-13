# deploy-and-demo-mode: tasks

- [ ] 1. CI workflow + `scripts/check-leash-frozen.mjs`; tag `leash-v1` procedure documented in README.
  Done when: CI green on a PR; the frozen script fails on a scratch edit to `packages/leash/src` without a Finding and passes with one.
- [ ] 2. `scripts/build-site.mjs`: builds both apps, landing page, writes `dist/site`.
  Done when: `npx serve dist/site` shows landing and both apps work offline in scripted mode.
- [ ] 3. `deploy/proxy` Worker routes + zod validation using `createBudgetGuard` with an in-memory store, tested with `miniflare`/Vitest worker pool or plain fetch-handler tests.
  Done when: tests cover /health, /plan success (fake provider), 429, 402, bad input, CORS.
- [ ] 4. `BudgetDO` as `BudgetStore`; contract test shared with the in-memory store.
  Done when: the same store contract tests pass for both implementations, including concurrent `add`.
- [ ] 5. `.env.example`, secrets via `wrangler secret put`; provider-side spend limit configured (manual).
  Done when: checklist in `deploy/proxy/README.md` ticked in LOG.md; `git grep` finds no real key.
- [ ] 6. Deploy proxy and site; set `VITE_PROXY_URL`; enable CORS for site origins.
  Done when: live URL loads; Live toggle works from the deployed site, or shows a text reason and stays in scripted mode.
- [ ] 7. `scripts/smoke-deploy.mjs` and a weekly reminder (calendar or scheduled workflow).
  Done when: `npm run smoke:deploy <url>` exits 0 against production.
- [ ] 8. Abuse drill: hit `/plan` from a script beyond limits.
  Done when: responses switch to 429/402 as configured and spend counter stays <= caps.
- [ ] 9. GitHub Pages mirror workflow (scripted-only).
  Done when: mirror URL loads both apps.
- [ ] 10. README top section, `docs/video-script.md`, record and upload the video (< 3 min).
  Done when: public video link in README; timer shows < 3:00.
- [ ] 11. Final pre-submit checklist: repo public, LICENSE (MIT), `/.kiro` committed (`git ls-files .kiro` non-empty), `.gitignore` has no `.kiro`, URLs working, no secrets, `ABOUT.md` rewritten for Skeleton Crew.
  Done when: checklist recorded in LOG.md on Dec 3.
